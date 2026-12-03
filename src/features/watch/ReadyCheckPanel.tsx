import { Check, Hourglass, Play, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { ReadyCheck } from './useReadyCheck'

interface ReadyCheckPanelProps {
  check: ReadyCheck
  send: (event: string, payload: unknown) => void
  partnerName: string
  partnerPresent: boolean
  connected: boolean
  /** Shown at zero. */
  goLabel: string
}

export function ReadyCheckPanel({ check, send, partnerName, partnerPresent, connected, goLabel }: ReadyCheckPanelProps) {
  const { phase } = check
  return (
    <Card className="space-y-3 p-4" aria-label="Ready check">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Ready check</h3>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {!connected ? 'Connecting…' : partnerPresent ? `${partnerName} is here` : `Waiting for ${partnerName}…`}
        </span>
      </div>

      {phase.phase === 'counting' && (
        <div role="timer" aria-live="assertive" className="flex flex-col items-center gap-1 py-2">
          <span className="text-6xl font-bold tabular-nums text-primary">{phase.secondsLeft}</span>
          <span className="text-sm text-muted-foreground">Get your finger on play…</span>
          <Button size="sm" variant="ghost" onClick={() => check.cancel(send)}>
            <X /> Cancel
          </Button>
        </div>
      )}

      {phase.phase === 'go' && (
        <div role="alert" className="flex flex-col items-center gap-1 rounded-xl bg-primary/10 py-4 text-center">
          <Play className="size-8 text-primary" aria-hidden />
          <span className="text-xl font-semibold">{goLabel}</span>
        </div>
      )}

      {(phase.phase === 'idle' || phase.phase === 'done') && (
        <>
          <ul className="grid grid-cols-2 gap-2 text-sm">
            <li className={cn('flex items-center gap-2 rounded-xl border px-3 py-2', check.meReady && 'border-success/40 bg-success/10')}>
              {check.meReady ? <Check className="size-4 text-success" aria-hidden /> : <Hourglass className="size-4 text-muted-foreground" aria-hidden />}
              You {check.meReady ? 'are ready' : 'aren’t ready'}
            </li>
            <li className={cn('flex items-center gap-2 rounded-xl border px-3 py-2', check.partnerReady && 'border-success/40 bg-success/10')}>
              {check.partnerReady ? <Check className="size-4 text-success" aria-hidden /> : <Hourglass className="size-4 text-muted-foreground" aria-hidden />}
              <span className="truncate">
                {partnerName} {check.partnerReady ? 'is ready' : 'isn’t ready'}
              </span>
            </li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant={check.meReady ? 'secondary' : 'gradient'} disabled={!connected} onClick={() => check.setReady(!check.meReady, send)} aria-pressed={check.meReady}>
              {check.meReady ? 'Not ready' : 'I’m ready'}
            </Button>
            <Button variant="outline" disabled={!check.canStart} onClick={() => check.start(send)}>
              Start 5-second countdown
            </Button>
          </div>
        </>
      )}
    </Card>
  )
}
