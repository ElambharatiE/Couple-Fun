import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Loader2, RefreshCw, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { loadYouTubeApi, youtubeErrorMessage, YT_STATE, type YTPlayer } from './youtube'
import type { PlayerAdapter, PlayerEvent, PlayerStatus } from './playerAdapter'

interface YouTubePlayerProps {
  videoId: string
  /** Sync scope this video belongs to (playlist item id / watch session id). */
  itemKey: string
  /** Start playing as soon as the video is loaded (otherwise it is only cued). */
  autoplay: boolean
  startMs: number
  controls: boolean
  watchUrl: string
  onAdapter: (adapter: PlayerAdapter | null) => void
  onEvent: (event: PlayerEvent) => void
  className?: string
}

const SETTLE_TIMEOUT_MS = 2500

export function YouTubePlayer(props: YouTubePlayerProps) {
  const { videoId, itemKey, className } = props
  const hostRef = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  const controllerRef = useRef<{ load: (id: string, key: string) => void } | null>(null)
  const [failure, setFailure] = useState<{ message: string; offline: boolean; retryable: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    latest.current = props
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let player: YTPlayer | null = null
    let ready = false
    let loadedKey: string | null = null
    let lastState: number = YT_STATE.UNSTARTED
    let settled = false
    let loadedAt = 0

    const status = (): PlayerStatus => {
      if (!player || !ready || loadedKey === null) return 'loading'
      if (!settled && Date.now() - loadedAt < SETTLE_TIMEOUT_MS) return 'loading'
      switch (lastState) {
        case YT_STATE.PLAYING:
          return 'playing'
        case YT_STATE.PAUSED:
          return 'paused'
        case YT_STATE.BUFFERING:
          return 'buffering'
        case YT_STATE.ENDED:
          return 'ended'
        default:
          return 'idle'
      }
    }

    const adapter: PlayerAdapter = {
      key: () => loadedKey,
      status,
      positionMs: () => (player && ready ? Math.round(player.getCurrentTime() * 1000) : 0),
      durationMs: () => {
        const d = player && ready ? player.getDuration() : 0
        return d > 0 ? Math.round(d * 1000) : null
      },
      play: () => player?.playVideo(),
      pause: () => player?.pauseVideo(),
      seekMs: (ms) => player?.seekTo(ms / 1000, true),
    }

    const load = (id: string, key: string) => {
      if (!player || !ready) return
      const { autoplay, startMs } = latest.current
      const args = { videoId: id, startSeconds: Math.max(0, Math.floor(startMs / 1000)) }
      loadedKey = key
      settled = false
      lastState = YT_STATE.UNSTARTED
      loadedAt = Date.now()
      setFailure(null)
      if (autoplay) player.loadVideoById(args)
      else player.cueVideoById(args)
    }
    controllerRef.current = { load }

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return
        const target = document.createElement('div')
        host.replaceChildren(target)
        player = new YT.Player(target, {
          videoId: latest.current.videoId,
          playerVars: {
            autoplay: 0,
            controls: latest.current.controls ? 1 : 0,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return
              ready = true
              setLoading(false)
              const { videoId: id, itemKey: key } = latest.current
              load(id, key)
              latest.current.onAdapter(adapter)
            },
            onStateChange: (e) => {
              lastState = e.data
              if (e.data === YT_STATE.PLAYING || e.data === YT_STATE.PAUSED || e.data === YT_STATE.BUFFERING || e.data === YT_STATE.CUED) settled = true
              const map: Partial<Record<number, PlayerEvent>> = {
                [YT_STATE.PLAYING]: 'playing',
                [YT_STATE.PAUSED]: 'paused',
                [YT_STATE.BUFFERING]: 'buffering',
                [YT_STATE.ENDED]: 'ended',
                [YT_STATE.CUED]: 'idle',
                [YT_STATE.UNSTARTED]: 'idle',
              }
              const mapped = map[e.data]
              if (mapped) latest.current.onEvent(mapped)
            },
            onError: (e) => setFailure({ message: youtubeErrorMessage(e.data), offline: false, retryable: false }),
          },
        })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLoading(false)
        setFailure({ message: err instanceof Error ? err.message : 'The YouTube player could not be loaded.', offline: !navigator.onLine, retryable: true })
      })

    return () => {
      cancelled = true
      controllerRef.current = null
      latest.current.onAdapter(null)
      try {
        player?.destroy()
      } catch {
        /* the iframe may already be gone */
      }
      host.replaceChildren()
    }
    // The player is created once per mount (and per manual retry); media changes go through `load` below.
  }, [attempt])

  useEffect(() => {
    controllerRef.current?.load(videoId, itemKey)
  }, [videoId, itemKey])

  return (
    <div className={cn('relative aspect-video w-full overflow-hidden rounded-2xl bg-black', className)}>
      <div ref={hostRef} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full" />
      {loading && !failure && (
        <div className="absolute inset-0 flex items-center justify-center text-white/80" role="status" aria-label="Loading the YouTube player">
          <Loader2 className="size-7 animate-spin" />
        </div>
      )}
      {failure && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center text-sm text-white">
          {failure.offline ? <WifiOff className="size-7" /> : <AlertTriangle className="size-7" />}
          <p className="max-w-xs">{failure.message}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {failure.retryable && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setFailure(null)
                  setLoading(true)
                  setAttempt((n) => n + 1)
                }}
              >
                <RefreshCw /> Try again
              </Button>
            )}
            <Button size="sm" variant="secondary" asChild>
              <a href={props.watchUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> Open on YouTube
              </a>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
