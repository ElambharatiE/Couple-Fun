import { CANVAS_H, CANVAS_W, TOOLS, type Tool } from './geometry'

/**
 * Persisted/broadcast drawing model. `drawing_sessions.strokes` is a jsonb array of "ops":
 *  - stroke: one finished pen/highlighter/eraser/shape stroke, owned by the user who drew it
 *  - clear:  "clear the canvas" marker. `e` is the new epoch; strokes with a lower epoch are dropped
 *  - bg:     canvas background colour (last writer wins)
 * Epochs (instead of clock comparisons) keep "clear" deterministic when the two devices' clocks disagree.
 */
export interface Stroke {
  k: 'stroke'
  id: string
  u: string
  tool: Tool
  c: string
  w: number
  /** Epoch the stroke was drawn in. */
  e: number
  /** Start time (ms). Only used for z-ordering. */
  t: number
  /** Flat [x0, y0, x1, y1, ...] in logical canvas units. Shapes use exactly two points. */
  p: number[]
}

export interface ClearOp {
  k: 'clear'
  id: string
  u: string
  e: number
  t: number
}

export interface BgOp {
  k: 'bg'
  id: 'bg'
  u: string
  c: string
  t: number
}

export type Op = Stroke | ClearOp | BgOp

export const MAX_POINTS_PER_STROKE = 4000
export const MAX_STROKE_WIDTH = 80
/** Soft cap for the persisted jsonb document; keeps rows and realtime payloads comfortably small. */
export const MAX_PERSISTED_BYTES = 3_000_000
const COLOR_RE = /^#[0-9a-fA-F]{6}$/

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function isColor(v: unknown): v is string {
  return typeof v === 'string' && COLOR_RE.test(v)
}

/** Validates untrusted JSON (database rows or broadcast payloads) into a Stroke, or null. */
export function parseStroke(v: unknown): Stroke | null {
  if (!isRecord(v)) return null
  const { id, u, tool, c, w, e, t, p } = v
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return null
  if (typeof u !== 'string' || u.length === 0) return null
  if (typeof tool !== 'string' || !(TOOLS as readonly string[]).includes(tool)) return null
  if (!isColor(c)) return null
  if (!isFiniteNumber(w) || w <= 0 || w > MAX_STROKE_WIDTH) return null
  if (!isFiniteNumber(e) || e < 0 || !isFiniteNumber(t)) return null
  if (!Array.isArray(p) || p.length < 2 || p.length % 2 !== 0 || p.length > MAX_POINTS_PER_STROKE * 2) return null
  for (const n of p) if (!isFiniteNumber(n) || n < -50 || n > Math.max(CANVAS_W, CANVAS_H) + 50) return null
  return { k: 'stroke', id, u, tool: tool as Tool, c, w, e: Math.floor(e), t, p: p as number[] }
}

export function parseOp(v: unknown): Op | null {
  if (!isRecord(v)) return null
  if (v.k === 'stroke') return parseStroke(v)
  if (v.k === 'clear') {
    if (typeof v.id !== 'string' || typeof v.u !== 'string' || !isFiniteNumber(v.e) || v.e < 0 || !isFiniteNumber(v.t)) return null
    return { k: 'clear', id: v.id, u: v.u, e: Math.floor(v.e), t: v.t }
  }
  if (v.k === 'bg') {
    if (typeof v.u !== 'string' || !isColor(v.c) || !isFiniteNumber(v.t)) return null
    return { k: 'bg', id: 'bg', u: v.u, c: v.c, t: v.t }
  }
  return null
}

/** Tolerant parser: anything that is not a valid op is dropped instead of breaking the canvas. */
export function parseOps(json: unknown): Op[] {
  if (!Array.isArray(json)) return []
  const out: Op[] = []
  for (const item of json) {
    const op = parseOp(item)
    if (op) out.push(op)
  }
  return out
}

export function compareStrokes(a: Stroke, b: Stroke): number {
  return a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

export interface NormalizedOps {
  strokes: Stroke[]
  epoch: number
  clear: ClearOp | null
  bg: BgOp | null
}

/** Canonical form: de-duplicated by id, only the newest clear/bg kept, pre-clear strokes dropped, z-ordered. */
export function normalizeOps(ops: readonly Op[]): NormalizedOps {
  let clear: ClearOp | null = null
  let bg: BgOp | null = null
  const byId = new Map<string, Stroke>()
  for (const op of ops) {
    if (op.k === 'clear') {
      if (!clear || op.e > clear.e || (op.e === clear.e && op.t > clear.t)) clear = op
    } else if (op.k === 'bg') {
      if (!bg || op.t > bg.t || (op.t === bg.t && op.u > bg.u)) bg = op
    } else {
      byId.set(op.id, op)
    }
  }
  const epoch = clear?.e ?? 0
  const strokes = [...byId.values()].filter((s) => s.e >= epoch).sort(compareStrokes)
  return { strokes, epoch, clear, bg }
}

export function toOps(n: NormalizedOps): Op[] {
  const ops: Op[] = []
  if (n.clear) ops.push(n.clear)
  if (n.bg) ops.push(n.bg)
  return ops.concat(n.strokes)
}

/**
 * Merge used for every persisted write. Each client is authoritative ONLY for ops it authored
 * (`u === me`); everything authored by the partner is taken from what is currently stored.
 * So concurrent writers can never delete each other's strokes, and an undo (an own stroke missing from `mine`)
 * is persisted by simply omitting it. The write itself is guarded by an optimistic-concurrency check in the API layer.
 */
export function mergeForWrite(remote: readonly Op[], mine: readonly Op[], me: string): Op[] {
  const others = remote.filter((op) => op.u !== me)
  return toOps(normalizeOps([...others, ...mine]))
}

export function estimateBytes(ops: readonly Op[]): number {
  return JSON.stringify(ops).length
}
