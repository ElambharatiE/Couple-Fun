import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { BookmarkPlus, Download, Images, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { useSignedUrl } from '@/hooks/useSignedUrl'
import { errorMessage } from '@/lib/utils'
import { addDrawingToMemory, deleteDrawing, downloadDrawingBlob, listGallery, type GalleryDrawing } from '@/api/drawing'

function safeFileName(title: string): string {
  return `${title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'drawing'}.png`
}

function GalleryCard({ item, onDelete }: { item: GalleryDrawing; onDelete: (i: GalleryDrawing) => void }) {
  const { coupleId, userId } = useActiveCouple()
  const qc = useQueryClient()
  const { data: url, isLoading } = useSignedUrl('couple-media', item.media?.path)
  const mine = item.drawing.created_by === userId

  const toMemory = useMutation({
    mutationFn: () => {
      if (!item.media) throw new Error('This drawing has no image.')
      return addDrawingToMemory({
        coupleId,
        userId,
        drawingId: item.drawing.id,
        mediaId: item.media.id,
        title: item.drawing.title,
        date: format(new Date(), 'yyyy-MM-dd'),
      })
    },
    onSuccess: () => {
      toast.success('Added to your memories')
      void qc.invalidateQueries({ queryKey: ['drawings', coupleId] })
      void qc.invalidateQueries({ queryKey: ['memories', coupleId] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const download = useMutation({
    mutationFn: async () => {
      if (!item.media) throw new Error('This drawing has no image.')
      const blob = await downloadDrawingBlob(item.media.path)
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = safeFileName(item.drawing.title)
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card className="overflow-hidden animate-fade-in">
      <div className="aspect-[4/3] bg-muted">
        {isLoading ? (
          <Skeleton className="h-full w-full rounded-none" />
        ) : url ? (
          <img src={url} alt={`Drawing: ${item.drawing.title}`} loading="lazy" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Image unavailable</div>
        )}
      </div>
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-semibold">{item.drawing.title}</h3>
            <p className="text-xs text-muted-foreground">{format(new Date(item.drawing.created_at), 'PP')}</p>
          </div>
          {item.memoryId && <Badge variant="secondary">In memories</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" loading={download.isPending} disabled={!item.media} onClick={() => download.mutate()} aria-label={`Download ${item.drawing.title}`}>
            <Download /> Download
          </Button>
          {item.memoryId ? (
            <Button size="sm" variant="ghost" asChild>
              <Link to="/app/memories">
                <Images /> View memory
              </Link>
            </Button>
          ) : (
            <Button size="sm" variant="ghost" loading={toMemory.isPending} disabled={!item.media} onClick={() => toMemory.mutate()} aria-label={`Add ${item.drawing.title} to memories`}>
              <BookmarkPlus /> Add to memory
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={!mine}
            title={mine ? undefined : 'Only the person who saved a drawing can delete it'}
            onClick={() => onDelete(item)}
            aria-label={`Delete ${item.drawing.title}`}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      </div>
    </Card>
  )
}

export function GalleryTab() {
  const { coupleId } = useActiveCouple()
  const qc = useQueryClient()
  const [toDelete, setToDelete] = useState<GalleryDrawing | null>(null)
  const query = useQuery({ queryKey: ['drawings', coupleId], queryFn: () => listGallery(coupleId) })

  if (query.isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading gallery">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-64 w-full" />
        ))}
      </div>
    )
  }
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Couldn't load the gallery" />
  const items = query.data ?? []
  if (items.length === 0) {
    return <EmptyState icon={Images} title="No drawings saved yet" description="Open a canvas, draw something lovely together, then press “Save to gallery”." />
  }
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.drawing.id}>
            <GalleryCard item={item} onDelete={setToDelete} />
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this drawing?"
        description="It will be removed from the gallery. The memory created when you saved it (if any) stays in Memories."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await deleteDrawing(toDelete.drawing.id)
            toast.success('Drawing deleted')
            await qc.invalidateQueries({ queryKey: ['drawings', coupleId] })
          } catch (e) {
            toast.error(errorMessage(e))
          }
        }}
      />
    </>
  )
}
