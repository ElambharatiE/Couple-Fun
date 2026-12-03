import { useEffect } from 'react'
import { Loader2, Mic, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatDuration } from './messageLogic'
import { VOICE_MAX_MS } from './recorderLogic'
import { useRecorder } from './useRecorder'

interface Props {
  onSend: (blob: Blob, durationMs: number) => void
  onClose: () => void
}

/** Replaces the composer row while recording a voice note: cancel, live level bars, timer, send. */
export function VoiceRecorderBar({ onSend, onClose }: Props) {
  const rec = useRecorder({
    kind: 'audio',
    maxMs: VOICE_MAX_MS,
    onComplete: (r, reason) => {
      if (reason === 'limit') toast.info('Reached the 5 minute limit, sending your voice message.')
      onSend(r.blob, r.durationMs)
      onClose()
    },
    onTooShort: () => {
      toast.info('Hold the microphone a little longer to record.')
      onClose()
    },
  })
  const { start } = rec

  useEffect(() => {
    void start()
  }, [start])

  if (rec.status === 'denied' || rec.status === 'unsupported' || rec.status === 'error') {
    return (
      <div className="flex items-center gap-3 px-3 py-3" role="alert">
        <Mic className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">{rec.error}</p>
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    )
  }

  const recording = rec.status === 'recording'
  return (
    <div className="flex items-center gap-2 px-3 py-3" role="group" aria-label="Recording voice message">
      <Button variant="ghost" size="icon" aria-label="Cancel recording" onClick={() => { rec.cancel(); onClose() }}>
        <Trash2 className="text-destructive" />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-3 rounded-full border bg-card px-4 py-2">
        {recording ? (
          <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
        ) : (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
        )}
        <span className="w-12 shrink-0 text-sm font-medium tabular-nums" role="timer" aria-label="Recording time">
          {formatDuration(rec.elapsedMs)}
        </span>
        <div className="flex h-6 min-w-0 flex-1 items-center gap-[2px]" aria-hidden>
          {rec.levels.map((l, i) => (
            <span key={i} className={cn('w-1 shrink-0 rounded-full bg-primary/70 transition-[height]')} style={{ height: `${Math.max(12, l * 100)}%` }} />
          ))}
        </div>
        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">max {formatDuration(VOICE_MAX_MS)}</span>
      </div>
      <Button variant="gradient" size="icon" aria-label="Send voice message" disabled={!recording} onClick={rec.stop}>
        <Send />
      </Button>
      <span className="sr-only" role="status">
        {recording ? 'Recording' : 'Waiting for microphone permission'}
      </span>
    </div>
  )
}
