/** Pure geometry helpers for the shared canvas. All coordinates are in logical canvas units. */

export const CANVAS_W = 1200
export const CANVAS_H = 900
export const CANVAS_ASPECT = CANVAS_W / CANVAS_H

export type ShapeTool = 'line' | 'rect' | 'ellipse'
export type Tool = 'pen' | 'highlighter' | 'eraser' | ShapeTool

export const TOOLS: readonly Tool[] = ['pen', 'highlighter', 'eraser', 'line', 'rect', 'ellipse']

export function isShapeTool(tool: Tool): tool is ShapeTool {
  return tool === 'line' || tool === 'rect' || tool === 'ellipse'
}

/** One decimal is far below a physical pixel on any screen and keeps the persisted JSON small. */
export function quantize(n: number): number {
  return Math.round(n * 10) / 10
}

export function clampToCanvas(x: number, y: number): [number, number] {
  return [Math.min(CANVAS_W, Math.max(0, x)), Math.min(CANVAS_H, Math.max(0, y))]
}

/** Drops points closer than `minDist` to the previously kept point; always keeps the first and last point. */
export function dropClosePoints(flat: readonly number[], minDist: number): number[] {
  const n = Math.floor(flat.length / 2)
  if (n <= 2) return flat.slice(0, n * 2)
  const out: number[] = [flat[0], flat[1]]
  let lx = flat[0]
  let ly = flat[1]
  for (let i = 1; i < n - 1; i++) {
    const x = flat[i * 2]
    const y = flat[i * 2 + 1]
    if (Math.hypot(x - lx, y - ly) >= minDist) {
      out.push(x, y)
      lx = x
      ly = y
    }
  }
  out.push(flat[(n - 1) * 2], flat[(n - 1) * 2 + 1])
  return out
}

function perpendicularDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Ramer–Douglas–Peucker simplification (iterative, so long strokes cannot overflow the call stack). */
export function simplifyRdp(flat: readonly number[], epsilon: number): number[] {
  const n = Math.floor(flat.length / 2)
  if (n <= 2) return flat.slice(0, n * 2)
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack: Array<[number, number]> = [[0, n - 1]]
  while (stack.length) {
    const [s, e] = stack.pop() as [number, number]
    let maxD = 0
    let idx = -1
    for (let i = s + 1; i < e; i++) {
      const d = perpendicularDistance(flat[i * 2], flat[i * 2 + 1], flat[s * 2], flat[s * 2 + 1], flat[e * 2], flat[e * 2 + 1])
      if (d > maxD) {
        maxD = d
        idx = i
      }
    }
    if (idx !== -1 && maxD > epsilon) {
      keep[idx] = 1
      stack.push([s, idx], [idx, e])
    }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(flat[i * 2], flat[i * 2 + 1])
  return out
}

/** Prepares a finished freehand stroke for storage: thin out, simplify, quantize. */
export function simplifyStroke(flat: readonly number[]): number[] {
  return simplifyRdp(dropClosePoints(flat, 0.8), 0.4).map(quantize)
}

/** Shapes are stored as their two defining corner points. */
export function shapePoints(x0: number, y0: number, x1: number, y1: number): number[] {
  return [quantize(x0), quantize(y0), quantize(x1), quantize(y1)]
}

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function pointsBounds(flat: readonly number[]): Bounds | null {
  if (flat.length < 2) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i + 1 < flat.length; i += 2) {
    minX = Math.min(minX, flat[i])
    maxX = Math.max(maxX, flat[i])
    minY = Math.min(minY, flat[i + 1])
    maxY = Math.max(maxY, flat[i + 1])
  }
  return { minX, minY, maxX, maxY }
}

/** Midpoint-quadratic path segments: a smooth curve through freehand points without overshoot. */
export interface QuadSegment {
  cx: number
  cy: number
  x: number
  y: number
}

export function smoothSegments(flat: readonly number[]): { startX: number; startY: number; segments: QuadSegment[] } | null {
  const n = Math.floor(flat.length / 2)
  if (n === 0) return null
  const startX = flat[0]
  const startY = flat[1]
  const segments: QuadSegment[] = []
  if (n === 1) return { startX, startY, segments }
  if (n === 2) {
    segments.push({ cx: flat[0], cy: flat[1], x: flat[2], y: flat[3] })
    return { startX, startY, segments }
  }
  for (let i = 1; i < n - 1; i++) {
    const cx = flat[i * 2]
    const cy = flat[i * 2 + 1]
    const x = (cx + flat[(i + 1) * 2]) / 2
    const y = (cy + flat[(i + 1) * 2 + 1]) / 2
    segments.push({ cx, cy, x, y })
  }
  const last = n - 1
  segments.push({ cx: flat[last * 2], cy: flat[last * 2 + 1], x: flat[last * 2], y: flat[last * 2 + 1] })
  return { startX, startY, segments }
}
