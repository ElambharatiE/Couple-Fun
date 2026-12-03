import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, FastForward, Flag, Info, Pause, Play, Rewind } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge, Card, Skeleton } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { endWatchSession, fetchWatchSession, persistWatchState, subscribeWatchSession, watchRowToState, type WatchSession } from '@/api/watch'
import { YouTubePlayer } from '@/features/listen/YouTubePlayer'
import { usePlaybackSync } from '@/features/listen/usePlaybackSync'
import { formatClock, type SyncState } from '@/features/listen/syncCore'
import type { PlayerAdapter } from '@/features/listen/playerAdapter'
import { parseWatchSource } from './sourceParser'
import { SyncedVideo } from './SyncedVideo'
import { ReactionBar, ReactionLayer } from './ReactionLayer'
import { ReadyCheckPanel } from './ReadyCheckPanel'
import { useReactions } from './useReactions'
import { useReadyCheck } from './useReadyCheck'

const SEEK_STEP_MS = 10_000

interface WatchRoomProps {
  sessionId: string
  onBack: () => void
}

export function WatchRoom({ sessionId, onBack }: WatchRoomProps) {
  const query = useQuery({ queryKey: ['watch-session', sessionId], queryFn: () => fetchWatchSession(sessionId), staleTime: Infinity, refetchOnWindowFocus: false })
  if (query.isPending) return <Skeleton className="aspect-video w-full" />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Couldn't open this session" />
  if (!query.data) {
    return (
      <EmptyState
        title="This session is gone"
        description="It may have been deleted by your partner."
        action={
          <Button variant="outline" onClick={onBack}>
            Back to sessions
          </Button>
        }
      />
    )
  }
  return <WatchStage session={query.data} onBack={onBack} />
}

function WatchStage({ session, onBack }: { session: WatchSession; onBack: () => void }) {
  const { coupleId, userId, partnerId, partner } = useActiveCouple()
  const qc = useQueryClient()
  const partnerName = partner?.display_name ?? 'Your partner'
  const adapterRef = useRef<PlayerAdapter | null>(null)
  const publishRef = useRef<((patch: { isPlaying?: boolean; positionMs?: number }) => void) | null>(null)
  const [initial] = useState(() => watchRowToState(session))
  const [scrub, setScrub] = useState<number | null>(null)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const source = useMemo(() => parseWatchSource(session.source_url), [session.source_url])
  const ended = session.status === 'ended'

  const reactions = useReactions()
  const check = useReadyCheck(
    useCallback((startedByMe: boolean) => {
      if (startedByMe) publishRef.current?.({ isPlaying: true })
    }, []),
  )
  const { handleEvent: handleReaction } = reactions
  const { handleEvent: handleReady } = check
  const onEvent = useCallback(
    (event: string, payload: unknown) => {
      handleReaction(event, payload)
      handleReady(event, payload)
    },
    [handleReaction, handleReady],
  )

  const subscribeRemote = useCallback(
    (onState: (s: SyncState) => void) =>
      subscribeWatchSession(session.id, (row) => {
        qc.setQueryData(['watch-session', session.id], row)
        void qc.invalidateQueries({ queryKey: ['watch-sessions', coupleId] })
        onState(watchRowToState(row))
      }),
    [session.id, coupleId, qc],
  )
  const persist = useCallback((s: SyncState) => persistWatchState(session.id, userId, s), [session.id, userId])

  const sync = usePlaybackSync({
    coupleId,
    userId,
    partnerId,
    channelSuffix: `watch-${session.id}`,
    ready: true,
    initial,
    adapterRef,
    persist,
    subscribeRemote,
    onEvent,
    onPersistError: () => toast.error("Couldn't save the playback position – you're still in sync live.", { id: 'watch-persist' }),
  })
  useEffect(() => {
    publishRef.current = sync.publish
  }, [sync.publish])

  const onAdapter = useCallback((adapter: PlayerAdapter | null) => {
    adapterRef.current = adapter
  }, [])

  const { state, clock } = sync
  const duration = clock.durationMs ?? 0
  const position = scrub ?? clock.positionMs
  const commitScrub = () => {
    if (scrub === null) return
    sync.publish({ positionMs: scrub })
    setScrub(null)
  }
  const jump = (deltaMs: number) => sync.publish({ positionMs: Math.max(0, Math.min(duration || Infinity, sync.projectedPositionMs() + deltaMs)) })

  const hostName = session.created_by === userId ? 'You' : partnerName

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} aria-label="Back to sessions">
          <ArrowLeft /> Sessions
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold" title={session.title}>
          {session.title}
        </h2>
        <Badge variant={sync.partnerPresent ? 'success' : 'muted'} aria-live="polite">
          <span className={`size-1.5 rounded-full ${sync.partnerPresent ? 'bg-success' : 'bg-muted-foreground/50'}`} aria-hidden />
          {sync.partnerPresent ? `${partnerName} is watching` : `${partnerName} isn't here`}
        </Badge>
        {!ended && (
          <Button variant="outline" size="sm" onClick={() => setConfirmEnd(true)}>
            <Flag /> End session
          </Button>
        )}
      </div>

      {ended ? (
        <EmptyState
          title="This session has ended"
          description={`Hosted by ${hostName}. Start a new session from the list whenever you want to watch again.`}
          action={
            <Button variant="outline" onClick={onBack}>
              Back to sessions
            </Button>
          }
        />
      ) : (
        <>
          <div className="relative">
            {source.ok && source.value.kind === 'youtube' && (
              <YouTubePlayer
                videoId={source.value.videoId}
                itemKey={session.id}
                autoplay={state.isPlaying}
                startMs={state.positionMs}
                controls
                watchUrl={source.value.url}
                onAdapter={onAdapter}
                onEvent={sync.notifyPlayerEvent}
              />
            )}
            {source.ok && source.value.kind === 'direct' && (
              <SyncedVideo
                src={source.value.url}
                itemKey={session.id}
                format={source.value.format}
                startMs={state.positionMs}
                onAdapter={onAdapter}
                onEvent={sync.notifyPlayerEvent}
              />
            )}
            {(!source.ok || source.value.kind === 'external') && (
              <div role="alert" className="flex aspect-video flex-col items-center justify-center gap-3 rounded-2xl bg-muted p-4 text-center text-sm">
                <Info className="size-7" aria-hidden />
                <p className="max-w-sm">This link can’t be played in the app. You can still open it yourselves and use the ready check below.</p>
                <Button size="sm" variant="outline" asChild>
                  <a href={session.source_url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> Open the link
                  </a>
                </Button>
              </div>
            )}
            <ReactionLayer items={reactions.items} />
          </div>

          {sync.needsTap && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-accent px-3 py-2 text-sm">
              <span>Your browser blocked autoplay. {partnerName} is already watching.</span>
              <Button size="sm" variant="gradient" onClick={sync.resume}>
                <Play /> Tap to join
              </Button>
            </div>
          )}

          <Card className="space-y-3 p-4">
            <div className="flex items-center gap-3">
              <span className="w-14 text-right text-xs tabular-nums text-muted-foreground" aria-hidden>
                {formatClock(position)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(duration, 1)}
                step={1000}
                value={Math.min(position, Math.max(duration, 1))}
                disabled={duration === 0}
                aria-label="Seek for both of us"
                aria-valuetext={`${formatClock(position)} of ${formatClock(duration)}`}
                onChange={(e) => setScrub(Number(e.target.value))}
                onPointerUp={commitScrub}
                onKeyUp={commitScrub}
                onBlur={commitScrub}
                className="h-2 flex-1 cursor-pointer accent-[hsl(var(--primary))] disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="w-14 text-xs tabular-nums text-muted-foreground" aria-hidden>
                {formatClock(duration)}
              </span>
            </div>
            <div className="flex items-center justify-center gap-3">
              <Button variant="ghost" size="icon" aria-label="Back 10 seconds" onClick={() => jump(-SEEK_STEP_MS)}>
                <Rewind />
              </Button>
              <Button
                variant="gradient"
                size="icon"
                className="size-12 rounded-full"
                aria-label={state.isPlaying ? 'Pause for both of us' : 'Play for both of us'}
                onClick={() => sync.publish({ isPlaying: !state.isPlaying })}
              >
                {state.isPlaying ? <Pause /> : <Play />}
              </Button>
              <Button variant="ghost" size="icon" aria-label="Forward 10 seconds" onClick={() => jump(SEEK_STEP_MS)}>
                <FastForward />
              </Button>
            </div>
            <ReactionBar onSend={(emoji) => reactions.send(emoji, sync.sendEvent)} disabled={!sync.connected} />
            <p className="text-center text-xs text-muted-foreground">
              Hosted by {hostName}. Either of you can play, pause or seek – the latest action wins for both.
            </p>
          </Card>

          <ReadyCheckPanel check={check} send={sync.sendEvent} partnerName={partnerName} partnerPresent={sync.partnerPresent} connected={sync.connected} goLabel="Starting playback…" />
        </>
      )}

      <ConfirmDialog
        open={confirmEnd}
        onOpenChange={setConfirmEnd}
        title="End this session?"
        description="Playback stops for both of you. The session stays in your history."
        confirmLabel="End session"
        destructive
        onConfirm={async () => {
          try {
            await endWatchSession(session.id, userId)
            await qc.invalidateQueries({ queryKey: ['watch-session', session.id] })
            await qc.invalidateQueries({ queryKey: ['watch-sessions', coupleId] })
          } catch (e) {
            toast.error(errorMessage(e))
          }
        }}
      />
    </div>
  )
}
