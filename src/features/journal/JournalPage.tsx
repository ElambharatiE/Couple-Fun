import { useMemo, useState } from 'react'
import { BookHeart, EyeOff, Lock, Plus, Search, Users } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { Badge, Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { formatYmd } from '@/features/calendar/dates'
import { useCoupleToday } from '@/features/calendar/hooks'
import { SignedMedia } from '@/features/memories/MediaView'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { useJournal, useJournalMutations } from './hooks'
import { JournalEditorDialog } from './JournalEditorDialog'
import { allTags, dayLabel, excerpt, filterEntries, groupByDay, NO_JOURNAL_FILTERS, type JournalEntry, type JournalFilters, type JournalScope } from './logic'
import { JOURNAL_MOODS, moodMeta } from './moods'

const SCOPES: { value: JournalScope; label: string }[] = [
  { value: 'all', label: 'Everyone' },
  { value: 'mine', label: 'Written by me' },
  { value: 'partner', label: "Partner's entries" },
  { value: 'private', label: 'Private only' },
]

export default function JournalPage() {
  const { userId, partner } = useActiveCouple()
  const today = useCoupleToday()
  const journal = useJournal()
  const { remove } = useJournalMutations(userId)

  const [filters, setFilters] = useState<JournalFilters>(NO_JOURNAL_FILTERS)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<JournalEntry | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<JournalEntry | null>(null)

  const entries = useMemo(() => journal.data ?? [], [journal.data])
  const tags = useMemo(() => allTags(entries), [entries])
  const groups = useMemo(() => groupByDay(filterEntries(entries, filters, userId)), [entries, filters, userId])
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_JOURNAL_FILTERS)
  const detail = entries.find((e) => e.id === openId) ?? null
  const partnerName = partner?.display_name ?? 'Your partner'

  function openEditor(entry: JournalEntry | null) {
    setOpenId(null)
    setEditing(entry)
    setEditorOpen(true)
  }

  async function confirmDelete() {
    if (!deleting) return
    try {
      await remove.mutateAsync(deleting.id)
      toast.success('Entry deleted')
      setOpenId(null)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Journal"
        icon={BookHeart}
        description="A shared diary with room for private thoughts. Private entries are only ever visible to you."
        actions={
          <Button variant="gradient" onClick={() => openEditor(null)}>
            <Plus /> New entry
          </Button>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_11rem_11rem_11rem]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search the journal" className="pl-9" placeholder="Search entries and tags" value={filters.query} onChange={(e) => setFilters({ ...filters, query: e.target.value })} />
        </div>
        <FilterSelect label="Whose" value={filters.scope} onChange={(v) => setFilters({ ...filters, scope: v as JournalScope })} options={SCOPES.map((s) => ({ value: s.value, label: s.value === 'partner' ? `${partnerName}'s entries` : s.label }))} />
        <FilterSelect label="Mood" value={filters.mood} onChange={(v) => setFilters({ ...filters, mood: v })} allLabel="Any mood" options={JOURNAL_MOODS.map((m) => ({ value: m.value, label: `${m.emoji} ${m.label}` }))} />
        <FilterSelect label="Tag" value={filters.tag} onChange={(v) => setFilters({ ...filters, tag: v })} allLabel="Any tag" options={tags.map((t) => ({ value: t, label: `#${t}` }))} />
      </div>

      {journal.isLoading ? (
        <ListSkeleton rows={4} />
      ) : journal.isError ? (
        <ErrorState error={journal.error} onRetry={() => void journal.refetch()} title="We couldn't load your journal" />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={BookHeart}
          title="Your journal is empty"
          description="Write your first entry — keep it to yourself or share it with your partner."
          action={
            <Button variant="gradient" onClick={() => openEditor(null)}>
              <Plus /> Write an entry
            </Button>
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No entries match"
          description="Try a different search or clear your filters."
          action={
            <Button variant="outline" onClick={() => setFilters(NO_JOURNAL_FILTERS)}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {filtered && <p className="text-sm text-muted-foreground" role="status">{groups.reduce((n, g) => n + g.items.length, 0)} matching entries</p>}
          {groups.map((g) => (
            <section key={g.date} aria-label={formatYmd(g.date, 'MMMM d, yyyy')}>
              <h2 className="mb-2 text-sm font-semibold text-muted-foreground">
                {dayLabel(g.date, today) ? `${dayLabel(g.date, today)} · ` : ''}
                {formatYmd(g.date, 'EEEE, MMMM d, yyyy')}
              </h2>
              <ul className="space-y-3">
                {g.items.map((e) => (
                  <li key={e.id}>
                    <EntryCard entry={e} mine={e.author_id === userId} partnerName={partnerName} onOpen={() => setOpenId(e.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Dialog open={detail !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="max-w-2xl">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.title || formatYmd(detail.entry_date, 'EEEE, MMMM d')}</DialogTitle>
                <DialogDescription>
                  {detail.author_id === userId ? 'Written by you' : `Written by ${partnerName}`} · {formatYmd(detail.entry_date, 'MMMM d, yyyy')}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap items-center gap-2">
                <VisibilityBadge visibility={detail.visibility} />
                <MoodBadge mood={detail.mood} />
                {detail.tags.map((t) => (
                  <Badge key={t} variant="secondary">#{t}</Badge>
                ))}
              </div>
              <p className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed">{detail.body}</p>
              {detail.media.length > 0 && (
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {detail.media.map((m, i) => (
                    <li key={m.id} className="aspect-square overflow-hidden rounded-xl border bg-muted">
                      <SignedMedia media={m} alt={`Photo ${i + 1} from this entry`} />
                    </li>
                  ))}
                </ul>
              )}
              {detail.author_id === userId && (
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => openEditor(detail)}>
                    Edit
                  </Button>
                  <Button variant="destructive" onClick={() => setDeleting(detail)}>
                    Delete
                  </Button>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {editorOpen && <JournalEditorDialog key={editing?.id ?? 'new'} open={editorOpen} onOpenChange={setEditorOpen} entry={editing} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this entry?"
        description="This can't be undone."
        confirmLabel="Delete entry"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}

function FilterSelect({ label, value, onChange, options, allLabel }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; allLabel?: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value="all">{allLabel}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function VisibilityBadge({ visibility }: { visibility: string }) {
  return visibility === 'private' ? (
    <Badge variant="muted" className="gap-1">
      <Lock className="h-3 w-3" aria-hidden /> Private — only you
    </Badge>
  ) : (
    <Badge variant="secondary" className="gap-1">
      <Users className="h-3 w-3" aria-hidden /> Shared
    </Badge>
  )
}

function MoodBadge({ mood }: { mood: string | null }) {
  const meta = moodMeta(mood)
  if (!meta) return null
  return (
    <Badge variant="outline">
      <span aria-hidden>{meta.emoji}</span> {meta.label}
    </Badge>
  )
}

function EntryCard({ entry, mine, partnerName, onOpen }: { entry: JournalEntry; mine: boolean; partnerName: string; onOpen: () => void }) {
  return (
    <Card className="transition-shadow hover:shadow-lg">
      <button type="button" onClick={onOpen} className="block w-full rounded-3xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <VisibilityBadge visibility={entry.visibility} />
          <MoodBadge mood={entry.mood} />
          <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
            {entry.visibility === 'private' && <EyeOff className="h-3 w-3" aria-hidden />}
            {mine ? 'You' : partnerName}
          </span>
        </div>
        {entry.title && <h3 className="font-display text-lg font-semibold">{entry.title}</h3>}
        <p className="break-words text-sm text-muted-foreground">{excerpt(entry.body)}</p>
        {entry.tags.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-x-2 text-xs text-primary">
            {entry.tags.map((t) => (
              <span key={t}>#{t}</span>
            ))}
          </p>
        )}
        {entry.media.length > 0 && <p className="mt-1 text-xs text-muted-foreground">📷 {entry.media.length} photo{entry.media.length > 1 ? 's' : ''}</p>}
      </button>
    </Card>
  )
}
