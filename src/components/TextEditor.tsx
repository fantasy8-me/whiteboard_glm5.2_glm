import { useEffect, useRef, useState, type RefObject } from 'react'
import type { CanvasEngine } from '../canvas/engine'
import { worldToScreen } from '../canvas/viewport'
import type { WhiteboardDoc } from '../collab/yjsDoc'
import { editingStore, useEditing } from '../store/editing'
import { commitText, measureText } from '../store/textEditing'

interface Props {
  engineRef: RefObject<CanvasEngine | null>
  docRef: RefObject<WhiteboardDoc | null>
}

export function TextEditor({ engineRef, docRef }: Props) {
  const editing = useEditing()
  const [, setTick] = useState(0)
  const [value, setValue] = useState('')
  const taRef = useRef<HTMLTextAreaElement>(null)
  // Guards against double-committing: `finish()` is reachable from both the
  // Escape key handler and the textarea's onBlur. Clearing the editor unmounts
  // the textarea, which fires blur synchronously — without this guard each
  // commit would be written twice, and the redundant second write lands as a
  // separate (no-op) undo step that breaks undo granularity.
  const committedRef = useRef(false)

  const engine = engineRef.current
  const doc = docRef.current

  // Reposition when the viewport (pan/zoom) changes.
  useEffect(() => {
    if (!engine) return
    return engine.subscribeViewport(() => setTick((t) => t + 1))
  }, [engine])

  // Start editing: load existing text and focus.
  useEffect(() => {
    if (!editing || !doc) return
    const el = doc.get(editing.id)
    if (!el || el.type !== 'text') return
    committedRef.current = false
    setValue(el.text)
    // focus on next tick so the textarea is mounted
    requestAnimationFrame(() => {
      const ta = taRef.current
      if (!ta) return
      ta.focus()
      if (editing.isNew) ta.select()
    })
  }, [editing, doc])

  if (!editing || !engine || !doc) return null
  const el = doc.get(editing.id)
  if (!el || el.type !== 'text') return null

  const vp = engine.getViewport()
  const screen = worldToScreen({ x: el.x, y: el.y }, vp)
  const fontSizePx = el.fontSize * vp.zoom
  const measured = measureText(value || ' ', el.fontSize)
  const widthPx = Math.max(measured.width * vp.zoom, 20)

  const finish = () => {
    if (committedRef.current) return
    committedRef.current = true
    commitText(doc, editing.id, value, editing.isNew)
    editingStore.clear()
  }

  return (
    <textarea
      ref={taRef}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          finish()
        }
        // Stop engine-level shortcuts (tool keys) from firing while typing.
        e.stopPropagation()
      }}
      style={{
        position: 'fixed',
        left: screen.x,
        top: screen.y,
        width: widthPx,
        fontSize: fontSizePx,
        lineHeight: 1.2,
        fontFamily: 'sans-serif',
        color: el.strokeColor,
        background: 'rgba(255,255,255,0.6)',
        border: '1px dashed #1971c2',
        outline: 'none',
        margin: 0,
        padding: 0,
        resize: 'none',
        overflow: 'hidden',
        whiteSpace: 'pre',
        zIndex: 20,
      }}
    />
  )
}
