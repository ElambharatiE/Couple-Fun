import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { PlayerAdapter, PlayerEvent, PlayerStatus } from '@/features/listen/playerAdapter'
import type { DirectFormat } from './sourceParser'

interface SyncedVideoProps {
  src: string
  itemKey: string
  format: DirectFormat
  startMs: number
  onAdapter: (adapter: PlayerAdapter | null) => void
  onEvent: (event: PlayerEvent) => void
  className?: string
}

const HLS_MIME = 'application/vnd.apple.mpegurl'

/** HTML5 video player exposing the `PlayerAdapter` used by `usePlaybackSync`. Native controls stay enabled. */
export function SyncedVideo({ src, itemKey, format, startMs, onAdapter, onEvent, className }: SyncedVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const latest = useRef({ onAdapter, onEvent, itemKey, startMs })
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const hlsUnsupported = format === 'hls' && typeof document !== 'undefined' && document.createElement('video').canPlayType(HLS_MIME) === ''

  useEffect(() => {
    latest.current = { onAdapter, onEvent, itemKey, startMs }
  })

  useEffect(() => {
    const video = videoRef.current
    if (!video || hlsUnsupported) return
    let metadataLoaded = video.readyState >= 1
    let ended = false

    const status = (): PlayerStatus => {
      if (!metadataLoaded) return 'loading'
      if (video.ended || ended) return 'ended'
      if (video.paused) return 'paused'
      return video.readyState < 3 || video.seeking ? 'buffering' : 'playing'
    }
    const adapter: PlayerAdapter = {
      key: () => (metadataLoaded ? latest.current.itemKey : null),
      status,
      positionMs: () => Math.round(video.currentTime * 1000),
      durationMs: () => (Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 1000) : null),
      play: () => {
        void video.play().catch(() => undefined)
      },
      pause: () => video.pause(),
      seekMs: (ms) => {
        video.currentTime = ms / 1000
      },
    }

    const on = <K extends keyof HTMLMediaElementEventMap>(name: K, handler: () => void) => {
      video.addEventListener(name, handler)
      return () => video.removeEventListener(name, handler)
    }
    const offs = [
      on('loadedmetadata', () => {
        metadataLoaded = true
        setLoading(false)
        if (latest.current.startMs > 0) video.currentTime = latest.current.startMs / 1000
        latest.current.onAdapter(adapter)
      }),
      on('playing', () => {
        ended = false
        latest.current.onEvent('playing')
      }),
      on('pause', () => {
        if (!video.ended) latest.current.onEvent('paused')
      }),
      on('waiting', () => latest.current.onEvent('buffering')),
      on('ended', () => {
        ended = true
        latest.current.onEvent('ended')
      }),
      on('error', () => {
        setLoading(false)
        setError('This video could not be loaded. The address may be wrong, not allow streaming from other sites, or use a format this browser cannot play.')
      }),
    ]
    if (metadataLoaded) latest.current.onAdapter(adapter)
    return () => {
      offs.forEach((off) => off())
      latest.current.onAdapter(null)
    }
  }, [src, hlsUnsupported])

  return (
    <div className={cn('relative aspect-video w-full overflow-hidden rounded-2xl bg-black', className)}>
      {!hlsUnsupported && (
        <video
          key={src}
          ref={videoRef}
          src={src}
          controls
          playsInline
          preload="metadata"
          className="absolute inset-0 size-full"
          aria-label="Shared video"
          onLoadStart={() => {
            setError(null)
            setLoading(true)
          }}
        />
      )}
      {loading && !error && !hlsUnsupported && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-white/80" role="status" aria-label="Loading video">
          <Loader2 className="size-7 animate-spin" />
        </div>
      )}
      {(error || hlsUnsupported) && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center text-sm text-white">
          <AlertTriangle className="size-7" aria-hidden />
          <p className="max-w-sm">{hlsUnsupported ? 'This browser cannot play HLS (.m3u8) streams natively. Try Safari, or use an .mp4 / .webm link.' : error}</p>
          <Button size="sm" variant="secondary" asChild>
            <a href={src} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> Open the link
            </a>
          </Button>
        </div>
      )}
    </div>
  )
}
