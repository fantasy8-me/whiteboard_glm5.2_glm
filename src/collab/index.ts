// Collaboration layer: Yjs document, y-websocket provider, y-indexeddb
// persistence, and awareness (cursors/presence).
export { WhiteboardDoc } from './yjsDoc'
export {
  type WhiteboardElement,
  type ShapeElement,
  type LineElement,
  type TextElement,
  type ElementType,
  DEFAULT_STROKE,
  DEFAULT_FILL,
  DEFAULT_STROKE_WIDTH,
} from './elements'
export { attachPersistence } from './persistence'
export {
  getRoomId,
  ensureRoomId,
  genRoomId,
  getRoomUrl,
  DEFAULT_ROOM,
} from './room'
export { attachSync, getWsUrl } from './sync'
export {
  setupUndoManagers,
  undo,
  redo,
  canUndo,
  canRedo,
  globalUndo,
  globalRedo,
  canGlobalUndo,
  canGlobalRedo,
  subscribeUndoRedo,
} from './undoManager'
