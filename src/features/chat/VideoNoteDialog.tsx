import { useEffect, useRef } from 'react'
import { Circle, Loader2, Send, Square, VideoOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { Progress } from '@/components/ui/controls'
import { formatDuration } from './messageLogic'
import { VIDEO_NOTE_MAX_MS } from './recorderLogic'
import { useRecorder } from './useRecorder'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSend: (blob: Blob, durationMs: number) => void
}

function Inner({ onSend, onClose }: { onSend: Props['onSend']; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const rec = useRecorder({
    kind: 'video',
    maxMs: VIDEO_NOTE_MAX_MS,
    onComplete: (r, reason) => {
      if (reason === 'limit') toast.info('Reached the 60 second limit, sending your video message.')
      onSend(r.blob, r.durationMs)
      onClose()
    },
    onTooShort: () => toast.info('That was too short. Record at least a second.'),
  })
  const { prepare } = rec

  useEffect(() => {
    void prepare()
  }, [prepare])

  useEffect(() => {
    const v = videoRef.current
    if (v) v.srcObject = rec.stream
  }, [rec.stream])

  const failed = rec.status === 'denied' || rec.status === 'unsupported' || rec.status === 'error'
  const recording = rec.status === 'recording'

  return (
    <div className="space-y-4">
      <div className="relative mx-auto aspect-square w-full max-w-[18rem] overflow-hidden rounded-full bg-black ring-4 ring-primary/30">
        <video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview" className="h-full w-full -scale-x-100 object-cover" />
        {rec.status === 'requesting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-white" role="status">
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> Waiting for camera…
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-6 text-center text-sm text-white" role="alert">
            <VideoOff className="h-6 w-6" aria-hidden />
            {rec.error}
          </div>
        )}
        {recording && (
          <span className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white" role="timer" aria-label="Recording time">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" aria-hidden /> {formatDuration(rec.elapsedMs)}
          </span>
        )}
      </div>

      <Progress value={(rec.elapsedMs / VIDEO_NOTE_MAX_MS) * 100} aria-label="Recording length used" />
      <p className="text-center text-xs text-muted-foreground">Up to {formatDuration(VIDEO_NOTE_MAX_MS)}</p>

      <div className="flex justify-center gap-3">
        <Button variant="ghost" onClick={() => { rec.cancel(); onClose() }}>
          Cancel
        </Button>
        {recording ? (
          <Button variant="gradient" onClick={rec.stop}>
            <Send /> Stop &amp; send
          </Button>
        ) : (
          <Button variant="gradient" onClick={rec.record} disabled={rec.status !== 'ready'}>
            {rec.status === 'ready' ? <Circle fill="currentColor" /> : <Square />} Record
          </Button>
        )}
      </div>
    </div>
  )
}

/** Short round camera clip (max 60 s) sent as a `video_note` message. */
export function VideoNoteDialog({ open, onOpenChange, onSend }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Video message</DialogTitle>
          <DialogDescription>Record a short clip for your partner.</DialogDescription>
        </DialogHeader>
        {open && <Inner onSend={onSend} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}
