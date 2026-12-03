import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { createCoupleChannel, removeChannel } from '@/lib/realtime'
import { fetchDrawingSession, persistDrawingOps, subscribeDrawingSession } from '@/api/drawing'
import {
  addStroke, applyBackground, applyClear, canRedo, canUndo, emptyDoc, ingestPersisted, nextClear, opsToPersist, redoOwn, removeStroke,
  undoOwn, type DrawingDoc, type IngestMode,
} from './doc'
import { estimateBytes, MAX_PERSISTED_BYTES, mergeForWrite, parseOps, type BgOp, type Stroke } from './ops'
import {
  applyPoints, BATCH_INTERVAL_MS, CURSOR_INTERVAL_MS, DRAW_EVENT, parseDrawMessage, pruneLive, PointBatcher, type DrawMessage, type LiveStroke,
  type StrokeMeta,
} from './protocol'
import { errorMessage } from '@/lib/utils'

const PERSIST_DEBOUNCE_MS = 1200
const PERSIST_MAX_WAIT_MS = 5000
const LIVE_STALE_MS = 8000
const DRAWING_IDLE_MS = 1600
const CURSOR_IDLE_MS = 2500

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'full'
export type LoadState = 'loading' | 'ready' | 'missing' | 'error'

export interface PartnerCursor {
  x: number
  y: number
  c: string
  down: boolean
  seen: number
}

/** Mutable render state read by the canvas every animation frame (kept out of React state on purpose). */
export interface LiveRenderState {
  version: number
  strokes: Map<string, LiveStroke>
  cursor: PartnerCursor | null
}

export interface DrawingSession {
  loadState: LoadState
  loadError: string | null
  doc: DrawingDoc
  live: React.MutableRefObject<LiveRenderState>
  title: string
  saveState: SaveState
  partnerPresent: boolean
  partnerDrawing: boolean
  undoable: boolean
  redoable: boolean
  /** Start a live stroke; returns controls used by the canvas while the pointer is down. */
  beginStroke: (meta: StrokeMeta) => StrokeSender
  commitStroke: (stroke: Stroke) => void
  undo: () => void
  redo: () => void
  clear: () => void
  setBackground: (color: string) => void
  sendCursor: (x: number, y: number, color: string, down: boolean) => void
  flush: () => Promise<void>
  reload: () => void
}

export interface StrokeSender {
  point: (x: number, y: number) => void
  shape: (x0: number, y0: number, x1: number, y1: number) => void
  cancel: () => void
}

/** Realtime strokes + debounced persistence for one drawing session. See docs/FEATURE_NOTES_TOGETHER.md. */
export function useDrawingSession(sessionId: string): DrawingSession {
  const { coupleId, userId, partnerId } = useActiveCouple()
  const [doc, setDoc] = useState<DrawingDoc>(emptyDoc)
  const docRef = useRef<DrawingDoc>(doc)
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [partnerPresent, setPartnerPresent] = useState(false)
  const [partnerDrawing, setPartnerDrawing] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  const live = useRef<LiveRenderState>({ version: 0, strokes: new Map(), cursor: null })
  const channelRef = useRef<RealtimeChannel | null>(null)
  const subscribedRef = useRef(false)
  const dirtyRef = useRef(false)
  const debounceRef = useRef<number | null>(null)
  const maxWaitRef = useRef<number | null>(null)
  const flushingRef = useRef<Promise<void> | null>(null)
  const loadedRef = useRef(false)
  const ownWriteRef = useRef<string | null>(null)
  const drawingTimerRef = useRef<number | null>(null)
  const lastCursorSend = useRef(0)

  const apply = useCallback((fn: (d: DrawingDoc) => DrawingDoc) => {
    const next = fn(docRef.current)
    if (next === docRef.current) return
    docRef.current = next
    setDoc(next)
  }, [])

  const bumpLive = useCallback(() => {
    live.current.version += 1
  }, [])

  const send = useCallback((payload: Record<string, unknown>) => {
    const ch = channelRef.current
    if (!ch || !subscribedRef.current) return
    void ch.send({ type: 'broadcast', event: DRAW_EVENT, payload: { ...payload, sess: sessionId, u: userId } })
  }, [sessionId, userId])

  // ---- persistence -------------------------------------------------------------------------
  const flush = useCallback(async (): Promise<void> => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current)
    if (maxWaitRef.current) window.clearTimeout(maxWaitRef.current)
    debounceRef.current = null
    maxWaitRef.current = null
    if (!loadedRef.current) return
    // Snapshot now: the effect cleanup may reset the doc right after this call returns.
    const mine = opsToPersist(docRef.current, userId)
    if (flushingRef.current) await flushingRef.current.catch(() => undefined)
    if (!dirtyRef.current) return
    dirtyRef.current = false
    const run = (async () => {
      setSaveState('saving')
      try {
        let tooBig = false
        const result = await persistDrawingOps(sessionId, (stored) => {
          const remote = parseOps(stored)
          const merged = mergeForWrite(remote, mine, userId)
          if (estimateBytes(merged) > MAX_PERSISTED_BYTES) {
            tooBig = true
            return remote
          }
          return merged
        })
        ownWriteRef.current = result.updatedAt
        apply((d) => ingestPersisted(d, result.ops, userId, 'merge'))
        setSaveState(tooBig ? 'full' : dirtyRef.current ? 'dirty' : 'saved')
      } catch {
        dirtyRef.current = true
        setSaveState('error')
      }
    })()
    flushingRef.current = run
    await run
    if (flushingRef.current === run) flushingRef.current = null
  }, [apply, sessionId, userId])

  const markDirty = useCallback(() => {
    dirtyRef.current = true
    setSaveState((s) => (s === 'full' ? s : 'dirty'))
    if (debounceRef.current) window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => void flush(), PERSIST_DEBOUNCE_MS)
    if (!maxWaitRef.current) maxWaitRef.current = window.setTimeout(() => void flush(), PERSIST_MAX_WAIT_MS)
  }, [flush])

  // Retry after an error with a gentle backoff.
  useEffect(() => {
    if (saveState !== 'error') return
    const id = window.setTimeout(() => void flush(), 6000)
    return () => window.clearTimeout(id)
  }, [saveState, flush])

  // ---- load + realtime ---------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    docRef.current = emptyDoc()
    setDoc(docRef.current)
    live.current = { version: 0, strokes: new Map(), cursor: null }
    dirtyRef.current = false
    loadedRef.current = false
    setLoadState('loading')

    async function pull(mode: IngestMode) {
      const row = await fetchDrawingSession(sessionId)
      if (cancelled) return
      if (!row) {
        setLoadState('missing')
        return
      }
      setTitle(row.title)
      apply((d) => ingestPersisted(d, parseOps(row.strokes), userId, mode))
      if (mode === 'initial') loadedRef.current = true
      setLoadState('ready')
    }

    pull('initial').catch((e: unknown) => {
      if (cancelled) return
      setLoadError(errorMessage(e))
      setLoadState('error')
    })

    let refetch: number | null = null
    const unsubscribeRow = subscribeDrawingSession(sessionId, (updatedAt) => {
      if (updatedAt && updatedAt === ownWriteRef.current) return
      if (refetch) window.clearTimeout(refetch)
      refetch = window.setTimeout(() => void pull('merge').catch(() => undefined), 300)
    })

    const channel = createCoupleChannel(coupleId, 'draw', { presenceKey: userId })
    channelRef.current = channel
    let everSubscribed = false

    const noteActive = () => {
      setPartnerDrawing(true)
      if (drawingTimerRef.current) window.clearTimeout(drawingTimerRef.current)
      drawingTimerRef.current = window.setTimeout(() => setPartnerDrawing(false), DRAWING_IDLE_MS)
    }

    const handle = (msg: DrawMessage) => {
      if (msg.sess !== sessionId || msg.u !== partnerId) return
      const now = Date.now()
      switch (msg.type) {
        case 'pts':
          live.current.strokes = applyPoints(live.current.strokes, msg, now)
          live.current.cursor = { x: msg.pts[msg.pts.length - 2], y: msg.pts[msg.pts.length - 1], c: msg.meta.c, down: true, seen: now }
          bumpLive()
          noteActive()
          break
        case 'end':
          live.current.strokes.delete(msg.stroke.id)
          live.current.cursor = live.current.cursor && { ...live.current.cursor, down: false, seen: now }
          bumpLive()
          apply((d) => addStroke(d, msg.stroke, { keepRedo: true }))
          break
        case 'undo':
          live.current.strokes.delete(msg.sid)
          bumpLive()
          apply((d) => removeStroke(d, msg.sid))
          break
        case 'clear':
          live.current.strokes = new Map()
          bumpLive()
          apply((d) => applyClear(d, msg.clear))
          break
        case 'bg':
          apply((d) => applyBackground(d, msg.bg))
          break
        case 'cursor':
          live.current.cursor = { x: msg.x, y: msg.y, c: msg.c, down: msg.down, seen: now }
          bumpLive()
          if (msg.down) noteActive()
          break
      }
    }

    channel
      .on('broadcast', { event: DRAW_EVENT }, ({ payload }) => {
        const msg = parseDrawMessage(payload)
        if (msg) handle(msg)
      })
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<string, Array<{ sess?: string }>>
        setPartnerPresent((state[partnerId] ?? []).some((m) => m.sess === sessionId))
      })
      .subscribe((status) => {
        const ok = status === 'SUBSCRIBED'
        subscribedRef.current = ok
        if (!ok) return
        void channel.track({ user_id: userId, sess: sessionId })
        // After a reconnect we may have missed undo/clear messages: trust the stored partner strokes again.
        if (everSubscribed) void pull('replace-others').catch(() => undefined)
        everSubscribed = true
      })

    const sweep = window.setInterval(() => {
      const now = Date.now()
      const pruned = pruneLive(live.current.strokes, now, LIVE_STALE_MS)
      let changed = pruned.size !== live.current.strokes.size
      const cur = live.current.cursor
      if (cur && now - cur.seen > CURSOR_IDLE_MS) {
        live.current.cursor = null
        changed = true
      }
      if (changed) {
        live.current.strokes = pruned
        bumpLive()
      }
    }, 1000)

    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      window.clearInterval(sweep)
      if (refetch) window.clearTimeout(refetch)
      if (drawingTimerRef.current) window.clearTimeout(drawingTimerRef.current)
      unsubscribeRow()
      subscribedRef.current = false
      channelRef.current = null
      removeChannel(channel)
      setPartnerPresent(false)
      setPartnerDrawing(false)
      // Best-effort save of anything still waiting for the debounce timer.
      void flush()
    }
  }, [apply, bumpLive, coupleId, flush, partnerId, reloadTick, sessionId, userId])

  // ---- local actions -----------------------------------------------------------------------
  const beginStroke = useCallback(
    (meta: StrokeMeta): StrokeSender => {
      const batcher = new PointBatcher(meta)
      let timer: number | null = null
      let cancelled = false
      const emit = () => {
        timer = null
        const batch = batcher.take()
        if (batch && !cancelled) send({ type: 'pts', meta, pts: batch.pts, replace: batch.replace })
      }
      const schedule = () => {
        if (timer === null) timer = window.setTimeout(emit, BATCH_INTERVAL_MS)
      }
      return {
        point: (x, y) => {
          batcher.push(x, y)
          schedule()
        },
        shape: (x0, y0, x1, y1) => {
          batcher.setShape(x0, y0, x1, y1)
          schedule()
        },
        cancel: () => {
          cancelled = true
          if (timer !== null) window.clearTimeout(timer)
        },
      }
    },
    [send],
  )

  const commitStroke = useCallback(
    (stroke: Stroke) => {
      apply((d) => addStroke(d, stroke))
      send({ type: 'end', stroke })
      markDirty()
    },
    [apply, markDirty, send],
  )

  const undo = useCallback(() => {
    const { doc: next, stroke } = undoOwn(docRef.current, userId)
    if (!stroke) return
    docRef.current = next
    setDoc(next)
    send({ type: 'undo', sid: stroke.id })
    markDirty()
  }, [markDirty, send, userId])

  const redo = useCallback(() => {
    const { doc: next, stroke } = redoOwn(docRef.current)
    if (!stroke) return
    docRef.current = next
    setDoc(next)
    send({ type: 'end', stroke })
    markDirty()
  }, [markDirty, send])

  const clear = useCallback(() => {
    const op = nextClear(docRef.current, userId, crypto.randomUUID(), Date.now())
    live.current.strokes = new Map()
    bumpLive()
    apply((d) => applyClear(d, op))
    send({ type: 'clear', clear: op })
    markDirty()
    void flush()
  }, [apply, bumpLive, flush, markDirty, send, userId])

  const setBackground = useCallback(
    (color: string) => {
      const bg: BgOp = { k: 'bg', id: 'bg', u: userId, c: color, t: Date.now() }
      apply((d) => applyBackground(d, bg))
      send({ type: 'bg', bg })
      markDirty()
    },
    [apply, markDirty, send, userId],
  )

  const sendCursor = useCallback(
    (x: number, y: number, color: string, down: boolean) => {
      const now = performance.now()
      if (now - lastCursorSend.current < CURSOR_INTERVAL_MS) return
      lastCursorSend.current = now
      send({ type: 'cursor', x, y, c: color, down })
    },
    [send],
  )

  return {
    loadState,
    loadError,
    doc,
    live,
    title,
    saveState,
    partnerPresent,
    partnerDrawing,
    undoable: canUndo(doc, userId),
    redoable: canRedo(doc),
    beginStroke,
    commitStroke,
    undo,
    redo,
    clear,
    setBackground,
    sendCursor,
    flush,
    reload: () => setReloadTick((t) => t + 1),
  }
}
