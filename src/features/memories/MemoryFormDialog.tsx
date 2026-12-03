import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, ArrowRight, ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { validateMediaFile, mediaKindOf } from '@/api/media'
import type { MemoryAttachment, MemoryInput } from '@/api/memories'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/controls'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { todayInTimezone } from '@/features/calendar/dates'
import { useAuth } from '@/providers/AuthProvider'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import type { Row } from '@/types/database'
import { useMemoryMutations } from './hooks'
import { KIND_META, MEMORY_KINDS, isMemoryKind } from './kinds'
import { moveItem, type MemoryItem } from './logic'
import { SignedMedia } from './MediaView'
import { memorySchema, type MemoryFormValues } from './schema'

const MAX_ATTACHMENTS = 12

type Draft =
  | { key: string; type: 'existing'; media: Row<'media'> }
  | { key: string; type: 'new'; file: File; url: string }

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  memory?: MemoryItem | null
  /** Pre-fills the date when creating (e.g. from a calendar day). */
  defaultDate?: string
}

export function MemoryFormDialog({ open, onOpenChange, memory, defaultDate }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{memory ? 'Edit memory' : 'New memory'}</DialogTitle>
          <DialogDescription>Capture a moment you two want to keep. Photos and videos are stored privately for just the two of you.</DialogDescription>
        </DialogHeader>
        <MemoryForm memory={memory ?? null} defaultDate={defaultDate} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function MemoryForm({ memory, defaultDate, onDone }: { memory: MemoryItem | null; defaultDate?: string; onDone: () => void }) {
  const { userId, partnerId, partner, couple } = useActiveCouple()
  const { profile } = useAuth()
  const { create, update } = useMemoryMutations(userId)
  const fileInput = useRef<HTMLInputElement>(null)
  const [drafts, setDrafts] = useState<Draft[]>(() => (memory?.media ?? []).map((m) => ({ key: m.id, type: 'existing', media: m })))
  const draftsRef = useRef(drafts)

  const form = useForm<MemoryFormValues>({
    resolver: zodResolver(memorySchema),
    defaultValues: {
      title: memory?.title ?? '',
      memory_date: memory?.memory_date ?? defaultDate ?? todayInTimezone(couple.timezone),
      kind: memory && isMemoryKind(memory.kind) ? memory.kind : 'special',
      location: memory?.location ?? '',
      description: memory?.description ?? '',
      tagged: memory?.tagged_user_ids ?? [],
    },
  })
  const { register, handleSubmit, watch, setValue, formState } = form
  const tagged = watch('tagged')
  const kind = watch('kind')

  useEffect(() => {
    draftsRef.current = drafts
  }, [drafts])
  useEffect(
    () => () => {
      for (const d of draftsRef.current) if (d.type === 'new') URL.revokeObjectURL(d.url)
    },
    [],
  )

  function addFiles(list: FileList | null) {
    if (!list) return
    const next: Draft[] = []
    for (const file of Array.from(list)) {
      const kindOfFile = mediaKindOf(file.type)
      const problem = kindOfFile === 'audio' ? 'Only photos and videos can be added to a memory.' : validateMediaFile(file)
      if (problem) {
        toast.error(`${file.name}: ${problem}`)
        continue
      }
      if (drafts.length + next.length >= MAX_ATTACHMENTS) {
        toast.error(`You can add up to ${MAX_ATTACHMENTS} photos or videos per memory.`)
        break
      }
      next.push({ key: crypto.randomUUID(), type: 'new', file, url: URL.createObjectURL(file) })
    }
    setDrafts((d) => [...d, ...next])
    if (fileInput.current) fileInput.current.value = ''
  }

  function removeDraft(key: string) {
    setDrafts((list) => {
      const gone = list.find((d) => d.key === key)
      if (gone?.type === 'new') URL.revokeObjectURL(gone.url)
      return list.filter((d) => d.key !== key)
    })
  }

  function toggleTag(id: string, on: boolean) {
    setValue('tagged', on ? [...new Set([...tagged, id])] : tagged.filter((t) => t !== id), { shouldDirty: true })
  }

  const onSubmit = handleSubmit(async (values) => {
    const input: MemoryInput = {
      title: values.title,
      memory_date: values.memory_date,
      kind: values.kind,
      location: values.location || null,
      description: values.description || null,
      tagged_user_ids: values.tagged,
    }
    try {
      if (memory) {
        const attachments: MemoryAttachment[] = drafts.map((d) => (d.type === 'existing' ? { type: 'existing', mediaId: d.media.id } : { type: 'new', file: d.file }))
        await update.mutateAsync({ memory, input, attachments })
        toast.success('Memory updated')
      } else {
        const files = drafts.flatMap((d) => (d.type === 'new' ? [d.file] : []))
        await create.mutateAsync({ input, files })
        toast.success('Memory saved 💗')
      }
      onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  const busy = create.isPending || update.isPending

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="Title" htmlFor="memory-title" error={formState.errors.title?.message}>
        <Input id="memory-title" maxLength={120} placeholder="Our first sunset together" aria-invalid={Boolean(formState.errors.title)} {...register('title')} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date" htmlFor="memory-date" error={formState.errors.memory_date?.message}>
          <Input id="memory-date" type="date" aria-invalid={Boolean(formState.errors.memory_date)} {...register('memory_date')} />
        </Field>
        <Field label="Kind" htmlFor="memory-kind">
          <Select value={kind} onValueChange={(v) => isMemoryKind(v) && setValue('kind', v, { shouldDirty: true })}>
            <SelectTrigger id="memory-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MEMORY_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {KIND_META[k].emoji} {KIND_META[k].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field label="Location (optional)" htmlFor="memory-location" error={formState.errors.location?.message}>
        <Input id="memory-location" maxLength={120} placeholder="Where was this?" {...register('location')} />
      </Field>

      <Field label="Story (optional)" htmlFor="memory-description" error={formState.errors.description?.message}>
        <Textarea id="memory-description" maxLength={5000} placeholder="What do you remember about it?" {...register('description')} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">Who was there?</legend>
        <div className="flex flex-wrap gap-4">
          {[
            { id: userId, name: `${profile?.display_name ?? 'Me'} (you)` },
            { id: partnerId, name: partner?.display_name ?? 'Partner' },
          ].map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <Checkbox id={`tag-${p.id}`} checked={tagged.includes(p.id)} onCheckedChange={(c) => toggleTag(p.id, c === true)} />
              <Label htmlFor={`tag-${p.id}`}>{p.name}</Label>
            </div>
          ))}
        </div>
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="memory-files">Photos &amp; videos</Label>
          <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={drafts.length >= MAX_ATTACHMENTS}>
            <ImagePlus /> Add
          </Button>
        </div>
        <input
          ref={fileInput}
          id="memory-files"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
          className="sr-only"
          onChange={(e) => addFiles(e.target.files)}
        />
        {drafts.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">No photos or videos yet. The first one becomes the cover.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {drafts.map((d, i) => (
              <li key={d.key} className="group relative aspect-square overflow-hidden rounded-xl border bg-muted">
                {d.type === 'existing' ? (
                  <SignedMedia media={d.media} thumbnail alt={`Attachment ${i + 1}`} />
                ) : d.file.type.startsWith('video/') ? (
                  <video src={d.url} muted playsInline className="h-full w-full object-cover" aria-label={d.file.name} />
                ) : (
                  <img src={d.url} alt={d.file.name} className="h-full w-full object-cover" />
                )}
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/50 p-1 text-white">
                  <button type="button" className="rounded p-1 hover:bg-white/20 disabled:opacity-30" aria-label={`Move attachment ${i + 1} earlier`} disabled={i === 0} onClick={() => setDrafts((l) => moveItem(l, i, i - 1))}>
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="rounded p-1 hover:bg-white/20 disabled:opacity-30" aria-label={`Move attachment ${i + 1} later`} disabled={i === drafts.length - 1} onClick={() => setDrafts((l) => moveItem(l, i, i + 1))}>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button type="button" className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80" aria-label={`Remove attachment ${i + 1}`} onClick={() => removeDraft(d.key)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="gradient" loading={busy}>
          {memory ? 'Save changes' : 'Save memory'}
        </Button>
      </DialogFooter>
    </form>
  )
}
