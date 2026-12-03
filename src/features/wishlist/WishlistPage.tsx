import { useMemo, useState } from 'react'
import { Check, ExternalLink, Gift, Pencil, Plus, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/controls'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { useWishlist, useWishlistMutations } from './hooks'
import {
  OCCASIONS,
  filterByOccasion,
  formatPrice,
  itemsForTab,
  occasionMeta,
  priorityMeta,
  sortItems,
  type WishlistClaim,
  type WishlistItem,
  type WishlistSort,
  type WishlistTab,
} from './logic'
import { WishlistFormDialog } from './WishlistFormDialog'

const SORTS: { value: WishlistSort; label: string }[] = [
  { value: 'priority', label: 'Highest priority' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'newest', label: 'Newest first' },
]

export default function WishlistPage() {
  const { userId, partner, couple } = useActiveCouple()
  const { items, claims, query } = useWishlist()
  const mutations = useWishlistMutations()
  const partnerName = partner?.display_name ?? 'Partner'

  const [tab, setTab] = useState<WishlistTab>('mine')
  const [occasion, setOccasion] = useState('all')
  const [sort, setSort] = useState<WishlistSort>('priority')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<WishlistItem | null>(null)
  const [deleting, setDeleting] = useState<WishlistItem | null>(null)

  const visible = useMemo(() => sortItems(filterByOccasion(itemsForTab(items, tab, userId), occasion), sort), [items, tab, userId, occasion, sort])
  const tabTotal = useMemo(() => itemsForTab(items, tab, userId).length, [items, tab, userId])

  function openForm(item: WishlistItem | null) {
    setEditing(item)
    setFormOpen(true)
  }

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action()
      toast.success(success)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function confirmDelete() {
    if (!deleting) return
    await run(() => mutations.remove.mutateAsync(deleting.id), 'Wish removed')
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Wishlist"
        icon={Gift}
        description="Things you'd love — and a quiet way for your partner to know what to get."
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/app/assistant?mode=gift">
                <Sparkles /> Ask the Gift Assistant
              </Link>
            </Button>
            <Button variant="gradient" onClick={() => openForm(null)}>
              <Plus /> Add a wish
            </Button>
          </>
        }
      />

      {couple.surprise_gifts && (
        <p className="mb-4 rounded-2xl bg-accent p-3 text-sm text-accent-foreground">
          🤫 Surprise gifts are on: when {partnerName} claims one of your wishes, you won&apos;t see it — and they won&apos;t see if you claim theirs.
        </p>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v === 'partner' || v === 'shared' ? v : 'mine')}>
        <TabsList aria-label="Wishlist view">
          <TabsTrigger value="mine">Mine</TabsTrigger>
          <TabsTrigger value="partner">{partnerName}&apos;s</TabsTrigger>
          <TabsTrigger value="shared">Shared</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="my-4 grid gap-3 sm:grid-cols-2 lg:max-w-xl">
        <Select value={occasion} onValueChange={setOccasion}>
          <SelectTrigger aria-label="Filter by occasion">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All occasions</SelectItem>
            {OCCASIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.emoji} {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(SORTS.find((s) => s.value === v)?.value ?? 'priority')}>
          <SelectTrigger aria-label="Sort wishes">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {query.isLoading ? (
        <ListSkeleton rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} title="We couldn't load the wishlist" />
      ) : visible.length === 0 ? (
        tabTotal === 0 ? (
          <EmptyState
            icon={Gift}
            title={tab === 'mine' ? 'Nothing on your wishlist yet' : tab === 'partner' ? `${partnerName} hasn't shared any wishes yet` : 'No shared wishes yet'}
            description={tab === 'mine' ? 'Add things you love so your partner always knows what to pick.' : 'Check back soon, or ask the Gift Assistant for ideas.'}
            action={
              tab === 'mine' ? (
                <Button variant="gradient" onClick={() => openForm(null)}>
                  <Plus /> Add a wish
                </Button>
              ) : undefined
            }
          />
        ) : (
          <EmptyState icon={Gift} title="No wishes for that occasion" description="Try another occasion filter." />
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => (
            <li key={item.id}>
              <WishCard
                item={item}
                owned={item.owner_id === userId}
                ownerName={item.owner_id === userId ? 'You' : partnerName}
                claim={claims.get(item.id)}
                userId={userId}
                partnerName={partnerName}
                busy={mutations.claim.isPending || mutations.setStatus.isPending || mutations.unclaim.isPending}
                onEdit={() => openForm(item)}
                onDelete={() => setDeleting(item)}
                onClaim={() => void run(() => mutations.claim.mutateAsync(item.id), "Got it — it's our secret 🤫")}
                onStatus={(status) => void run(() => mutations.setStatus.mutateAsync({ itemId: item.id, status }), status === 'purchased' ? 'Marked as purchased 🎁' : 'Back to planning')}
                onUnclaim={() => void run(() => mutations.unclaim.mutateAsync(item.id), 'Claim removed')}
              />
            </li>
          ))}
        </ul>
      )}

      {formOpen && <WishlistFormDialog key={editing?.id ?? 'new'} open={formOpen} onOpenChange={setFormOpen} item={editing} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Remove this wish?"
        description={<>“{deleting?.name}” will be deleted.</>}
        confirmLabel="Remove"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}

interface CardProps {
  item: WishlistItem
  owned: boolean
  ownerName: string
  claim: WishlistClaim | undefined
  userId: string
  partnerName: string
  busy: boolean
  onEdit: () => void
  onDelete: () => void
  onClaim: () => void
  onStatus: (status: 'planning' | 'purchased') => void
  onUnclaim: () => void
}

function WishCard({ item, owned, ownerName, claim, userId, partnerName, busy, onEdit, onDelete, onClaim, onStatus, onUnclaim }: CardProps) {
  const [imageFailed, setImageFailed] = useState(false)
  const price = formatPrice(item.price, item.currency)
  const occasion = occasionMeta(item.occasion)
  const priority = priorityMeta(item.priority)
  const mine = claim?.claimed_by === userId
  const purchased = claim?.status === 'purchased'

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      {item.image_url && !imageFailed && (
        <img
          src={item.image_url}
          alt={`Photo of ${item.name}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="aspect-[4/3] w-full bg-muted object-cover"
          onError={() => setImageFailed(true)}
        />
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="break-words font-display text-lg font-semibold leading-snug">{item.name}</h3>
          {price && <span className="shrink-0 font-semibold text-primary">{price}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant={item.priority === 3 ? 'default' : 'muted'}>
            <span aria-hidden>{priority.emoji}</span> {priority.label} priority
          </Badge>
          <Badge variant="secondary">
            <span aria-hidden>{occasion.emoji}</span> {occasion.label}
          </Badge>
          {item.visibility === 'private' && <Badge variant="outline">Private</Badge>}
        </div>
        {item.notes && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.notes}</p>}
        {item.link_url && (
          <a href={item.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
            View item <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        <p className="mt-auto pt-1 text-xs text-muted-foreground">Wished by {ownerName}</p>

        {owned ? (
          <>
            {claim && (
              <p className="rounded-xl bg-accent p-2 text-sm" role="status">
                🎁 {partnerName} {purchased ? 'bought this' : 'plans to get this'}
              </p>
            )}
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={onEdit}>
                <Pencil /> Edit
              </Button>
              <Button variant="ghost" size="sm" onClick={onDelete} aria-label={`Delete ${item.name}`}>
                <Trash2 /> Delete
              </Button>
            </div>
          </>
        ) : (
          <div className="space-y-2">
            {!claim && (
              <Button variant="gradient" size="sm" onClick={onClaim} disabled={busy}>
                <Gift /> I&apos;ll get this
              </Button>
            )}
            {claim && mine && (
              <>
                <p className="rounded-xl bg-accent p-2 text-sm" role="status">
                  {purchased ? '✅ You bought this' : '🛍️ You’re getting this'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {purchased ? (
                    <Button variant="outline" size="sm" onClick={() => onStatus('planning')} disabled={busy}>
                      <Undo2 /> Not bought yet
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => onStatus('purchased')} disabled={busy}>
                      <Check /> Mark purchased
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={onUnclaim} disabled={busy}>
                    Unclaim
                  </Button>
                </div>
              </>
            )}
            {claim && !mine && <p className="text-sm text-muted-foreground">Already claimed.</p>}
          </div>
        )}
      </div>
    </Card>
  )
}
