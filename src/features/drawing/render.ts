import { CANVAS_H, CANVAS_W, smoothSegments, type Tool } from './geometry'
import { backgroundOf, type DrawingDoc } from './doc'
import type { Stroke } from './ops'

export interface Paintable {
  tool: Tool
  c: string
  w: number
  p: readonly number[]
}

export const HIGHLIGHTER_ALPHA = 0.38
export const HIGHLIGHTER_WIDTH_FACTOR = 2.6

function strokeWidth(s: Paintable): number {
  return s.tool === 'highlighter' ? s.w * HIGHLIGHTER_WIDTH_FACTOR : s.tool === 'eraser' ? s.w * 2 : s.w
}

/**
 * Paints one stroke. The context must already be scaled so that 1 unit == 1 logical canvas unit.
 * `eraserColor` paints erasers as solid colour (used for live previews on top of the background);
 * without it erasers punch through the transparent ink layer.
 */
export function paintStroke(ctx: CanvasRenderingContext2D, s: Paintable, eraserColor?: string): void {
  const n = Math.floor(s.p.length / 2)
  if (n === 0) return
  const width = strokeWidth(s)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = width
  const erasing = s.tool === 'eraser'
  const color = erasing ? (eraserColor ?? '#000000') : s.c
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.globalAlpha = s.tool === 'highlighter' ? HIGHLIGHTER_ALPHA : 1
  ctx.globalCompositeOperation = erasing && !eraserColor ? 'destination-out' : 'source-over'

  if (s.tool === 'line' || s.tool === 'rect' || s.tool === 'ellipse') {
    if (n >= 2) {
      const [x0, y0, x1, y1] = [s.p[0], s.p[1], s.p[2], s.p[3]]
      ctx.beginPath()
      if (s.tool === 'line') {
        ctx.moveTo(x0, y0)
        ctx.lineTo(x1, y1)
      } else if (s.tool === 'rect') {
        ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0))
      } else {
        ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.max(0.5, Math.abs(x1 - x0) / 2), Math.max(0.5, Math.abs(y1 - y0) / 2), 0, 0, Math.PI * 2)
      }
      ctx.stroke()
    }
    ctx.restore()
    return
  }

  const path = smoothSegments(s.p)
  if (!path) {
    ctx.restore()
    return
  }
  if (path.segments.length === 0 || (n === 2 && s.p[0] === s.p[2] && s.p[1] === s.p[3])) {
    ctx.beginPath()
    ctx.arc(path.startX, path.startY, width / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    return
  }
  ctx.beginPath()
  ctx.moveTo(path.startX, path.startY)
  for (const seg of path.segments) ctx.quadraticCurveTo(seg.cx, seg.cy, seg.x, seg.y)
  ctx.stroke()
  ctx.restore()
}

/** Re-renders every committed stroke onto a transparent ink layer. */
export function paintInk(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], scale: number): void {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  for (const s of strokes) paintStroke(ctx, s)
  ctx.restore()
}

/** Renders the finished artwork (background + ink) to a PNG blob at `scale` x logical size. */
export async function exportPng(doc: DrawingDoc, scale = 2): Promise<{ blob: Blob; width: number; height: number }> {
  const width = Math.round(CANVAS_W * scale)
  const height = Math.round(CANVAS_H * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Your browser cannot render the drawing.')
  const ink = document.createElement('canvas')
  ink.width = width
  ink.height = height
  const inkCtx = ink.getContext('2d')
  if (!inkCtx) throw new Error('Your browser cannot render the drawing.')
  paintInk(inkCtx, doc.strokes, scale)
  ctx.fillStyle = backgroundOf(doc)
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(ink, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not create the image.')
  return { blob, width, height }
}
