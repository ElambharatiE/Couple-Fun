import { useMemo, useState } from 'react'
import { Link2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/common/common'
import { errorMessage } from '@/lib/utils'
import { fetchYouTubeMeta } from '@/api/listen'
import { parseMediaUrl, type ParsedMediaUrl } from './urlParser'

export interface NewItemDraft {
  parsed: ParsedMediaUrl
  title: string
  artist: string | null
}

interface AddItemFormProps {
  disabled?: boolean
  onAdd: (draft: NewItemDraft) => Promise<void>
}

export function AddItemForm({ disabled, onAdd }: AddItemFormProps) {
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsTitle, setNeedsTitle] = useState<{ parsed: ParsedMediaUrl; reason: string } | null>(null)
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')

  const detected = useMemo(() => (link.trim() ? parseMediaUrl(link) : null), [link])

  const reset = () => {
    setLink('')
    setTitle('')
    setArtist('')
    setNeedsTitle(null)
  }

  const submitLink = async () => {
    const result = parseMediaUrl(link)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    const parsed = result.value
    setBusy(true)
    try {
      if (parsed.provider === 'youtube') {
        const meta = await fetchYouTubeMeta(parsed.url)
        if (meta) {
          await onAdd({ parsed, title: meta.title, artist: meta.author })
          reset()
          return
        }
        setNeedsTitle({ parsed, reason: "We couldn't look up the video title (offline or private video). Type one to continue." })
      } else {
        setNeedsTitle({ parsed, reason: `Titles can't be fetched automatically for ${parsed.providerLabel} links. Type what it's called.` })
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const submitTitle = async () => {
    if (!needsTitle || !title.trim()) return
    setBusy(true)
    try {
      await onAdd({ parsed: needsTitle.parsed, title: title.trim(), artist: artist.trim() || null })
      reset()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (needsTitle) {
    return (
      <form
        className="space-y-3 rounded-2xl border bg-muted/30 p-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submitTitle()
        }}
      >
        <p className="text-sm text-muted-foreground" role="status">
          {needsTitle.reason}
        </p>
        <Badge variant="secondary">{needsTitle.parsed.providerLabel}</Badge>
        <Field label="Title" htmlFor="listen-title">
          <Input id="listen-title" value={title} maxLength={160} autoFocus required onChange={(e) => setTitle(e.target.value)} placeholder="Song name" />
        </Field>
        <Field label="Artist (optional)" htmlFor="listen-artist">
          <Input id="listen-artist" value={artist} maxLength={160} onChange={(e) => setArtist(e.target.value)} placeholder="Artist" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={reset}>
            Cancel
          </Button>
          <Button type="submit" variant="gradient" loading={busy} disabled={!title.trim()}>
            <Plus /> Add to queue
          </Button>
        </div>
      </form>
    )
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        void submitLink()
      }}
    >
      <label htmlFor="listen-link" className="sr-only">
        Paste a song link
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            id="listen-link"
            value={link}
            disabled={disabled || busy}
            inputMode="url"
            autoComplete="off"
            placeholder="Paste a YouTube, Spotify, Apple Music or SoundCloud link"
            className="pl-9"
            onChange={(e) => setLink(e.target.value)}
          />
        </div>
        <Button type="submit" variant="gradient" loading={busy} disabled={disabled || !link.trim()}>
          <Plus /> Add
        </Button>
      </div>
      {detected && (
        <p className="flex flex-wrap items-center gap-2 text-xs" aria-live="polite">
          {detected.ok ? (
            <>
              <Badge variant={detected.value.syncable ? 'success' : 'secondary'}>{detected.value.providerLabel}</Badge>
              <span className="text-muted-foreground">
                {detected.value.syncable ? 'Plays in sync on both screens.' : 'Link only – you each open it in the app.'}
              </span>
            </>
          ) : (
            <span className="text-destructive">{detected.error}</span>
          )}
        </p>
      )}
    </form>
  )
}
