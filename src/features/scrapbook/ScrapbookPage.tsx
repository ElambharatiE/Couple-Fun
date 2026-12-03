import { useEffect, useState } from 'react'
import { BookImage, Download, FilePlus2, MoveDown, MoveUp, Pencil, Plus, RotateCcw, RotateCw, Settings2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { cn, errorMessage } from '@/lib/utils'
import { AddItemDialog, type ItemChoice } from './AddItemDialog'
import { downloadBlob, renderScrapbookPng } from './exportPng'
import { usePageItems, useScrapbook, useScrapbookMutations } from './hooks'
import { backZ, clampRotation, defaultPlacement, frontZ, nextPosition } from './logic'
import { PageDialog } from './PageDialog'
import { ScrapbookCanvas, itemLabel } from './ScrapbookCanvas'

export default function ScrapbookPage() {
  const scrapbook = useScrapbook()
  const m = useScrapbookMutations()
  const [pageId, setPageId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [pageDialog, setPageDialog] = useState<'new' | 'edit' | null>(null)
  const [deletingPage, setDeletingPage] = useState(false)
  const [editingText, setEditingText] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const pages = scrapbook.data?.pages ?? []
  const page = pages.find((p) => p.id === pageId) ?? pages[0] ?? null
  const items = usePageItems(scrapbook.data, page?.id ?? null)
  const selected = items.find((i) => i.id === selectedId) ?? null
  const textual = selected !== null && (selected.kind === 'quote' || selected.kind === 'message')

  useEffect(() => {
    setSelectedId(null)
  }, [page?.id])

  async function attempt(action: () => Promise<unknown>) {
    try {
      await action()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function addItem(choice: ItemChoice) {
    if (!page) return
    const pos = defaultPlacement(choice.kind, items.length)
    const created = await m.addItem.mutateAsync({
      page_id: page.id,
      kind: choice.kind,
      content: choice.content ?? null,
      media_id: choice.media_id ?? null,
      memory_id: choice.memory_id ?? null,
      drawing_id: choice.drawing_id ?? null,
      x: pos.x,
      y: pos.y,
      z_index: items.length === 0 ? 0 : Math.max(...items.map((i) => i.z_index)) + 1,
    })
    setSelectedId(created.id)
  }

  async function exportPng() {
    if (!page) return
    setExporting(true)
    try {
      const blob = await renderScrapbookPng({ theme: page.theme, items })
      downloadBlob(blob, `${page.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'scrapbook'}.png`)
      toast.success('Page exported')
    } catch (e) {
      toast.error(`Couldn't export this page as an image: ${errorMessage(e)}`)
    } finally {
      setExporting(false)
    }
  }

  async function removePage() {
    if (!page) return
    try {
      await m.deletePage.mutateAsync(page.id)
      setPageId(null)
      toast.success('Page deleted')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Scrapbook"
        icon={BookImage}
        description="Pin photos, notes and stickers together. Changes appear for both of you."
        actions={
          <>
            <Button variant="outline" onClick={() => setPageDialog('new')}>
              <FilePlus2 /> New page
            </Button>
            {page && (
              <Button variant="gradient" onClick={() => setAdding(true)}>
                <Plus /> Add item
              </Button>
            )}
          </>
        }
      />

      {scrapbook.isLoading ? (
        <ListSkeleton rows={3} />
      ) : scrapbook.isError ? (
        <ErrorState error={scrapbook.error} onRetry={() => void scrapbook.refetch()} title="We couldn't load your scrapbook" />
      ) : !page ? (
        <EmptyState
          icon={BookImage}
          title="Start your first scrapbook page"
          description="Make a page for a trip, a season or just a feeling."
          action={
            <Button variant="gradient" onClick={() => setPageDialog('new')}>
              <FilePlus2 /> Create a page
            </Button>
          }
        />
      ) : (
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex items-center gap-2">
            <div role="tablist" aria-label="Scrapbook pages" className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
              {pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === page.id}
                  onClick={() => setPageId(p.id)}
                  className={cn('shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', p.id === page.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
                >
                  {p.title}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon" aria-label="Page settings" onClick={() => setPageDialog('edit')}>
              <Settings2 />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Export page as PNG" onClick={() => void exportPng()} disabled={exporting || items.length === 0}>
              <Download />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Delete page" onClick={() => setDeletingPage(true)}>
              <Trash2 />
            </Button>
          </div>

          <ScrapbookCanvas
            theme={page.theme}
            items={items}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            onMove={(id, pos) => void attempt(() => m.patchItem.mutateAsync({ id, patch: pos }))}
          />

          <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-2xl border bg-card p-2" role="toolbar" aria-label={selected ? `Actions for ${itemLabel(selected)}` : 'Item actions'}>
            {selected ? (
              <>
                <Button size="sm" variant="outline" onClick={() => void attempt(() => m.patchItem.mutateAsync({ id: selected.id, patch: { z_index: frontZ(items, selected.id) } }))}>
                  <MoveUp /> Front
                </Button>
                <Button size="sm" variant="outline" onClick={() => void attempt(() => m.patchItem.mutateAsync({ id: selected.id, patch: { z_index: backZ(items, selected.id) } }))}>
                  <MoveDown /> Back
                </Button>
                <Button size="sm" variant="outline" aria-label="Rotate left" onClick={() => void attempt(() => m.patchItem.mutateAsync({ id: selected.id, patch: { rotation: clampRotation(selected.rotation - 5) } }))} disabled={selected.rotation <= -45}>
                  <RotateCcw />
                </Button>
                <Button size="sm" variant="outline" aria-label="Rotate right" onClick={() => void attempt(() => m.patchItem.mutateAsync({ id: selected.id, patch: { rotation: clampRotation(selected.rotation + 5) } }))} disabled={selected.rotation >= 45}>
                  <RotateCw />
                </Button>
                {textual && (
                  <Button size="sm" variant="outline" onClick={() => setEditingText(selected.content ?? '')}>
                    <Pencil /> Edit text
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => void attempt(async () => { await m.removeItem.mutateAsync(selected.id); setSelectedId(null) })}>
                  <Trash2 /> Remove
                </Button>
              </>
            ) : (
              <p className="px-2 text-sm text-muted-foreground">Tap an item to select it, then drag to move it. Arrow keys nudge the selected item.</p>
            )}
          </div>
        </div>
      )}

      {adding && <AddItemDialog open={adding} onOpenChange={setAdding} onAdd={addItem} />}

      {pageDialog === 'new' && (
        <PageDialog
          open
          onOpenChange={(o) => !o && setPageDialog(null)}
          onSubmit={async (v) => {
            const created = await m.createPage.mutateAsync({ ...v, position: nextPosition(pages) })
            setPageId(created.id)
          }}
        />
      )}
      {pageDialog === 'edit' && page && (
        <PageDialog key={page.id} open onOpenChange={(o) => !o && setPageDialog(null)} initial={page} onSubmit={(v) => m.updatePage.mutateAsync({ id: page.id, ...v })} />
      )}

      <ConfirmDialog
        open={deletingPage}
        onOpenChange={setDeletingPage}
        title="Delete this page?"
        description={<>“{page?.title}” and everything pinned to it will be removed for both of you.</>}
        confirmLabel="Delete page"
        destructive
        onConfirm={removePage}
      />

      <Dialog open={editingText !== null} onOpenChange={(o) => !o && setEditingText(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit text</DialogTitle>
            <DialogDescription>Update what this {selected?.kind === 'quote' ? 'quote' : 'note'} says.</DialogDescription>
          </DialogHeader>
          <Textarea aria-label="Text" rows={4} maxLength={300} value={editingText ?? ''} onChange={(e) => setEditingText(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditingText(null)}>
              Cancel
            </Button>
            <Button
              variant="gradient"
              disabled={!editingText?.trim()}
              onClick={() => {
                if (!selected || !editingText?.trim()) return
                void attempt(() => m.patchItem.mutateAsync({ id: selected.id, patch: { content: editingText.trim() } }))
                setEditingText(null)
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
