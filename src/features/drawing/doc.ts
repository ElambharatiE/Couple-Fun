import { compareStrokes, normalizeOps, type BgOp, type ClearOp, type Op, type Stroke } from './ops'

/** Local, immutable view of the canvas. Strokes are z-ordered; `removed` guards against stale re-adds. */
export interface DrawingDoc {
  strokes: Stroke[]
  epoch: number
  clear: ClearOp | null
  bg: BgOp | null
  /** Strokes removed locally/remotely by undo during this session; ignored when a stale persisted copy arrives. */
  removed: ReadonlySet<string>
  /** Own undone strokes, newest last. Cleared as soon as a new stroke is drawn. */
  redo: Stroke[]
}

export const DEFAULT_BG = '#ffffff'

export function emptyDoc(): DrawingDoc {
  return { strokes: [], epoch: 0, clear: null, bg: null, removed: new Set(), redo: [] }
}

export function backgroundOf(doc: DrawingDoc): string {
  return doc.bg?.c ?? DEFAULT_BG
}

function insertSorted(strokes: Stroke[], stroke: Stroke): Stroke[] {
  const without = strokes.filter((s) => s.id !== stroke.id)
  let i = without.length
  while (i > 0 && compareStrokes(without[i - 1], stroke) > 0) i--
  return [...without.slice(0, i), stroke, ...without.slice(i)]
}

/** Adds a finished stroke (own commit, redo, or a partner's `end` message). Strokes from an older epoch are ignored. */
export function addStroke(doc: DrawingDoc, stroke: Stroke, opts: { keepRedo?: boolean } = {}): DrawingDoc {
  if (stroke.e < doc.epoch) return doc
  const removed = new Set(doc.removed)
  removed.delete(stroke.id)
  return {
    ...doc,
    strokes: insertSorted(doc.strokes, stroke),
    removed,
    redo: opts.keepRedo ? doc.redo : [],
  }
}

export function removeStroke(doc: DrawingDoc, id: string): DrawingDoc {
  if (!doc.strokes.some((s) => s.id === id)) {
    const removed = new Set(doc.removed).add(id)
    return { ...doc, removed }
  }
  return { ...doc, strokes: doc.strokes.filter((s) => s.id !== id), removed: new Set(doc.removed).add(id) }
}

function lastOwn(doc: DrawingDoc, me: string): Stroke | undefined {
  for (let i = doc.strokes.length - 1; i >= 0; i--) if (doc.strokes[i].u === me) return doc.strokes[i]
  return undefined
}

export function canUndo(doc: DrawingDoc, me: string): boolean {
  return lastOwn(doc, me) !== undefined
}

export function canRedo(doc: DrawingDoc): boolean {
  return doc.redo.length > 0
}

/** Undo only ever touches the caller's own strokes. */
export function undoOwn(doc: DrawingDoc, me: string): { doc: DrawingDoc; stroke: Stroke | null } {
  const target = lastOwn(doc, me)
  if (!target) return { doc, stroke: null }
  const next = removeStroke(doc, target.id)
  return { doc: { ...next, redo: [...doc.redo, target] }, stroke: target }
}

export function redoOwn(doc: DrawingDoc): { doc: DrawingDoc; stroke: Stroke | null } {
  const target = doc.redo[doc.redo.length - 1]
  if (!target) return { doc, stroke: null }
  const stroke: Stroke = target.e < doc.epoch ? { ...target, e: doc.epoch } : target
  const next = addStroke({ ...doc, redo: doc.redo.slice(0, -1) }, stroke, { keepRedo: true })
  return { doc: next, stroke }
}

/** Applies a clear marker if it is newer (higher epoch) than what we already know. */
export function applyClear(doc: DrawingDoc, clear: ClearOp): DrawingDoc {
  if (clear.e <= doc.epoch) return doc
  return { ...doc, epoch: clear.e, clear, strokes: doc.strokes.filter((s) => s.e >= clear.e), redo: [] }
}

export function nextClear(doc: DrawingDoc, user: string, id: string, now: number): ClearOp {
  return { k: 'clear', id, u: user, e: doc.epoch + 1, t: now }
}

export function applyBackground(doc: DrawingDoc, bg: BgOp): DrawingDoc {
  if (doc.bg && (doc.bg.t > bg.t || (doc.bg.t === bg.t && doc.bg.u >= bg.u))) return doc
  return { ...doc, bg }
}

export type IngestMode =
  /** First load: take everything, including our own persisted strokes. */
  | 'initial'
  /** Realtime/merge result: add partner strokes we do not know yet; never touch our own. */
  | 'merge'
  /** After a reconnect: the stored partner strokes replace our local copy of them (picks up missed undos). */
  | 'replace-others'

/** Folds a persisted op list into the local doc. */
export function ingestPersisted(doc: DrawingDoc, ops: readonly Op[], me: string, mode: IngestMode): DrawingDoc {
  const incoming = normalizeOps(ops)
  let next = incoming.clear ? applyClear(doc, incoming.clear) : doc
  if (incoming.bg) next = applyBackground(next, incoming.bg)

  const known = new Map(next.strokes.map((s) => [s.id, s]))
  let strokes = next.strokes
  if (mode === 'replace-others') {
    const persistedIds = new Set(incoming.strokes.map((s) => s.id))
    strokes = strokes.filter((s) => s.u === me || persistedIds.has(s.id))
  }
  for (const s of incoming.strokes) {
    if (s.e < next.epoch) continue
    if (mode !== 'initial' && s.u === me) continue
    if (known.has(s.id) || next.removed.has(s.id)) continue
    strokes = insertSorted(strokes, s)
  }
  return strokes === next.strokes ? next : { ...next, strokes }
}

/** The ops this client is responsible for persisting: its own strokes plus any clear/bg it authored. */
export function opsToPersist(doc: DrawingDoc, me: string): Op[] {
  const ops: Op[] = []
  if (doc.clear && doc.clear.u === me) ops.push(doc.clear)
  if (doc.bg && doc.bg.u === me) ops.push(doc.bg)
  for (const s of doc.strokes) if (s.u === me) ops.push(s)
  return ops
}
