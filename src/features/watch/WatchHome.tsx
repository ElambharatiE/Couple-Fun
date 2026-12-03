import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { Clapperboard, MonitorPlay, Plus, Trash2, Tv } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, Field, ListSkeleton } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { fetchYouTubeMeta } from '@/api/listen'
import { createWatchSession, deleteWatchSession, listWatchSessions, subscribeWatchList, type WatchSession } from '@/api/watch'
import { parseWatchSource } from './sourceParser'
import type { ExternalInfo } from './ExternalRoom'

interface WatchHomeProps {
  onOpen: (sessionId: string) => void
  onOpenExternal: (info: ExternalInfo | null) => void
}

export function WatchHome({ onOpen, onOpenExternal }: WatchHomeProps) {
  const { coupleId, userId, partner } = useActiveCouple()
  const partnerName = partner?.display_name ?? 'your partner'
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<WatchSession | null>(null)
  const query = useQuery({ queryKey: ['watch-sessions', coupleId], queryFn: () => listWatchSessions(coupleId) })

  useEffect(() => subscribeWatchList(coupleId, () => void qc.invalidateQueries({ queryKey: ['watch-sessions', coupleId] })), [coupleId, qc])

  const sessions = query.data ?? []
  const active = sessions.filter((s) => s.status === 'active')
  const past = sessions.filter((s) => s.status !== 'active')

  const renderRow = (s: WatchSession) => (
    <li key={s.id}>
      <Card className="flex items-center gap-3 p-3 transition-shadow hover:shadow-soft">
        <button type="button" onClick={() => onOpen(s.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Tv className="size-5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{s.title}</span>
              {s.status === 'active' ? <Badge variant="success">Live</Badge> : <Badge variant="muted">Ended</Badge>}
            </span>
            <span className="text-xs text-muted-foreground">
              {s.provider === 'youtube' ? 'YouTube' : 'Video link'} · {s.created_by === userId ? 'started by you' : `started by ${partnerName}`} ·{' '}
              {formatDistanceToNow(new Date(s.created_at), { addSuffix: true })}
            </span>
          </span>
        </button>
        <Button variant="ghost" size="icon" aria-label={`Delete session ${s.title}`} onClick={() => setToDelete(s)}>
          <Trash2 />
        </Button>
      </Card>
    </li>
  )

  return (
    <section className="space-y-5" aria-label="Watch sessions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Sessions</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => onOpenExternal(null)}>
            <MonitorPlay /> Join a ready check
          </Button>
          <Button variant="gradient" onClick={() => setCreating(true)}>
            <Plus /> New session
          </Button>
        </div>
      </div>

      {query.isLoading && <ListSkeleton />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Couldn't load sessions" />}
      {query.data && sessions.length === 0 && (
        <EmptyState
          icon={Clapperboard}
          title="Plan a watch party"
          description="Paste a YouTube or video link and watch it in sync. For Netflix and other streaming services you get a ready check and countdown to press play together."
          action={
            <Button variant="gradient" onClick={() => setCreating(true)}>
              <Plus /> New session
            </Button>
          }
        />
      )}
      {active.length > 0 && <ul className="space-y-2">{active.map(renderRow)}</ul>}
      {past.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">History</h3>
          <ul className="space-y-2">{past.map(renderRow)}</ul>
        </div>
      )}

      <CreateSessionDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          void qc.invalidateQueries({ queryKey: ['watch-sessions', coupleId] })
          onOpen(id)
        }}
        onExternal={onOpenExternal}
      />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this session?"
        description="It disappears from the history for both of you."
        confirmLabel="Delete session"
        destructive
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await deleteWatchSession(toDelete.id)
            await qc.invalidateQueries({ queryKey: ['watch-sessions', coupleId] })
          } catch (e) {
            toast.error(errorMessage(e))
          }
        }}
      />
    </section>
  )
}

interface CreateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (sessionId: string) => void
  onExternal: (info: ExternalInfo) => void
}

function CreateSessionDialog({ open, onOpenChange, onCreated, onExternal }: CreateDialogProps) {
  const { coupleId, userId } = useActiveCouple()
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const detected = useMemo(() => (url.trim() ? parseWatchSource(url) : null), [url])

  const submit = async () => {
    const parsed = parseWatchSource(url)
    if (!parsed.ok) {
      toast.error(parsed.error)
      return
    }
    const source = parsed.value
    setBusy(true)
    try {
      let name = title.trim()
      if (!name && source.kind === 'youtube') name = (await fetchYouTubeMeta(source.url))?.title ?? ''
      if (!name) {
        toast.error('Give your session a title.')
        return
      }
      if (source.kind === 'external') {
        onOpenChange(false)
        onExternal({ title: name, url: source.url, service: source.service })
      } else {
        const created = await createWatchSession({ coupleId, userId, title: name, provider: source.kind, sourceUrl: source.url })
        onOpenChange(false)
        onCreated(created.id)
      }
      setTitle('')
      setUrl('')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>New watch session</DialogTitle>
            <DialogDescription>Paste a link. YouTube and direct video files stay in sync; other services get a ready check.</DialogDescription>
          </DialogHeader>
          <Field label="Link" htmlFor="watch-url">
            <Input id="watch-url" value={url} inputMode="url" autoFocus required placeholder="https://youtu.be/… or https://…/movie.mp4" onChange={(e) => setUrl(e.target.value)} />
          </Field>
          {detected && (
            <p className="flex flex-wrap items-center gap-2 text-xs" aria-live="polite">
              {detected.ok ? (
                <>
                  <Badge variant={detected.value.kind === 'external' ? 'secondary' : 'success'}>
                    {detected.value.kind === 'youtube' ? 'YouTube' : detected.value.kind === 'direct' ? 'Video file' : detected.value.service}
                  </Badge>
                  <span className="text-muted-foreground">
                    {detected.value.kind === 'external'
                      ? 'Can’t be embedded or synced – you’ll use a ready check and countdown.'
                      : 'Plays in sync on both screens.'}
                  </span>
                </>
              ) : (
                <span className="text-destructive">{detected.error}</span>
              )}
            </p>
          )}
          <Field label="Title" htmlFor="watch-title" hint={detected?.ok && detected.value.kind === 'youtube' ? 'Leave empty to use the video title.' : undefined}>
            <Input id="watch-title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Movie night" />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" loading={busy} disabled={!url.trim()}>
              {detected?.ok && detected.value.kind === 'external' ? 'Open ready check' : 'Start session'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
