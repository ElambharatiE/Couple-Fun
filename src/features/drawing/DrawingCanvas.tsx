import { useCallback, useEffect, useRef, useState } from 'react'
import { CANVAS_ASPECT, CANVAS_H, CANVAS_W, clampToCanvas, isShapeTool, quantize, shapePoints, simplifyStroke, type Tool } from './geometry'
import { backgroundOf, type DrawingDoc } from './doc'
import type { Stroke } from './ops'
import { paintInk, paintStroke } from './render'
import type { DrawingSession, StrokeSender } from './useDrawingSession'

interface Props {
  session: DrawingSession
  userId: string
  tool: Tool
  color: string
  size: number
  disabled?: boolean
  partnerLabel: string
}

interface OwnStroke {
  pointerId: number
  stroke: Stroke
  sender: StrokeSender
  startX: number
  startY: number
}

const MIN_SAMPLE_DIST = 0.6

/** Responsive, HiDPI canvas. Pointer events cover mouse, touch and pen; strokes render incrementally. */
export function DrawingCanvas({ session, userId, tool, color, size, disabled, partnerLabel }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [cssSize, setCssSize] = useState({ w: 600, h: 450 })
  const docRef = useRef<DrawingDoc>(session.doc)
  const own = useRef<OwnStroke | null>(null)
  const pendingOwnRef = useRef<Stroke | null>(null)
  const inkRef = useRef<HTMLCanvasElement | null>(null)
  const inkStrokes = useRef<readonly Stroke[]>([])
  const frame = useRef({ lastLive: -1, dirty: true, scale: 1 })
  const settings = useRef({ tool, color, size })
  const sessionRef = useRef(session)

  useEffect(() => {
    docRef.current = session.doc
    sessionRef.current = session
    settings.current = { tool, color, size }
    frame.current.dirty = true
  }, [session, tool, color, size])

  // Fit the canvas into the available width and viewport height, keeping the 4:3 logical aspect ratio.
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => {
      const maxH = Math.max(240, window.innerHeight * 0.62)
      const w = Math.max(200, Math.min(el.clientWidth, maxH * CANVAS_ASPECT))
      setCssSize({ w: Math.floor(w), h: Math.floor(w / CANVAS_ASPECT) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  // Backing store sized for the device pixel ratio; ink layer is rebuilt at the new size.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    canvas.width = Math.round(cssSize.w * dpr)
    canvas.height = Math.round(cssSize.h * dpr)
    const ink = inkRef.current ?? document.createElement('canvas')
    ink.width = canvas.width
    ink.height = canvas.height
    inkRef.current = ink
    inkStrokes.current = []
    frame.current.scale = canvas.width / CANVAS_W
    frame.current.dirty = true
  }, [cssSize])

  // One animation loop; it only paints when something changed.
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const canvas = canvasRef.current
      const ink = inkRef.current
      const ctx = canvas?.getContext('2d')
      const inkCtx = ink?.getContext('2d')
      if (!canvas || !ink || !ctx || !inkCtx) return
      const f = frame.current
      const liveState = sessionRef.current.live.current
      const doc = docRef.current

      const strokes = doc.strokes
      if (strokes !== inkStrokes.current) {
        const prev = inkStrokes.current
        const appended = strokes.length === prev.length + 1 && prev.every((s, i) => s === strokes[i])
        if (appended) {
          inkCtx.save()
          inkCtx.setTransform(f.scale, 0, 0, f.scale, 0, 0)
          paintStroke(inkCtx, strokes[strokes.length - 1])
          inkCtx.restore()
        } else {
          paintInk(inkCtx, strokes, f.scale)
        }
        inkStrokes.current = strokes
        f.dirty = true
      }
      if (liveState.version !== f.lastLive) {
        f.lastLive = liveState.version
        f.dirty = true
      }
      const pendingOwn = pendingOwnRef.current
      if (pendingOwn && strokes.some((s) => s.id === pendingOwn.id)) {
        pendingOwnRef.current = null
        f.dirty = true
      }
      if (own.current || pendingOwnRef.current) f.dirty = true
      if (!f.dirty) return
      f.dirty = false

      const bg = backgroundOf(doc)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(ink, 0, 0)
      ctx.setTransform(f.scale, 0, 0, f.scale, 0, 0)
      for (const s of liveState.strokes.values()) paintStroke(ctx, { ...s.meta, p: s.p }, bg)
      const mine = own.current?.stroke ?? pendingOwnRef.current
      if (mine) paintStroke(ctx, mine, bg)
      const cursor = liveState.cursor
      if (cursor) {
        ctx.save()
        ctx.globalAlpha = 0.9
        ctx.strokeStyle = cursor.c
        ctx.fillStyle = cursor.c
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.arc(cursor.x, cursor.y, cursor.down ? 10 : 14, 0, Math.PI * 2)
        ctx.stroke()
        ctx.font = '600 26px system-ui, sans-serif'
        ctx.fillText(partnerLabel, cursor.x + 18, cursor.y - 14)
        ctx.restore()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [partnerLabel])

  const toLogical = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const rect = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect()
    return clampToCanvas(((e.clientX - rect.left) / rect.width) * CANVAS_W, ((e.clientY - rect.top) / rect.height) * CANVAS_H)
  }, [])

  const finish = useCallback(
    (commit: boolean) => {
      const o = own.current
      if (!o) return
      own.current = null
      o.sender.cancel()
      const s = o.stroke
      const shape = isShapeTool(s.tool)
      const p = shape ? s.p : simplifyStroke(s.p)
      const tooSmallShape = shape && Math.hypot(p[2] - p[0], p[3] - p[1]) < 3
      if (!commit || tooSmallShape || p.length < 2) {
        frame.current.dirty = true
        return
      }
      const final: Stroke = { ...s, p: p.length === 2 ? [p[0], p[1]] : p }
      pendingOwnRef.current = final
      sessionRef.current.commitStroke(final)
    },
    [],
  )

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || own.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const [x, y] = toLogical(e)
    const s = settings.current
    const id = crypto.randomUUID()
    const meta = { sid: id, tool: s.tool, c: s.color, w: s.size, e: docRef.current.epoch, t: Date.now() }
    const sender = sessionRef.current.beginStroke(meta)
    const shape = isShapeTool(s.tool)
    const stroke: Stroke = { k: 'stroke', id, u: userId, tool: s.tool, c: s.color, w: s.size, e: meta.e, t: meta.t, p: shape ? shapePoints(x, y, x, y) : [quantize(x), quantize(y)] }
    own.current = { pointerId: e.pointerId, stroke, sender, startX: x, startY: y }
    if (shape) sender.shape(x, y, x, y)
    else sender.point(x, y)
    frame.current.dirty = true
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const o = own.current
    if (!o) {
      if (!disabled && e.pointerType === 'mouse') {
        const [x, y] = toLogical(e)
        sessionRef.current.sendCursor(x, y, settings.current.color, false)
      }
      return
    }
    if (o.pointerId !== e.pointerId) return
    const native = e.nativeEvent
    const samples = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const events = samples.length > 0 ? samples : [native]
    for (const ev of events) {
      const [x, y] = toLogical(ev)
      if (isShapeTool(o.stroke.tool)) {
        o.stroke = { ...o.stroke, p: shapePoints(o.startX, o.startY, x, y) }
        o.sender.shape(o.startX, o.startY, x, y)
      } else {
        const p = o.stroke.p
        const lx = p[p.length - 2]
        const ly = p[p.length - 1]
        if (Math.hypot(x - lx, y - ly) < MIN_SAMPLE_DIST) continue
        p.push(quantize(x), quantize(y))
        o.sender.point(x, y)
      }
    }
    frame.current.dirty = true
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (own.current?.pointerId !== e.pointerId) return
    finish(true)
  }

  return (
    <div ref={wrapRef} className="w-full">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Shared drawing canvas. Draw with a mouse, finger or pen."
        style={{ width: cssSize.w, height: cssSize.h, touchAction: 'none' }}
        className={`mx-auto block rounded-2xl border bg-white shadow-soft ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-crosshair'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={() => finish(true)}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  )
}
