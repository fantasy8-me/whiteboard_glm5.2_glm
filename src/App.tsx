import { useEffect, useRef, useState } from 'react'
import { CanvasEngine } from './canvas/engine'
import {
  drawElement,
  drawEraserCursor,
  drawHandles,
  drawMarquee,
  drawRemoteCursor,
  drawSelectionBox,
} from './canvas/elementRenderer'
import { hitTestTopmost } from './canvas/hitTest'
import { screenToWorld } from './canvas/viewport'
import { WhiteboardDoc } from './collab/yjsDoc'
import { attachPersistence } from './collab/persistence'
import { ensureRoomId } from './collab/room'
import {
  clearPresence,
  createIdentity,
  getRemoteCursors,
  setPresence,
} from './collab/presence'
import { attachSync } from './collab/sync'
import {
  globalRedo,
  globalUndo,
  redo,
  setupUndoManagers,
  undo,
} from './collab/undoManager'
import type { WebsocketProvider } from 'y-websocket'
import { TextEditor } from './components/TextEditor'
import { Toolbar } from './components/Toolbar'
import { ShareButton } from './components/ShareButton'
import { editingStore } from './store/editing'
import { InteractionController } from './store/interaction'
import { selectionStore } from './store/selection'
import { createTextAt } from './store/textEditing'
import { toolStore } from './store/tool'

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<CanvasEngine | null>(null)
  const docRef = useRef<WhiteboardDoc | null>(null)
  const [, setReady] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let destroyed = false
    let engine: CanvasEngine | null = null
    let doc: WhiteboardDoc | null = null
    let provider: { destroy: () => void } | null = null
    let syncProvider: WebsocketProvider | null = null
    let unsub: (() => void) | null = null
    let unsubSel: (() => void) | null = null
    let unsubTool: (() => void) | null = null
    let unsubEdit: (() => void) | null = null
    let unsubAwareness: (() => void) | null = null
    let teardownUndo: (() => void) | null = null

    const roomId = ensureRoomId()

    void (async () => {
      doc = new WhiteboardDoc()

      const persistence = attachPersistence(doc, roomId)
      provider = persistence.provider
      await persistence.whenSynced
      if (destroyed) return

      // Connect to the relay for real-time multi-user sync (auto-reconnects).
      syncProvider = attachSync(doc, roomId)
      const awareness = syncProvider.awareness
      const identity = createIdentity()
      // Announce presence (no cursor yet) so the name is known to others.
      setPresence(awareness, identity, null)

      // Throttled (~30fps) cursor broadcast on pointer move.
      let lastCursorSent = 0
      engine = new CanvasEngine(canvas)
      engine.setCursorHandler((world) => {
        const now = performance.now()
        if (now - lastCursorSent < 33) return
        lastCursorSent = now
        setPresence(awareness, identity, world)
      })

      if (doc.snapshot().size === 0) {
        doc.seedTestElement()
      }

      const controller = new InteractionController(doc, engine)
      engine.setInteraction(controller)
      engine.setWorldRenderer((ctx, vp) => {
        const snap = doc!.snapshot()
        const editingId = editingStore.get()?.id
        const els = Array.from(snap.values()).filter((el) => el.id !== editingId)
        // Sort: highlighters (freehand with opacity<1) first,
        // then non-freehand elements, then opaque freehand strokes last.
        els.sort((a, b) => {
          const aHi = a.type === 'freehand' && a.opacity < 1
          const bHi = b.type === 'freehand' && b.opacity < 1
          if (aHi && !bHi) return -1
          if (!aHi && bHi) return 1
          if (a.type === 'freehand' && b.type !== 'freehand') return 1
          if (a.type !== 'freehand' && b.type === 'freehand') return -1
          return 0
        })
        els.forEach((el) => drawElement(ctx, el, vp.zoom))
        const sel = selectionStore.get()
        sel.forEach((id) => {
          const el = snap.get(id)
          if (el && id !== editingId) drawSelectionBox(ctx, el, vp.zoom)
        })
        if (sel.size === 1) {
          const el = snap.get(Array.from(sel)[0])
          if (el && el.id !== editingId) drawHandles(ctx, el, vp.zoom)
        }
        if (controller.preview) drawElement(ctx, controller.preview, vp.zoom)
        if (controller.marquee) drawMarquee(ctx, controller.marquee, vp.zoom)
        if (controller.eraserWorld) drawEraserCursor(ctx, controller.eraserWorld, vp.zoom)
        // Remote collaborators' cursors
        const remotes = getRemoteCursors(awareness, awareness.clientID)
        remotes.forEach((c) => drawRemoteCursor(ctx, c, vp.zoom))
      })
      engine.start()
      engine.markDirty()

      // Wire the Yjs UndoManagers now that the doc is loaded and the engine
      // exists. Stack changes dirty the canvas so undos/redraws are visible.
      teardownUndo = setupUndoManagers(doc, () => engine!.markDirty())

      engineRef.current = engine
      docRef.current = doc
      setReady(true)

      unsub = doc.subscribe(() => engine!.markDirty())
      unsubSel = selectionStore.subscribe(() => engine!.markDirty())
      unsubTool = toolStore.subscribe(() => engine!.markDirty())
      unsubEdit = editingStore.subscribe(() => engine!.markDirty())
      const onAwareness = () => engine!.markDirty()
      awareness.on('change', onAwareness)
      unsubAwareness = () => awareness.off('change', onAwareness)
    })()

    // Double-click: edit an existing text element, or create a new one in empty space.
    const onDblClick = (e: MouseEvent) => {
      if (editingStore.get()) return
      const engine = engineRef.current
      const doc = docRef.current
      if (!engine || !doc) return
      const vp = engine.getViewport()
      const world = screenToWorld({ x: e.clientX, y: e.clientY }, vp)
      const hit = hitTestTopmost(
        Array.from(doc.snapshot().values()),
        world,
        6 / vp.zoom,
      )
      if (hit && hit.type === 'text') {
        selectionStore.set([hit.id])
        editingStore.set(hit.id, false)
      } else if (!hit) {
        const id = createTextAt(doc, world)
        selectionStore.set([id])
        editingStore.set(id, true)
      }
    }
    canvas.addEventListener('dblclick', onDblClick)

    // Esc switches back to the select tool.
    const onEscape = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return
      }
      if (e.key !== 'Escape') return
      toolStore.set('select')
    }
    window.addEventListener('keydown', onEscape)

    // Delete selected elements on Delete / Backspace.
    const onDelete = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const ids = selectionStore.get()
      const d = docRef.current
      if (ids.size === 0 || !d) return
      e.preventDefault()
      ids.forEach((id) => d.remove(id))
      selectionStore.clear()
    }
    window.addEventListener('keydown', onDelete)

    // Undo/redo shortcuts.
    //  - Ctrl/Cmd+Z            → local undo
    //  - Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y → local redo
    //  - Ctrl/Cmd+Alt+Z        → global undo (local + remote history)
    //  - Ctrl/Cmd+Alt+Shift+Z  → global redo
    const onUndoRedo = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return
      }
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      if (e.altKey) {
        if (key !== 'z') return
        e.preventDefault()
        if (e.shiftKey) globalRedo()
        else globalUndo()
        return
      }
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onUndoRedo)

    return () => {
      destroyed = true
      canvas.removeEventListener('dblclick', onDblClick)
      window.removeEventListener('keydown', onEscape)
      window.removeEventListener('keydown', onDelete)
      window.removeEventListener('keydown', onUndoRedo)
      unsub?.()
      unsubSel?.()
      unsubTool?.()
      unsubEdit?.()
      unsubAwareness?.()
      teardownUndo?.()
      engine?.stop()
      if (syncProvider) {
        clearPresence(syncProvider.awareness)
        syncProvider.destroy()
      }
      provider?.destroy()
      doc?.ydoc.destroy()
    }
  }, [])

  return (
    <>
      <canvas
        ref={canvasRef}
        style={{ display: 'block', width: '100vw', height: '100vh' }}
      />
      <Toolbar />
      <ShareButton />
      <TextEditor engineRef={engineRef} docRef={docRef} />
    </>
  )
}

export default App
