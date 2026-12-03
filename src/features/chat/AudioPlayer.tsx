import { useEffect, useRef, useState } from 'react'
import { Loader2, Pause, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDuration } from './messageLogic'

interface Props {
  src: string | undefined
  loading?: boolean
  durationMs?: number | null
  /** Styling for bubbles on the gradient (own) background. */
  inverted?: boolean
  label?: string
}

const SPEEDS = [1, 1.5, 2] as const

/** Accessible custom audio player: play/pause, seek slider, elapsed/total time and playback speed. */
export function AudioPlayer({ src, loading, durationMs, inverted, label = 'Voice message' }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [mediaDuration, setMediaDuration] = useState(0)
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1)
  const [failed, setFailed] = useState(false)

  const totalMs = durationMs && durationMs > 0 ? durationMs : mediaDuration * 1000

  useEffect(() => {
    const a = audioRef.current
    if (a) a.playbackRate = speed
  }, [speed])

  async function toggle() {
    const a = audioRef.current
    if (!a) return
    if (a.paused) {
      try {
        await a.play()
      } catch {
        setFailed(true)
      }
    } else a.pause()
  }

  function seek(value: number) {
    const a = audioRef.current
    if (!a) return
    a.currentTime = value / 1000
    setCurrent(value / 1000)
  }

  const pct = totalMs > 0 ? Math.min(100, (current * 1000 * 100) / totalMs) : 0
  const tone = inverted ? 'text-white' : 'text-foreground'

  return (
    <div className={cn('flex w-60 max-w-full items-center gap-2.5', tone)} role="group" aria-label={label}>
      <button
        type="button"
        onClick={toggle}
        disabled={!src || failed}
        aria-label={playing ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:opacity-50',
          inverted ? 'bg-white/25 hover:bg-white/35' : 'bg-primary text-primary-foreground hover:brightness-110',
        )}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={Math.max(totalMs, 1)}
          step={100}
          value={Math.min(current * 1000, Math.max(totalMs, 1))}
          onChange={(e) => seek(Number(e.target.value))}
          disabled={!src || failed}
          aria-label={`${label} position`}
          aria-valuetext={`${formatDuration(current * 1000)} of ${formatDuration(totalMs)}`}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-current"
          style={{ background: `linear-gradient(to right, currentColor ${pct}%, color-mix(in srgb, currentColor 25%, transparent) ${pct}%)` }}
        />
        <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums opacity-80">
          <span>{failed ? 'Unavailable' : `${formatDuration(current * 1000)} / ${formatDuration(totalMs)}`}</span>
          <button
            type="button"
            onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])}
            className="rounded px-1 font-medium hover:bg-black/10"
            aria-label={`Playback speed ${speed}x, change`}
          >
            {speed}x
          </button>
        </div>
      </div>
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false)
            setCurrent(0)
          }}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration
            if (Number.isFinite(d)) setMediaDuration(d)
          }}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  )
}
