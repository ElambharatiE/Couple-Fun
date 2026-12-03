import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, CheckCircle2, CloudOff, Loader2, Save, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, Field, LoadingScreen } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { celebrate } from '@/lib/celebrate'
import { errorMessage } from '@/lib/utils'
import { deleteMedia, uploadCoupleMedia } from '@/api/media'
import { saveDrawing } from '@/api/drawing'
import { DrawingCanvas } from './DrawingCanvas'
import { DrawingToolbar, PEN_COLORS } from './DrawingToolbar'
import { backgroundOf } from './doc'
import type { Tool } from './geometry'
import { exportPng } from './render'
import { useDrawingSession, type SaveState } from './useDrawingSession'

const SAVE_LABEL: Record<SaveState, string> = {
  saved: 'All changes saved',
  dirty: 'Unsaved changes…',
  saving: 'Saving…',
  error: 'Could not save – retrying',
  full: 'Canvas is full – save to gallery and start a new one',
}

export function CanvasView({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const { coupleId, userId, partner } = useActiveCouple()
  const qc = useQueryClient()
  const session = useDrawingSession(sessionId)
  const partnerName = partner?.display_name ?? 'Your partner'
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState<string>(PEN_COLORS[0])
  const [size, setSize] = useState(6)
  const [confirmClear, setConfirmClear] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)

  const { undo, redo } = session
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  async function save() {
    const name = title.trim() || session.title || 'Our drawing'
    setSaving(true)
    try {
      await session.flush()
      const { blob, width, height } = await exportPng(session.doc)
      const media = await uploadCoupleMedia(blob, { coupleId, userId, width, height })
      try {
        await saveDrawing(sessionId, name, media.id)
      } catch (e) {
        await deleteMedia(media).catch(() => undefined)
        throw e
      }
      celebrate('small')
      toast.success('Saved to your gallery and memories 💕')
      setSaveOpen(false)
      void qc.invalidateQueries({ queryKey: ['drawings', coupleId] })
      void qc.invalidateQueries({ queryKey: ['drawing-sessions', coupleId] })
      void qc.invalidateQueries({ queryKey: ['memories', coupleId] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  if (session.loadState === 'loading') return <LoadingScreen label="Opening canvas…" />
  if (session.loadState === 'missing') {
    return (
      <EmptyState
        title="This canvas is gone"
        description="It may have been deleted by your partner."
        action={<Button onClick={onBack}>Back to canvases</Button>}
      />
    )
  }
  if (session.loadState === 'error') return <ErrorState error={session.loadError} onRetry={session.reload} title="Couldn't open the canvas" />

  const SaveIcon = session.saveState === 'saving' ? Loader2 : session.saveState === 'error' || session.saveState === 'full' ? CloudOff : CheckCircle2

  return (
    <div className="animate-fade-in space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon" aria-label="Back to canvases" onClick={onBack}>
            <ArrowLeft />
          </Button>
          <h2 className="truncate text-lg font-semibold">{session.title || 'Our drawing'}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs text-accent-foreground"
            role="status"
            aria-live="polite"
          >
            <Users className="h-3.5 w-3.5" aria-hidden />
            {session.partnerDrawing ? `${partnerName} is drawing…` : session.partnerPresent ? `${partnerName} is here` : `${partnerName} isn't here right now`}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-xs ${session.saveState === 'error' || session.saveState === 'full' ? 'text-destructive' : 'text-muted-foreground'}`}
            role="status"
          >
            <SaveIcon className={`h-3.5 w-3.5 ${session.saveState === 'saving' ? 'animate-spin' : ''}`} aria-hidden />
            {SAVE_LABEL[session.saveState]}
          </span>
          <Button
            variant="gradient"
            size="sm"
            onClick={() => {
              setTitle(session.title)
              setSaveOpen(true)
            }}
          >
            <Save /> Save to gallery
          </Button>
        </div>
      </div>

      <DrawingCanvas session={session} userId={userId} tool={tool} color={color} size={size} partnerLabel={partnerName.split(' ')[0]} />

      <DrawingToolbar
        tool={tool}
        onTool={setTool}
        color={color}
        onColor={(c) => {
          setColor(c)
          if (tool === 'eraser') setTool('pen')
        }}
        size={size}
        onSize={setSize}
        background={backgroundOf(session.doc)}
        onBackground={session.setBackground}
        canUndo={session.undoable}
        canRedo={session.redoable}
        onUndo={session.undo}
        onRedo={session.redo}
        onClear={() => setConfirmClear(true)}
      />
      <p className="text-xs text-muted-foreground">
        Undo only removes your own strokes. Clearing wipes the canvas for both of you. Drawing needs a mouse, finger or pen.
      </p>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear the whole canvas?"
        description={`This removes everything on the canvas for both you and ${partnerName}. Saved gallery pictures are not affected.`}
        confirmLabel="Clear canvas"
        destructive
        onConfirm={session.clear}
      />

      <Dialog open={saveOpen} onOpenChange={(o) => !saving && setSaveOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save to gallery</DialogTitle>
            <DialogDescription>Saves a PNG of this canvas and adds it to your Memories. You can keep drawing afterwards.</DialogDescription>
          </DialogHeader>
          <Field label="Title" htmlFor="save-title">
            <Input id="save-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Our drawing" />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSaveOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="gradient" loading={saving} onClick={() => void save()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
