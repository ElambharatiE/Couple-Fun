import { useCallback, useEffect, useRef, useState } from 'react'
import { detectRecorderSupport, isPermissionDenied, permissionMessage, unsupportedMessage, type RecorderKind } from './recorderLogic'

export type RecorderStatus = 'idle' | 'requesting' | 'ready' | 'recording' | 'denied' | 'unsupported' | 'error'

export interface RecordingResult {
  blob: Blob
  durationMs: number
  mime: string
}

const MIN_MS = 700
const LEVEL_BARS = 28

interface Options {
  kind: RecorderKind
  maxMs: number
  onComplete: (result: RecordingResult, reason: 'stopped' | 'limit') => void
  onTooShort?: () => void
}

/** MediaRecorder wrapper with permission/unsupported states, a hard time limit and a live level meter. */
export function useRecorder({ kind, maxMs, onComplete, onTooShort }: Options) {
  const [status, setStatus] = useState<RecorderStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [levels, setLevels] = useState<number[]>(() => Array(LEVEL_BARS).fill(0))
  const [stream, setStream] = useState<MediaStream | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const mimeRef = useRef('')
  const startedRef = useRef(0)
  const cancelledRef = useRef(false)
  const epochRef = useRef(0)
  const limitRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const cb = useRef({ onComplete, onTooShort })
  useEffect(() => {
    cb.current = { onComplete, onTooShort }
  })

  const teardown = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    timerRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    void audioCtxRef.current?.close().catch(() => undefined)
    audioCtxRef.current = null
    analyserRef.current = null
    recorderRef.current = null
    setStream(null)
  }, [])

  const prepare = useCallback(async (): Promise<boolean> => {
    if (streamRef.current) return true
    setError(null)
    const support = detectRecorderSupport(kind, {
      hasMediaDevices: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
      recorder: typeof MediaRecorder !== 'undefined' ? MediaRecorder : null,
    })
    if (!support.ok) {
      setStatus('unsupported')
      setError(unsupportedMessage(support.reason, kind))
      return false
    }
    mimeRef.current = support.mime
    setStatus('requesting')
    const epoch = epochRef.current
    try {
      const s = await navigator.mediaDevices.getUserMedia(
        kind === 'audio'
          ? { audio: { echoCancellation: true, noiseSuppression: true } }
          : { audio: true, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } } },
      )
      if (epoch !== epochRef.current) {
        s.getTracks().forEach((t) => t.stop())
        return false
      }
      streamRef.current = s
      setStream(s)
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (Ctx && s.getAudioTracks().length > 0) {
          const ctx = new Ctx()
          const analyser = ctx.createAnalyser()
          analyser.fftSize = 256
          ctx.createMediaStreamSource(s).connect(analyser)
          audioCtxRef.current = ctx
          analyserRef.current = analyser
        }
      } catch {
        // The level meter is cosmetic.
      }
      setStatus('ready')
      return true
    } catch (e) {
      setStatus(isPermissionDenied(e) ? 'denied' : 'error')
      setError(permissionMessage(e, kind))
      return false
    }
  }, [kind])

  const finish = useCallback(() => {
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') rec.stop()
  }, [])

  const record = useCallback(() => {
    const s = streamRef.current
    if (!s) return
    try {
      const rec = new MediaRecorder(s, { mimeType: mimeRef.current })
      chunksRef.current = []
      cancelledRef.current = false
      limitRef.current = false
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      rec.onstop = () => {
        const duration = Date.now() - startedRef.current
        const blob = new Blob(chunksRef.current, { type: mimeRef.current })
        const cancelled = cancelledRef.current
        const limit = limitRef.current
        teardown()
        setStatus('idle')
        setElapsedMs(0)
        setLevels(Array(LEVEL_BARS).fill(0))
        if (cancelled) return
        if (duration < MIN_MS || blob.size === 0) cb.current.onTooShort?.()
        else cb.current.onComplete({ blob, durationMs: Math.min(duration, maxMs), mime: mimeRef.current }, limit ? 'limit' : 'stopped')
      }
      rec.onerror = () => {
        cancelledRef.current = true
        teardown()
        setStatus('error')
        setError('Recording failed. Please try again.')
      }
      recorderRef.current = rec
      startedRef.current = Date.now()
      rec.start(1000)
      setStatus('recording')
      const data = new Uint8Array(analyserRef.current?.fftSize ?? 0)
      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedRef.current
        setElapsedMs(Math.min(elapsed, maxMs))
        const analyser = analyserRef.current
        if (analyser) {
          analyser.getByteTimeDomainData(data)
          let sum = 0
          for (const v of data) sum += ((v - 128) / 128) ** 2
          const level = Math.min(1, Math.sqrt(sum / data.length) * 4)
          setLevels((prev) => [...prev.slice(1), level])
        }
        if (elapsed >= maxMs) {
          limitRef.current = true
          finish()
        }
      }, 120)
    } catch {
      teardown()
      setStatus('error')
      setError('Recording is not supported with this camera or microphone.')
    }
  }, [maxMs, teardown, finish])

  const start = useCallback(async () => {
    if (await prepare()) record()
  }, [prepare, record])

  const cancel = useCallback(() => {
    epochRef.current += 1
    cancelledRef.current = true
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') rec.stop()
    else teardown()
    setStatus('idle')
    setElapsedMs(0)
    setError(null)
  }, [teardown])

  useEffect(
    () => () => {
      epochRef.current += 1
      cancelledRef.current = true
      const rec = recorderRef.current
      if (rec && rec.state !== 'inactive') rec.stop()
      teardown()
    },
    [teardown],
  )

  return { status, error, elapsedMs, levels, stream, prepare, record, start, stop: finish, cancel }
}
