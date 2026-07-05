import * as Y from 'yjs'
import type { WhiteboardDoc } from './yjsDoc'

/**
 * Undo/redo layer built on Y.UndoManager.
 *
 * Two managers track the same `doc.elements` Y.Map:
 *  - localUndoManager: only tracks transactions whose origin is the local
 *    clientID (i.e. this user's own edits). Undoing never reverts other
 *    collaborators' changes. All local mutations in WhiteboardDoc are
 *    transacted with `ydoc.clientID` as the origin so they are captured here.
 *  - globalUndoManager: no origin filter — tracks every change, local or
 *    remote. Used by the Ctrl+Alt+Z "global history" shortcut.
 *
 * Both use captureTimeout=500ms so a burst of small updates (e.g. a drag,
 * which writes many tiny patches) is merged into a single undo step.
 *
 * The managers are wired to `engine.markDirty()` via the callback passed to
 * setupUndoManagers, so the canvas redraws whenever the undo/redo stacks
 * change. subscribeUndoRedo() lets UI (toolbar buttons) react to stack changes.
 */
const CAPTURE_TIMEOUT = 500

let localUndoManager: Y.UndoManager | null = null
let globalUndoManager: Y.UndoManager | null = null

const changeSubs = new Set<() => void>()

function emitChange(): void {
  changeSubs.forEach((fn) => fn())
}

/** Create the two UndoManagers for `doc` and wire stack events to markDirty. */
export function setupUndoManagers(
  doc: WhiteboardDoc,
  markDirty: () => void,
): () => void {
  teardown()

  const clientID = doc.ydoc.clientID
  localUndoManager = new Y.UndoManager(doc.elements, {
    trackedOrigins: new Set([clientID]),
    captureTimeout: CAPTURE_TIMEOUT,
  })
  globalUndoManager = new Y.UndoManager(doc.elements, {
    captureTimeout: CAPTURE_TIMEOUT,
  })

  // Any stack mutation (local add/pop, or remote change reaching the global
  // manager) dirties the canvas and notifies UI subscribers.
  const handler = (): void => {
    markDirty()
    emitChange()
  }
  for (const m of [localUndoManager, globalUndoManager]) {
    m.on('stack-item-added', handler)
    m.on('stack-item-popped', handler)
    m.on('stack-item-updated', handler)
  }

  return teardown
}

function teardown(): void {
  if (localUndoManager) {
    localUndoManager.destroy()
    localUndoManager = null
  }
  if (globalUndoManager) {
    globalUndoManager.destroy()
    globalUndoManager = null
  }
}

// ---- local (this user's own edits) ---------------------------------------

export function undo(): void {
  localUndoManager?.undo()
}

export function redo(): void {
  localUndoManager?.redo()
}

export function canUndo(): boolean {
  return localUndoManager?.canUndo() ?? false
}

export function canRedo(): boolean {
  return localUndoManager?.canRedo() ?? false
}

// ---- global (local + remote history) -------------------------------------

export function globalUndo(): void {
  globalUndoManager?.undo()
}

export function globalRedo(): void {
  globalUndoManager?.redo()
}

export function canGlobalUndo(): boolean {
  return globalUndoManager?.canUndo() ?? false
}

export function canGlobalRedo(): boolean {
  return globalUndoManager?.canRedo() ?? false
}

/** Subscribe to undo/redo stack changes (for reactive UI). Returns an unsub. */
export function subscribeUndoRedo(cb: () => void): () => void {
  changeSubs.add(cb)
  return () => changeSubs.delete(cb)
}
