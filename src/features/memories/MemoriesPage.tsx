import { useMemo, useState } from 'react'
import { Calendar, Camera, Edit3, Images, MapPin, Plus, Search, Sparkles, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { Badge, Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { formatYmd } from '@/features/calendar/dates'
import { useAuth } from '@/providers/AuthProvider'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { useMemoryMutations, useMemories, useOnThisDay } from './hooks'
import { KIND_META, MEMORY_KINDS, kindMeta } from './kinds'
import { Lightbox, type LightboxItem } from './Lightbox'
import { filterMemories, groupMemoriesByMonth, hasActiveFilters, memoryYears, NO_FILTERS, type MemoryFilters, type MemoryItem } from './logic'
import { SignedMedia } from './MediaView'
import { MemoryFormDialog } from './MemoryFormDialog'

interface LightboxState {
  items: LightboxItem[]
  index: number
}

export default function MemoriesPage() {
  const { userId, partnerId, partner } = useActiveCouple()
  const { profile } = useAuth()
  const memories = useMemories()
  const onThisDay = useOnThisDay()
  const { remove } = useMemoryMutations(userId)

  const [filters, setFilters] = useState<MemoryFilters>(NO_FILTERS)
  const [editing, setEditing] = useState<MemoryItem | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [deleting, setDeleting] = useState<MemoryItem | null>(null)
  const [lightbox, setLightbox] = useState<LightboxState | null>(null)

  const all = useMemo(() => memories.data ?? [], [memories.data])
  const filtered = useMemo(() => filterMemories(all, filters), [all, filters])
  const groups = useMemo(() => groupMemoriesByMonth(filtered), [filtered])
  const years = useMemo(() => memoryYears(all), [all])
  const galleryItems = useMemo<LightboxItem[]>(
    () => filtered.flatMap((m) => m.media.map((media) => ({ media, caption: m.title, detail: formatYmd(m.memory_date, 'MMMM d, yyyy') }))),
    [filtered],
  )

  const nameOf = (id: string) => (id === userId ? (profile?.display_name ?? 'You') : (partner?.display_name ?? 'Partner'))

  function openForm(memory: MemoryItem | null) {
    setEditing(memory)
    setFormOpen(true)
  }

  function openLightbox(memory: MemoryItem, mediaId: string) {
    const items = memory.media.map((media) => ({ media, caption: memory.title, detail: formatYmd(memory.memory_date, 'MMMM d, yyyy') }))
    setLightbox({ items, index: Math.max(0, memory.media.findIndex((m) => m.id === mediaId)) })
  }

  async function confirmDelete() {
    if (!deleting) return
    try {
      await remove.mutateAsync(deleting.id)
      toast.success('Memory deleted')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Memories"
        icon={Camera}
        description="The moments that made your story — kept safe, just for the two of you."
        actions={
          <Button variant="gradient" onClick={() => openForm(null)}>
            <Plus /> Add memory
          </Button>
        }
      />

      {onThisDay.data.length > 0 && (
        <section aria-labelledby="otd-heading" className="mb-6 rounded-2xl border bg-gradient-to-br from-accent to-secondary p-4 sm:p-5">
          <h2 id="otd-heading" className="flex items-center gap-2 text-lg font-semibold">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden /> On this day
          </h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {onThisDay.data.map(({ memory, yearsAgo }) => (
              <li key={memory.id}>
                <button
                  type="button"
                  onClick={() => (memory.media[0] ? openLightbox(memory, memory.media[0].id) : openForm(memory))}
                  className="flex w-full items-center gap-3 rounded-xl bg-card p-3 text-left shadow-soft transition hover:shadow-md"
                >
                  <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {memory.media[0] ? (
                      <SignedMedia media={memory.media[0]} thumbnail alt="" />
                    ) : (
                      <span className="flex h-full items-center justify-center text-2xl" aria-hidden>
                        {kindMeta(memory.kind).emoji}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{memory.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {yearsAgo === 1 ? '1 year ago' : `${yearsAgo} years ago`} · {formatYmd(memory.memory_date)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Card className="mb-5 grid gap-3 p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Search memories"
            placeholder="Search title, story or place"
            className="pl-10"
            value={filters.query}
            onChange={(e) => setFilters({ ...filters, query: e.target.value })}
          />
        </div>
        <Select value={filters.year} onValueChange={(year) => setFilters({ ...filters, year })}>
          <SelectTrigger aria-label="Filter by year" className="sm:w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All years</SelectItem>
            {years.map((y) => (
              <SelectItem key={y} value={y}>
                {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.kind} onValueChange={(kind) => setFilters({ ...filters, kind })}>
          <SelectTrigger aria-label="Filter by kind" className="sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All kinds</SelectItem>
            {MEMORY_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {KIND_META[k].emoji} {KIND_META[k].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.tagged} onValueChange={(tagged) => setFilters({ ...filters, tagged })}>
          <SelectTrigger aria-label="Filter by tagged person" className="sm:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Anyone</SelectItem>
            <SelectItem value={userId}>{nameOf(userId)}</SelectItem>
            <SelectItem value={partnerId}>{nameOf(partnerId)}</SelectItem>
          </SelectContent>
        </Select>
        {hasActiveFilters(filters) && (
          <Button variant="ghost" size="sm" className="sm:col-span-4 sm:justify-self-start" onClick={() => setFilters(NO_FILTERS)}>
            <X /> Clear filters
          </Button>
        )}
      </Card>

      {memories.isLoading ? (
        <ListSkeleton rows={3} />
      ) : memories.isError ? (
        <ErrorState error={memories.error} onRetry={() => void memories.refetch()} title="We couldn't load your memories" />
      ) : all.length === 0 ? (
        <EmptyState
          icon={Camera}
          title="No memories yet"
          description="Add your first photo, trip or little moment — future you will be grateful."
          action={
            <Button variant="gradient" onClick={() => openForm(null)}>
              <Plus /> Add your first memory
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Nothing matches"
          description="Try a different search or clear the filters."
          action={
            <Button variant="outline" onClick={() => setFilters(NO_FILTERS)}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <Tabs defaultValue="timeline">
          <TabsList aria-label="Memory view">
            <TabsTrigger value="timeline">
              <Calendar className="h-4 w-4" aria-hidden /> Timeline
            </TabsTrigger>
            <TabsTrigger value="gallery">
              <Images className="h-4 w-4" aria-hidden /> Gallery
            </TabsTrigger>
          </TabsList>

          <TabsContent value="timeline">
            <div className="space-y-8">
              {groups.map((g) => (
                <section key={g.key} aria-labelledby={`group-${g.key}`}>
                  <h2 id={`group-${g.key}`} className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    {formatYmd(`${g.key}-01`, 'MMMM yyyy')}
                  </h2>
                  <ul className="space-y-4 border-l-2 border-accent pl-4 sm:pl-6">
                    {g.items.map((m) => (
                      <li key={m.id} className="relative">
                        <span className="absolute -left-[1.4rem] top-5 h-3 w-3 rounded-full bg-primary ring-4 ring-background sm:-left-[2.15rem]" aria-hidden />
                        <MemoryCard
                          memory={m}
                          nameOf={nameOf}
                          canDelete={m.created_by === userId}
                          onOpenMedia={(id) => openLightbox(m, id)}
                          onEdit={() => openForm(m)}
                          onDelete={() => setDeleting(m)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="gallery">
            {galleryItems.length === 0 ? (
              <EmptyState icon={Images} title="No photos or videos here" description="Memories without media don't appear in the gallery." />
            ) : (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                {galleryItems.map((item, i) => (
                  <li key={`${item.media.id}-${i}`}>
                    <button
                      type="button"
                      className="group relative block aspect-square w-full overflow-hidden rounded-xl bg-muted"
                      aria-label={`Open ${item.caption}${item.detail ? `, ${item.detail}` : ''}`}
                      onClick={() => setLightbox({ items: galleryItems, index: i })}
                    >
                      <SignedMedia media={item.media} thumbnail alt={item.caption} className="transition duration-300 group-hover:scale-105" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      )}

      {formOpen && <MemoryFormDialog key={editing?.id ?? 'new'} open={formOpen} onOpenChange={setFormOpen} memory={editing} />}
      <Lightbox
        items={lightbox?.items ?? []}
        index={lightbox?.index ?? null}
        onIndexChange={(index) => setLightbox((s) => (s ? { ...s, index } : s))}
        onClose={() => setLightbox(null)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this memory?"
        description={<>“{deleting?.title}” will be removed for both of you. This can&apos;t be undone.</>}
        confirmLabel="Delete memory"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}

interface CardProps {
  memory: MemoryItem
  nameOf: (id: string) => string
  canDelete: boolean
  onOpenMedia: (mediaId: string) => void
  onEdit: () => void
  onDelete: () => void
}

function MemoryCard({ memory, nameOf, canDelete, onOpenMedia, onEdit, onDelete }: CardProps) {
  const meta = kindMeta(memory.kind)
  const shown = memory.media.slice(0, 4)
  const extra = memory.media.length - shown.length
  return (
    <Card className="animate-fade-in overflow-hidden">
      {shown.length > 0 && (
        <ul className={shown.length === 1 ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-0.5'}>
          {shown.map((media, i) => (
            <li key={media.id} className={shown.length === 1 ? 'aspect-video' : shown.length === 3 && i === 0 ? 'col-span-2 aspect-[2/1]' : 'aspect-square'}>
              <button
                type="button"
                className="relative block h-full w-full"
                aria-label={`Open ${media.kind} ${i + 1} of ${memory.media.length} from ${memory.title}`}
                onClick={() => onOpenMedia(media.id)}
              >
                <SignedMedia media={media} thumbnail alt="" />
                {extra > 0 && i === shown.length - 1 && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-2xl font-semibold text-white">+{extra}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words text-lg font-semibold">{memory.title}</h3>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" aria-hidden /> {formatYmd(memory.memory_date, 'EEE, MMM d, yyyy')}
              </span>
              {memory.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" aria-hidden /> {memory.location}
                </span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="icon" aria-label={`Edit ${memory.title}`} onClick={onEdit}>
              <Edit3 />
            </Button>
            {canDelete && (
              <Button variant="ghost" size="icon" aria-label={`Delete ${memory.title}`} onClick={onDelete}>
                <Trash2 />
              </Button>
            )}
          </div>
        </div>
        {memory.description && <p className="whitespace-pre-wrap break-words text-sm">{memory.description}</p>}
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary">
            {meta.emoji} {meta.label}
          </Badge>
          {memory.tagged_user_ids.map((id) => (
            <Badge key={id} variant="outline">
              With {nameOf(id)}
            </Badge>
          ))}
        </div>
      </div>
    </Card>
  )
}
