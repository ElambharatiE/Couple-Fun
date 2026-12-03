import { useState } from 'react'
import { ExternalLink, Info, Music2, Pause, Play, SkipBack, SkipForward, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import type { PlaylistItem } from '@/api/listen'
import { YouTubePlayer } from './YouTubePlayer'
import type { PlayerAdapter } from './playerAdapter'
import type { PlaybackSync } from './usePlaybackSync'
import { formatClock } from './syncCore'
import { providerLabelOf, youtubeIdOf } from './listenModel'

interface NowPlayingProps {
  item: PlaylistItem | null
  sync: PlaybackSync
  partnerName: string
  hasPrev: boolean
  hasNext: boolean
  onAdapter: (adapter: PlayerAdapter | null) => void
  onPrev: () => void
  onNext: () => void
}

export function NowPlaying({ item, sync, partnerName, hasPrev, hasNext, onAdapter, onPrev, onNext }: NowPlayingProps) {
  const { state, clock, partnerPresent, connected, needsTap } = sync
  const [scrub, setScrub] = useState<number | null>(null)
  const videoId = item ? youtubeIdOf(item) : null
  const linkOnly = item !== null && videoId === null
  const duration = clock.durationMs ?? 0
  const position = scrub ?? Math.min(clock.positionMs, duration || clock.positionMs)

  const commitScrub = () => {
    if (scrub === null) return
    sync.publish({ positionMs: scrub })
    setScrub(null)
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Volume2 className="size-4 text-primary" aria-hidden /> Now listening
        </h2>
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <Badge variant={partnerPresent ? 'success' : 'muted'}>
            <span className={`size-1.5 rounded-full ${partnerPresent ? 'bg-success' : 'bg-muted-foreground/50'}`} aria-hidden />
            {partnerPresent ? `${partnerName} is here` : `${partnerName} isn't here`}
          </Badge>
          {!connected && <Badge variant="muted">Connecting…</Badge>}
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {!item && (
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-muted/50 px-4 py-10 text-center">
            <Music2 className="size-8 text-muted-foreground" aria-hidden />
            <p className="font-medium">Nothing playing yet</p>
            <p className="max-w-xs text-sm text-muted-foreground">Add a YouTube link to the queue and press play — it plays on both your screens in sync.</p>
          </div>
        )}

        {item && videoId && (
          <YouTubePlayer
            videoId={videoId}
            itemKey={item.id}
            autoplay={state.isPlaying}
            startMs={state.positionMs}
            controls={false}
            watchUrl={item.external_url}
            onAdapter={onAdapter}
            onEvent={sync.notifyPlayerEvent}
            className="max-h-[42dvh] sm:max-h-none"
          />
        )}

        {item && linkOnly && (
          <div className="rounded-2xl border bg-muted/40 p-4">
            <div className="flex items-start gap-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Music2 aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium">{item.title}</p>
                {item.artist && <p className="truncate text-sm text-muted-foreground">{item.artist}</p>}
                <Badge variant="secondary" className="mt-1">
                  {providerLabelOf(item)}
                </Badge>
              </div>
            </div>
            <Button className="mt-4 w-full sm:w-auto" variant="gradient" asChild>
              <a href={item.external_url} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> Open in {providerLabelOf(item)}
              </a>
            </Button>
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                Synced playback is only available for YouTube in this build. {partnerName} sees what you picked, but each of you plays it in your own {providerLabelOf(item)} app.
              </span>
            </p>
          </div>
        )}

        {item && (
          <div>
            <p className="truncate text-lg font-semibold" title={item.title}>
              {item.title}
            </p>
            {item.artist && <p className="truncate text-sm text-muted-foreground">{item.artist}</p>}
          </div>
        )}

        {needsTap && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-accent px-3 py-2 text-sm">
            <span>Your browser blocked autoplay. {partnerName} is already listening.</span>
            <Button size="sm" variant="gradient" onClick={sync.resume}>
              <Play /> Tap to join
            </Button>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <span className="w-12 text-right text-xs tabular-nums text-muted-foreground" aria-hidden>
              {formatClock(position)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(duration, 1)}
              step={1000}
              value={Math.min(position, Math.max(duration, 1))}
              disabled={!videoId || duration === 0}
              aria-label="Seek"
              aria-valuetext={`${formatClock(position)} of ${formatClock(duration)}`}
              onChange={(e) => setScrub(Number(e.target.value))}
              onPointerUp={commitScrub}
              onKeyUp={commitScrub}
              onBlur={commitScrub}
              className="h-2 flex-1 cursor-pointer accent-[hsl(var(--primary))] disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="w-12 text-xs tabular-nums text-muted-foreground" aria-hidden>
              {formatClock(duration)}
            </span>
          </div>
          <div className="flex items-center justify-center gap-3">
            <Button variant="ghost" size="icon" aria-label="Previous" disabled={!hasPrev && !videoId} onClick={onPrev}>
              <SkipBack />
            </Button>
            <Button
              variant="gradient"
              size="icon"
              className="size-12 rounded-full"
              aria-label={state.isPlaying ? 'Pause for both of us' : 'Play for both of us'}
              disabled={!videoId}
              onClick={() => sync.publish({ isPlaying: !state.isPlaying })}
            >
              {state.isPlaying ? <Pause /> : <Play />}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Next" disabled={!hasNext} onClick={onNext}>
              <SkipForward />
            </Button>
          </div>
        </div>
      </div>
    </Card>
  )
}
