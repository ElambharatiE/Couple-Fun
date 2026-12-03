import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { Brush, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, Field, ListSkeleton } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { createDrawingSession, deleteDrawingSession, listDrawingSessions, type DrawingSessionSummary } from '@/api/drawing'

export function SessionList({ onOpen }: { onOpen: (id: string) => void }) {
  const { coupleId, userId } = useActiveCouple()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [toDelete, setToDelete] = useState<DrawingSessionSummary | null>(null)
  const query = useQuery({ queryKey: ['drawing-sessions', coupleId], queryFn: () => listDrawingSessions(coupleId) })

  const create = useMutation({
    mutationFn: () => createDrawingSession(coupleId, userId, title),
    onSuccess: (s) => {
      setCreating(false)
      setTitle('')
      void qc.invalidateQueries({ queryKey: ['drawing-sessions', coupleId] })
      onOpen(s.id)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <section className="space-y-4" aria-label="Canvases">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Your canvases</h2>
        <Button variant="gradient" onClick={() => setCreating(true)}>
          <Plus /> New canvas
        </Button>
      </div>

      {query.isLoading && <ListSkeleton />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Couldn't load canvases" />}
      {query.data && query.data.length === 0 && (
        <EmptyState
          icon={Brush}
          title="Start your first canvas"
          description="Draw at the same time, see each other's strokes live, and keep the result as a memory."
          action={
            <Button variant="gradient" onClick={() => setCreating(true)}>
              <Plus /> New canvas
            </Button>
          }
        />
      )}
      {query.data && query.data.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {query.data.map((s) => (
            <li key={s.id}>
              <Card className="flex items-center justify-between gap-3 p-4 transition-shadow hover:shadow-soft">
                <button type="button" onClick={() => onOpen(s.id)} className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{s.title}</span>
                    {s.status === 'saved' && <Badge variant="secondary">Saved</Badge>}
                  </span>
                  <span className="text-xs text-muted-foreground">Updated {formatDistanceToNow(new Date(s.updated_at), { addSuffix: true })}</span>
                </button>
                <Button variant="ghost" size="icon" aria-label={`Delete canvas ${s.title}`} onClick={() => setToDelete(s)}>
                  <Trash2 />
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              create.mutate()
            }}
            className="grid gap-4"
          >
            <DialogHeader>
              <DialogTitle>New canvas</DialogTitle>
              <DialogDescription>Give it a title – your partner will see it right away.</DialogDescription>
            </DialogHeader>
            <Field label="Title" htmlFor="canvas-title">
              <Input id="canvas-title" value={title} maxLength={80} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder="Our drawing" />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="gradient" loading={create.isPending}>
                Create
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this canvas?"
        description="The live canvas is removed for both of you. Pictures already saved to the gallery are kept."
        confirmLabel="Delete canvas"
        destructive
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await deleteDrawingSession(toDelete.id)
            await qc.invalidateQueries({ queryKey: ['drawing-sessions', coupleId] })
          } catch (e) {
            toast.error(errorMessage(e))
          }
        }}
      />
    </section>
  )
}
