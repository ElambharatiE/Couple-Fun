import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { EyeOff, ImagePlus, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { mediaKindOf, validateMediaFile } from '@/api/media'
import type { JournalAttachment, JournalInput } from '@/api/journal'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { todayInTimezone } from '@/features/calendar/dates'
import { SignedMedia } from '@/features/memories/MediaView'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { cn, errorMessage } from '@/lib/utils'
import type { Row } from '@/types/database'
import { useJournalMutations } from './hooks'
import { parseTags, type JournalEntry } from './logic'
import { JOURNAL_MOODS } from './moods'
import { journalSchema, type JournalFormValues } from './schema'

const MAX_PHOTOS = 6

type Draft = { key: string; type: 'existing'; media: Row<'media'> } | { key: string; type: 'new'; file: File; url: string }

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  entry?: JournalEntry | null
}

export function JournalEditorDialog({ open, onOpenChange, entry }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{entry ? 'Edit entry' : 'New journal entry'}</DialogTitle>
          <DialogDescription>Write privately for yourself, or share it with your partner.</DialogDescription>
        </DialogHeader>
        <EditorForm entry={entry ?? null} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function EditorForm({ entry, onDone }: { entry: JournalEntry | null; onDone: () => void }) {
  const { userId, couple } = useActiveCouple()
  const { create, update } = useJournalMutations(userId)
  const fileInput = useRef<HTMLInputElement>(null)
  const [drafts, setDrafts] = useState<Draft[]>(() => (entry?.media ?? []).map((m) => ({ key: m.id, type: 'existing', media: m })))
  const draftsRef = useRef(drafts)

  const form = useForm<JournalFormValues>({
    resolver: zodResolver(journalSchema),
    defaultValues: {
      title: entry?.title ?? '',
      body: entry?.body ?? '',
      mood: (entry?.mood as JournalFormValues['mood'] | null | undefined) ?? '',
      entry_date: entry?.entry_date ?? todayInTimezone(couple.timezone),
      tags: entry?.tags.join(', ') ?? '',
      visibility: entry?.visibility === 'shared' ? 'shared' : 'private',
    },
  })
  const { register, handleSubmit, watch, setValue, formState } = form
  const visibility = watch('visibility')
  const mood = watch('mood')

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
      const problem = mediaKindOf(file.type) !== 'image' ? 'Only photos can be added to a journal entry.' : validateMediaFile(file)
      if (problem) {
        toast.error(`${file.name}: ${problem}`)
        continue
      }
      if (drafts.length + next.length >= MAX_PHOTOS) {
        toast.error(`You can add up to ${MAX_PHOTOS} photos per entry.`)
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

  const onSubmit = handleSubmit(async (values) => {
    const input: JournalInput = {
      title: values.title || null,
      body: values.body,
      mood: values.mood || null,
      entry_date: values.entry_date,
      tags: parseTags(values.tags),
      visibility: values.visibility,
    }
    try {
      if (entry) {
        const attachments: JournalAttachment[] = drafts.map((d) => (d.type === 'existing' ? { type: 'existing', mediaId: d.media.id } : { type: 'new', file: d.file }))
        await update.mutateAsync({ entry, input, attachments })
        toast.success('Entry updated')
      } else {
        await create.mutateAsync({ input, files: drafts.flatMap((d) => (d.type === 'new' ? [d.file] : [])) })
        toast.success(input.visibility === 'shared' ? 'Entry shared 💌' : 'Saved privately 🔒')
      }
      onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  const busy = create.isPending || update.isPending
  const hasPhotosToDrop = visibility === 'private' && drafts.length > 0

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">Who can read this?</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Visibility">
          {(
            [
              { value: 'private', icon: EyeOff, title: 'Private', hint: 'Only you can read it' },
              { value: 'shared', icon: Users, title: 'Shared', hint: 'You and your partner' },
            ] as const
          ).map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={visibility === o.value}
              onClick={() => setValue('visibility', o.value, { shouldDirty: true })}
              className={cn(
                'flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                visibility === o.value ? 'border-primary bg-accent' : 'hover:bg-muted',
              )}
            >
              <o.icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span>
                <span className="block text-sm font-medium">{o.title}</span>
                <span className="block text-xs text-muted-foreground">{o.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
        <Field label="Title (optional)" htmlFor="journal-title" error={formState.errors.title?.message}>
          <Input id="journal-title" maxLength={120} placeholder="A day to remember" {...register('title')} />
        </Field>
        <Field label="Date" htmlFor="journal-date" error={formState.errors.entry_date?.message}>
          <Input id="journal-date" type="date" {...register('entry_date')} />
        </Field>
      </div>

      <Field label="Entry" htmlFor="journal-body" error={formState.errors.body?.message}>
        <Textarea id="journal-body" rows={7} maxLength={10000} placeholder="How was your day? What are you feeling?" aria-invalid={Boolean(formState.errors.body)} {...register('body')} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">Mood</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Mood">
          {JOURNAL_MOODS.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mood === m.value}
              onClick={() => setValue('mood', mood === m.value ? '' : m.value, { shouldDirty: true })}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mood === m.value ? 'border-primary bg-accent font-medium' : 'hover:bg-muted',
              )}
            >
              <span aria-hidden>{m.emoji}</span> {m.label}
            </button>
          ))}
        </div>
      </fieldset>

      <Field label="Tags (optional)" htmlFor="journal-tags" error={formState.errors.tags?.message} hint="Separate with commas, e.g. trip, date-night">
        <Input id="journal-tags" placeholder="trip, date-night" {...register('tags')} />
      </Field>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="journal-files">Photos</Label>
          <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={visibility === 'private' || drafts.length >= MAX_PHOTOS}>
            <ImagePlus /> Add
          </Button>
        </div>
        <input ref={fileInput} id="journal-files" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => addFiles(e.target.files)} />
        {visibility === 'private' && (
          <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
            Photos are stored in your shared couple library, so they can only be attached to shared entries.
            {hasPhotosToDrop && ' Existing photos will be detached when you save this as private.'}
          </p>
        )}
        {drafts.length > 0 && (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {drafts.map((d, i) => (
              <li key={d.key} className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                {d.type === 'existing' ? <SignedMedia media={d.media} thumbnail alt={`Photo ${i + 1}`} /> : <img src={d.url} alt={d.file.name} className="h-full w-full object-cover" />}
                <button type="button" className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80" aria-label={`Remove photo ${i + 1}`} onClick={() => removeDraft(d.key)}>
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
          {entry ? 'Save changes' : 'Save entry'}
        </Button>
      </DialogFooter>
    </form>
  )
}
