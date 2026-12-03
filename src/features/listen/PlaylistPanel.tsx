import { useState } from 'react'
import { ArrowDown, ArrowUp, ListMusic, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, Field } from '@/components/common/common'
import { cn } from '@/lib/utils'
import type { Playlist, PlaylistItem } from '@/api/listen'
import { AddItemForm, type NewItemDraft } from './AddItemForm'
import { providerLabelOf, youtubeIdOf } from './listenModel'

interface PlaylistPanelProps {
  playlists: Playlist[]
  selectedId: string | null
  items: PlaylistItem[]
  currentItemId: string | null
  isPlaying: boolean
  addedByName: (userId: string | null) => string
  onSelect: (id: string) => void
  onCreatePlaylist: (name: string) => Promise<void>
  onDeletePlaylist: (playlist: Playlist) => Promise<void>
  onAddItem: (draft: NewItemDraft) => Promise<void>
  onPlay: (item: PlaylistItem) => void
  onMove: (index: number, delta: -1 | 1) => void
  onRemove: (item: PlaylistItem) => void
}

export function PlaylistPanel(props: PlaylistPanelProps) {
  const { playlists, selectedId, items, currentItemId, isPlaying } = props
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const selected = playlists.find((p) => p.id === selectedId) ?? null

  const createPlaylist = async () => {
    setBusy(true)
    try {
      await props.onCreatePlaylist(name)
      setCreating(false)
      setName('')
    } finally {
      setBusy(false)
    }
  }

  const createDialog = (
    <Dialog open={creating} onOpenChange={setCreating}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void createPlaylist()
          }}
        >
          <DialogHeader>
            <DialogTitle>New playlist</DialogTitle>
            <DialogDescription>Shared with your partner – you can both add and reorder songs.</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor="playlist-name">
            <Input id="playlist-name" value={name} maxLength={80} autoFocus required onChange={(e) => setName(e.target.value)} placeholder="Our songs" />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" loading={busy} disabled={!name.trim()}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )

  if (playlists.length === 0) {
    return (
      <>
        <EmptyState
          icon={ListMusic}
          title="Create your first shared playlist"
          description="Collect songs you both love, then listen to them together."
          action={
            <Button variant="gradient" onClick={() => setCreating(true)}>
              <Plus /> New playlist
            </Button>
          }
        />
        {createDialog}
      </>
    )
  }

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Playlists" className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
          {playlists.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === selectedId}
              onClick={() => props.onSelect(p.id)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                p.id === selectedId ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
        <Button variant="outline" size="icon" aria-label="New playlist" onClick={() => setCreating(true)}>
          <Plus />
        </Button>
        {selected && (
          <Button variant="ghost" size="icon" aria-label={`Delete playlist ${selected.name}`} onClick={() => setConfirmDelete(true)}>
            <Trash2 />
          </Button>
        )}
      </div>

      <AddItemForm disabled={!selected} onAdd={props.onAddItem} />

      {items.length === 0 ? (
        <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">This playlist is empty. Paste a link above to add the first song.</p>
      ) : (
        <ol className="space-y-2" aria-label="Queue">
          {items.map((item, index) => {
            const current = item.id === currentItemId
            const syncable = youtubeIdOf(item) !== null
            return (
              <li key={item.id} className={cn('flex items-center gap-2 rounded-xl border p-2 pr-1', current && 'border-primary/50 bg-accent/60')}>
                <Button
                  variant={current ? 'gradient' : 'secondary'}
                  size="icon"
                  className="shrink-0"
                  aria-label={current && isPlaying ? `Now playing ${item.title}` : `Play ${item.title}`}
                  onClick={() => props.onPlay(item)}
                >
                  {current && isPlaying ? <Pause /> : <Play />}
                </Button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  <p className="flex items-center gap-2 truncate text-xs text-muted-foreground">
                    <Badge variant={syncable ? 'success' : 'muted'}>{providerLabelOf(item)}</Badge>
                    <span className="truncate">
                      {item.artist ? `${item.artist} · ` : ''}added by {props.addedByName(item.added_by)}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0">
                  <Button variant="ghost" size="icon" aria-label={`Move ${item.title} up`} disabled={index === 0} onClick={() => props.onMove(index, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Move ${item.title} down`} disabled={index === items.length - 1} onClick={() => props.onMove(index, 1)}>
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${item.title}`} onClick={() => props.onRemove(item)}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {createDialog}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete "${selected?.name ?? ''}"?`}
        description="The playlist and all its songs are removed for both of you."
        confirmLabel="Delete playlist"
        destructive
        onConfirm={async () => {
          if (selected) await props.onDeletePlaylist(selected)
        }}
      />
    </Card>
  )
}
