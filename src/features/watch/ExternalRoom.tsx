import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, Info, MonitorPlay } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { usePlaybackSync } from '@/features/listen/usePlaybackSync'
import type { PlayerAdapter } from '@/features/listen/playerAdapter'
import { parseWatchSource } from './sourceParser'
import { ReactionBar, ReactionLayer } from './ReactionLayer'
import { ReadyCheckPanel } from './ReadyCheckPanel'
import { useReactions } from './useReactions'
import { useReadyCheck } from './useReadyCheck'

export interface ExternalInfo {
  title: string
  url: string
  service: string
}

const INFO_EVENT = 'ext-info'
const noopSubscribe = () => () => undefined
const noopPersist = () => Promise.resolve()

/** Accepts the partner's shared link only if it is a plain https link of the "external" kind. */
function parseInfo(payload: unknown): ExternalInfo | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { title, url } = payload as { title?: unknown; url?: unknown }
  if (typeof title !== 'string' || typeof url !== 'string' || !title.trim()) return null
  const parsed = parseWatchSource(url)
  if (!parsed.ok || parsed.value.kind !== 'external') return null
  return { title: title.trim().slice(0, 160), url: parsed.value.url, service: parsed.value.service }
}

/**
 * Netflix, Prime Video, Disney+ … cannot be embedded or controlled, so nothing is stored or synced. Both partners
 * open the title themselves and use a broadcast-only ready check + countdown to press play together.
 */
export function ExternalRoom({ info, onBack }: { info: ExternalInfo | null; onBack: () => void }) {
  const { coupleId, userId, partnerId, partner } = useActiveCouple()
  const partnerName = partner?.display_name ?? 'Your partner'
  const adapterRef = useRef<PlayerAdapter | null>(null)
  const [shared, setShared] = useState<ExternalInfo | null>(info)
  const reactions = useReactions()
  const check = useReadyCheck(() => undefined)
  const { handleEvent: handleReaction } = reactions
  const { handleEvent: handleReady } = check

  const onEvent = useCallback(
    (event: string, payload: unknown) => {
      if (event === INFO_EVENT) {
        const received = parseInfo(payload)
        if (received) setShared((current) => current ?? received)
        return
      }
      handleReaction(event, payload)
      handleReady(event, payload)
    },
    [handleReaction, handleReady],
  )

  const sync = usePlaybackSync({
    coupleId,
    userId,
    partnerId,
    channelSuffix: 'watch-ext',
    ready: true,
    initial: null,
    adapterRef,
    persist: noopPersist,
    subscribeRemote: noopSubscribe,
    onEvent,
  })

  const { partnerPresent, sendEvent, connected } = sync
  useEffect(() => {
    if (!partnerPresent || !connected || !shared) return
    const timer = window.setTimeout(() => sendEvent(INFO_EVENT, shared), 400)
    return () => window.clearTimeout(timer)
  }, [partnerPresent, connected, shared, sendEvent])

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} aria-label="Back to sessions">
          <ArrowLeft /> Sessions
        </Button>
        <h2 className="flex-1 truncate text-lg font-semibold">Press play together</h2>
        <Badge variant={partnerPresent ? 'success' : 'muted'} aria-live="polite">
          {partnerPresent ? `${partnerName} is here` : `${partnerName} isn't here`}
        </Badge>
      </div>

      <div className="relative">
        <Card className="space-y-4 p-5">
          {shared ? (
            <div className="flex items-start gap-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <MonitorPlay aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{shared.title}</p>
                <Badge variant="secondary" className="mt-1">
                  {shared.service}
                </Badge>
              </div>
              <Button variant="gradient" size="sm" asChild>
                <a href={shared.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> Open in {shared.service}
                </a>
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              Waiting for {partnerName} to share what you’re watching. Ask them to open this ready check, then the title appears here.
            </p>
          )}
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Streaming services don’t let other apps embed or control their players, so True Lover can’t keep them in sync. Open the title yourselves, find
              the same moment and pause. Then tap “I’m ready” and let the countdown tell you when to press play.
            </span>
          </p>
        </Card>
        <ReactionLayer items={reactions.items} />
      </div>

      <ReadyCheckPanel check={check} send={sendEvent} partnerName={partnerName} partnerPresent={partnerPresent} connected={connected} goLabel="Press play now!" />
      <Card className="p-3">
        <ReactionBar onSend={(emoji) => reactions.send(emoji, sendEvent)} disabled={!connected} />
      </Card>
    </div>
  )
}
