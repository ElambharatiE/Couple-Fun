import { useRef, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { toast } from 'sonner'
import { mediaKindOf, uploadCoupleMedia, validateMediaFile } from '@/api/media'
import type { Row } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { Input, Textarea } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { Skeleton } from '@/components/ui/card'
import { useMemories } from '@/features/memories/hooks'
import { SignedMedia } from '@/features/memories/MediaView'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { useDrawings, usePhotoLibrary } from './hooks'
import { STICKERS } from './logic'

export interface ItemChoice {
  kind: 'photo' | 'quote' | 'message' | 'sticker' | 'drawing' | 'memory'
  content?: string
  media_id?: string
  memory_id?: string
  drawing_id?: string
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (choice: ItemChoice) => Promise<void>
}

export function AddItemDialog({ open, onOpenChange, onAdd }: Props) {
  const { coupleId, userId } = useActiveCouple()
  const library = usePhotoLibrary(open)
  const drawings = useDrawings(open)
  const memories = useMemories()
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [noteKind, setNoteKind] = useState<'message' | 'quote'>('message')
  const [custom, setCustom] = useState('')

  async function add(choice: ItemChoice) {
    setBusy(true)
    try {
      await onAdd(choice)
      onOpenChange(false)
      setNote('')
      setCustom('')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function upload(list: FileList | null) {
    const file = list?.[0]
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    const problem = mediaKindOf(file.type) !== 'image' ? 'Only photos can be added to a scrapbook.' : validateMediaFile(file)
    if (problem) {
      toast.error(problem)
      return
    }
    setBusy(true)
    try {
      const media = await uploadCoupleMedia(file, { coupleId, userId })
      await onAdd({ kind: 'photo', media_id: media.id })
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const photoTile = (m: Row<'media'>, onPick: () => void, label: string) => (
    <li key={m.id}>
      <button type="button" disabled={busy} onClick={onPick} className="block aspect-square w-full overflow-hidden rounded-xl border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" aria-label={label}>
        <SignedMedia media={m} thumbnail alt="" />
      </button>
    </li>
  )

  const loading = <Skeleton className="h-32 w-full" />

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add to this page</DialogTitle>
          <DialogDescription>Pick something from your library, write a note, or drop in a sticker.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="photos">
          <TabsList aria-label="What to add" className="flex-wrap">
            <TabsTrigger value="photos">Photos</TabsTrigger>
            <TabsTrigger value="memories">Memories</TabsTrigger>
            <TabsTrigger value="drawings">Drawings</TabsTrigger>
            <TabsTrigger value="note">Note</TabsTrigger>
            <TabsTrigger value="sticker">Sticker</TabsTrigger>
          </TabsList>

          <TabsContent value="photos" className="space-y-3">
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" aria-label="Upload a photo" onChange={(e) => void upload(e.target.files)} />
            <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} loading={busy}>
              <ImagePlus /> Upload a new photo
            </Button>
            {library.isLoading ? loading : (library.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No photos in your library yet.</p> : (
              <ul className="grid max-h-[40vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {(library.data ?? []).map((m, i) => photoTile(m, () => void add({ kind: 'photo', media_id: m.id }), `Add photo ${i + 1}`))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="memories">
            {memories.isLoading ? loading : (memories.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No memories yet.</p> : (
              <ul className="max-h-[45vh] space-y-2 overflow-y-auto">
                {(memories.data ?? []).map((m) => (
                  <li key={m.id}>
                    <button type="button" disabled={busy} onClick={() => void add({ kind: 'memory', memory_id: m.id })} className="flex w-full items-center gap-3 rounded-2xl border p-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                      <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-muted">{m.media[0] && <SignedMedia media={m.media[0]} thumbnail alt="" />}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{m.title}</span>
                        <span className="block text-xs text-muted-foreground">{m.memory_date}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="drawings">
            {drawings.isLoading ? loading : (drawings.data ?? []).filter((d) => d.media).length === 0 ? <p className="text-sm text-muted-foreground">No drawings saved yet. Draw something together first!</p> : (
              <ul className="grid max-h-[40vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {(drawings.data ?? []).flatMap((d) => (d.media ? [photoTile(d.media, () => void add({ kind: 'drawing', drawing_id: d.id }), `Add drawing ${d.title}`)] : []))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="note" className="space-y-3">
            <div className="flex gap-2" role="radiogroup" aria-label="Note style">
              {(['message', 'quote'] as const).map((k) => (
                <Button key={k} type="button" size="sm" variant={noteKind === k ? 'default' : 'outline'} role="radio" aria-checked={noteKind === k} onClick={() => setNoteKind(k)}>
                  {k === 'message' ? 'Note' : 'Quote'}
                </Button>
              ))}
            </div>
            <Textarea aria-label="Note text" rows={4} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write something sweet…" />
            <Button type="button" variant="gradient" disabled={note.trim() === '' || busy} onClick={() => void add({ kind: noteKind, content: note.trim() })}>
              Add {noteKind === 'quote' ? 'quote' : 'note'}
            </Button>
          </TabsContent>

          <TabsContent value="sticker" className="space-y-3">
            <ul className="grid grid-cols-5 gap-2 sm:grid-cols-10">
              {STICKERS.map((s) => (
                <li key={s}>
                  <button type="button" disabled={busy} onClick={() => void add({ kind: 'sticker', content: s })} className="flex aspect-square w-full items-center justify-center rounded-xl border text-2xl hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Add sticker ${s}`}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Input aria-label="Your own emoji" maxLength={8} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Or type any emoji" />
              <Button type="button" variant="outline" disabled={custom.trim() === '' || busy} onClick={() => void add({ kind: 'sticker', content: custom.trim() })}>
                Add
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
