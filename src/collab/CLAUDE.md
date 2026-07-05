# src/collab

Collaboration layer: Yjs document, providers (y-websocket, y-indexeddb),
awareness/presence, and undo/redo.

## Local mutation origin (undo/redo)

All local mutations in `WhiteboardDoc` (`add`/`update`/`remove`) are transacted
with `this.ydoc.clientID` as the transaction origin via `localOrigin()`. This
is required so the local `Y.UndoManager` (in `undoManager.ts`,
`trackedOrigins = Set([clientID])`) captures this user's own edits without also
capturing remote updates (which arrive from providers with their own origins).

**When adding any new mutation helper to `WhiteboardDoc`, wrap it in
`this.ydoc.transact(fn, this.localOrigin())`** — a bare mutation or a no-origin
`transact(fn)` will NOT be locally undoable.

## UndoManager wiring

`setupUndoManagers(doc, markDirty)` (called from `App.tsx` after the engine is
created and persistence has loaded) creates two managers over `doc.elements`
with `captureTimeout=500`. Stack events call `engine.markDirty()` and notify
`subscribeUndoRedo` subscribers for reactive UI. The local manager exposes
`undo/redo/canUndo/canRedo`; the global manager (no origin filter) exposes
`globalUndo/globalRedo/canGlobalUndo/canGlobalRedo`.
