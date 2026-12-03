import { isShapeTool, TOOLS, type Tool } from './geometry'
import { isColor, MAX_POINTS_PER_STROKE, MAX_STROKE_WIDTH, parseOp, parseStroke, type BgOp, type ClearOp, type Stroke } from './ops'

export const DRAW_EVENT = 'draw'
/** Live points are flushed at most this often (ms). */
export const BATCH_INTERVAL_MS = 40
export const CURSOR_INTERVAL_MS = 60

export interface StrokeMeta {
  sid: string
  tool: Tool
  c: string
  w: number
  e: number
  t: number
}

export type DrawMessage =
  | { type: 'pts'; sess: string; u: string; meta: StrokeMeta; pts: number[]; replace: boolean }
  | { type: 'end'; sess: string; u: string; stroke: Stroke }
  | { type: 'undo'; sess: string; u: string; sid: string }
  | { type: 'clear'; sess: string; u: string; clear: ClearOp }
  | { type: 'bg'; sess: string; u: string; bg: BgOp }
  | { type: 'cursor'; sess: string; u: string; x: number; y: number; c: string; down: boolean }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function parseMeta(v: unknown): StrokeMeta | null {
  if (!isRecord(v)) return null
  const { sid, tool, c, w, e, t } = v
  if (typeof sid !== 'string' || sid.length === 0 || sid.length > 64) return null
  if (typeof tool !== 'string' || !(TOOLS as readonly string[]).includes(tool)) return null
  if (!isColor(c) || !finite(w) || w <= 0 || w > MAX_STROKE_WIDTH || !finite(e) || !finite(t)) return null
  return { sid, tool: tool as Tool, c, w, e, t }
}

/** Validates an untrusted broadcast payload. Unknown or malformed messages yield null. */
export function parseDrawMessage(payload: unknown): DrawMessage | null {
  if (!isRecord(payload)) return null
  const { type, sess, u } = payload
  if (typeof type !== 'string' || typeof sess !== 'string' || typeof u !== 'string') return null
  switch (type) {
    case 'pts': {
      const meta = parseMeta(payload.meta)
      const pts = payload.pts
      if (!meta || !Array.isArray(pts) || pts.length === 0 || pts.length % 2 !== 0 || pts.length > MAX_POINTS_PER_STROKE * 2) return null
      if (!pts.every(finite)) return null
      return { type, sess, u, meta, pts: pts as number[], replace: payload.replace === true }
    }
    case 'end': {
      const stroke = parseStroke(payload.stroke)
      return stroke ? { type, sess, u, stroke } : null
    }
    case 'undo':
      return typeof payload.sid === 'string' ? { type, sess, u, sid: payload.sid } : null
    case 'clear': {
      const op = parseOp(payload.clear)
      return op?.k === 'clear' ? { type, sess, u, clear: op } : null
    }
    case 'bg': {
      const op = parseOp(payload.bg)
      return op?.k === 'bg' ? { type, sess, u, bg: op } : null
    }
    case 'cursor':
      if (!finite(payload.x) || !finite(payload.y) || !isColor(payload.c)) return null
      return { type, sess, u, x: payload.x, y: payload.y, c: payload.c, down: payload.down === true }
    default:
      return null
  }
}

/** A partner's stroke that is still being drawn. */
export interface LiveStroke {
  meta: StrokeMeta
  p: number[]
  lastSeen: number
}

/** Applies a `pts` message to the live-stroke map (append for freehand, replace for shapes). */
export function applyPoints(live: ReadonlyMap<string, LiveStroke>, msg: Extract<DrawMessage, { type: 'pts' }>, now: number): Map<string, LiveStroke> {
  const next = new Map(live)
  const prev = next.get(msg.meta.sid)
  const replace = msg.replace || isShapeTool(msg.meta.tool)
  const p = prev && !replace ? [...prev.p, ...msg.pts] : [...msg.pts]
  next.set(msg.meta.sid, { meta: msg.meta, p: p.slice(0, MAX_POINTS_PER_STROKE * 2), lastSeen: now })
  return next
}

export function pruneLive(live: ReadonlyMap<string, LiveStroke>, now: number, maxAgeMs: number): Map<string, LiveStroke> {
  const next = new Map<string, LiveStroke>()
  for (const [id, s] of live) if (now - s.lastSeen <= maxAgeMs) next.set(id, s)
  return next
}

/**
 * Collects pointer samples between network flushes so a fast stroke becomes a handful of messages
 * instead of one per pointer event. Freehand strokes append; shapes replace (only the latest corner pair matters).
 */
export class PointBatcher {
  private pending: number[] = []
  private replace = false

  constructor(readonly meta: StrokeMeta) {
    this.replace = isShapeTool(meta.tool)
  }

  /** Freehand strokes: queue one sample. */
  push(x: number, y: number): void {
    this.pending.push(x, y)
  }

  /** Shapes: replace the pending message with the current corner pair. */
  setShape(x0: number, y0: number, x1: number, y1: number): void {
    this.pending = [x0, y0, x1, y1]
  }

  get hasPending(): boolean {
    return this.pending.length > 0
  }

  take(): { pts: number[]; replace: boolean } | null {
    if (this.pending.length === 0) return null
    const pts = this.pending
    this.pending = []
    return { pts, replace: this.replace }
  }
}
