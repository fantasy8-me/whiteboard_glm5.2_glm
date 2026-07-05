import * as Y from 'yjs'
import {
  DEFAULT_STROKE,
  DEFAULT_STROKE_WIDTH,
  type WhiteboardElement,
} from './elements'

/**
 * WhiteboardDoc is the single source of truth for canvas content.
 *
 * Layout: the Y.Doc has one top-level Y.Map named "elements", keyed by element
 * id. Each value is a Y.Map holding the element's fields. Using observeDeep lets
 * us fire a single callback for any add / update / delete.
 *
 * All mutations go through this class so persistence (y-indexeddb, US-004) and
 * collaboration (y-websocket, US-009) can attach transparently to the same doc.
 */
export class WhiteboardDoc {
  readonly ydoc: Y.Doc
  readonly elements: Y.Map<Y.Map<unknown>>

  constructor() {
    this.ydoc = new Y.Doc()
    this.elements = this.ydoc.getMap('elements')
  }

  /** Subscribe to any change in the elements map (deep). Returns an unsub. */
  subscribe(cb: () => void): () => void {
    const handler = () => cb()
    this.elements.observeDeep(handler)
    return () => this.elements.unobserveDeep(handler)
  }

  /** Snapshot all elements as plain objects, keyed by id. */
  snapshot(): Map<string, WhiteboardElement> {
    const out = new Map<string, WhiteboardElement>()
    this.elements.forEach((ymap, id) => {
      out.set(id, ymapToElement(ymap))
    })
    return out
  }

  has(id: string): boolean {
    return this.elements.has(id)
  }

  get(id: string): WhiteboardElement | undefined {
    const ymap = this.elements.get(id)
    return ymap ? ymapToElement(ymap) : undefined
  }

  /**
   * Tag every local mutation with the local clientID as the transaction
   * origin. This lets the local UndoManager (trackedOrigins = [clientID])
   * capture this user's own edits without also capturing remote ones.
   */
  private localOrigin(): number {
    return this.ydoc.clientID
  }

  /** Insert a new element. */
  add(el: WhiteboardElement): void {
    this.ydoc.transact(() => {
      const ymap = new Y.Map<unknown>()
      writeElementToYMap(el, ymap)
      this.elements.set(el.id, ymap)
    }, this.localOrigin())
  }

  /** Partially update an existing element's fields. */
  update(id: string, patch: Partial<WhiteboardElement>): void {
    const ymap = this.elements.get(id)
    if (!ymap) return
    this.ydoc.transact(() => {
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) ymap.set(key, value)
      }
    }, this.localOrigin())
  }

  /** Remove an element by id. */
  remove(id: string): void {
    // Wrap in a transaction so the deletion is captured as a single undo
    // step by the UndoManager (a bare delete is also a no-origin op that the
    // local manager would otherwise miss).
    this.ydoc.transact(() => {
      this.elements.delete(id)
    }, this.localOrigin())
  }

  /** Seed a visible test element to prove the render pipeline is connected. */
  seedTestElement(): void {
    if (this.elements.size > 0) return
    this.add({
      id: 'seed-rect',
      type: 'rectangle',
      x: 80,
      y: 80,
      width: 220,
      height: 140,
      strokeColor: DEFAULT_STROKE,
      fillColor: '#a5d8ff',
      strokeWidth: DEFAULT_STROKE_WIDTH,
    })
  }
}

/** Read a Y.Map element into a plain typed object. */
function ymapToElement(ymap: Y.Map<unknown>): WhiteboardElement {
  const get = <T,>(key: string): T => ymap.get(key) as T
  const type = get<string>('type') as WhiteboardElement['type']
  const base = {
    id: get<string>('id'),
    type,
    strokeColor: get<string>('strokeColor'),
    fillColor: get<string>('fillColor'),
    strokeWidth: get<number>('strokeWidth'),
  }
  if (type === 'freehand') {
    const yPoints = get<Y.Array<number>>('points')
    const points: number[] = yPoints ? yPoints.toArray() : []
    return {
      id: get<string>('id'),
      type,
      strokeColor: get<string>('strokeColor'),
      strokeWidth: get<number>('strokeWidth'),
      opacity: get<number>('opacity') ?? 1,
      points,
    }
  }
  if (type === 'line' || type === 'arrow') {
    return {
      ...base,
      type,
      x1: get<number>('x1'),
      y1: get<number>('y1'),
      x2: get<number>('x2'),
      y2: get<number>('y2'),
    }
  }
  if (type === 'text') {
    return {
      ...base,
      type,
      x: get<number>('x'),
      y: get<number>('y'),
      width: get<number>('width'),
      height: get<number>('height'),
      text: get<string>('text'),
      fontSize: get<number>('fontSize'),
    }
  }
  return {
    ...base,
    type: type as 'rectangle' | 'ellipse' | 'diamond',
    x: get<number>('x'),
    y: get<number>('y'),
    width: get<number>('width'),
    height: get<number>('height'),
  }
}

function writeElementToYMap(el: WhiteboardElement, ymap: Y.Map<unknown>): void {
  for (const [key, value] of Object.entries(el)) {
    if (key === 'points' && Array.isArray(value)) {
      const ya = new Y.Array<number>()
      ya.insert(0, value as number[])
      ymap.set(key, ya)
    } else {
      ymap.set(key, value)
    }
  }
}
