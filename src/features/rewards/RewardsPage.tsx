import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, Check, Coins, Gift, HandHeart, Hourglass, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Badge, Card, CardContent, Skeleton } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { EmptyState, ErrorState, PageHeader } from '@/components/common/common'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'
import { celebrate } from '@/lib/celebrate'
import { cn, errorMessage } from '@/lib/utils'
import {
  cancelRedemption,
  completeRedemption,
  createReward,
  deleteReward,
  requestReward,
  respondRedemption,
  updateReward,
  type RedemptionRow,
  type RewardInput,
  type RewardRow,
} from '@/api/rewards'
import { useInvalidateRewards, useRedemptions, useRewards } from './hooks'
import { RewardFormDialog } from './RewardFormDialog'
import { actionFor, canAfford, partitionRedemptions, pointsShort, reservedByPending, rewardFailure, statusInfo } from './rewardLogic'

type Pending =
  | { kind: 'request'; reward: RewardRow }
  | { kind: 'archive'; reward: RewardRow }
  | { kind: 'delete'; reward: RewardRow }
  | { kind: 'accept' | 'decline' | 'fulfil' | 'cancel'; redemption: RedemptionRow }

export default function RewardsPage() {
  const { coupleId, userId, partner } = useActiveCouple()
  const { points } = useCouple()
  const rewards = useRewards()
  const redemptions = useRedemptions()
  const invalidate = useInvalidateRewards()
  const partnerName = partner?.display_name ?? 'your partner'
  const balance = points?.balance ?? 0

  const [pending, setPending] = useState<Pending | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<RewardRow | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const redemptionRows = redemptions.data ?? []
  const { pending: pendingRows, history, needsMe } = partitionRedemptions(redemptionRows, userId)
  const reserved = reservedByPending(pendingRows.filter((r) => r.requested_by === userId))
  const allRewards = rewards.data ?? []
  const active = allRewards.filter((r) => r.is_active)
  const archived = allRewards.filter((r) => !r.is_active)
  const openRequestFor = new Set(pendingRows.filter((r) => r.requested_by === userId).map((r) => r.reward_id))

  async function attempt(fn: () => Promise<void>, success?: string) {
    try {
      await fn()
      invalidate()
      if (success) toast.success(success)
    } catch (e) {
      toast.error(rewardFailure(e, errorMessage))
      invalidate()
    }
  }

  async function confirm() {
    if (!pending) return
    const p = pending
    switch (p.kind) {
      case 'request':
        return attempt(async () => {
          await requestReward(p.reward.id)
        }, `Asked ${partnerName} for “${p.reward.name}” 💌`)
      case 'accept':
        return attempt(async () => {
          await respondRedemption(p.redemption.id, 'accept')
          celebrate('small')
        }, `Accepted — ${p.redemption.points_cost} points spent 💝`)
      case 'decline':
        return attempt(async () => {
          await respondRedemption(p.redemption.id, 'decline')
        }, 'Request declined')
      case 'fulfil':
        return attempt(async () => {
          await completeRedemption(p.redemption.id)
          celebrate('big')
        }, 'Marked as fulfilled 🎉')
      case 'cancel':
        return attempt(async () => {
          await cancelRedemption(p.redemption.id)
        }, 'Request cancelled')
      case 'archive':
        return attempt(async () => {
          await updateReward(p.reward.id, { is_active: false })
        }, 'Reward archived')
      case 'delete':
        return attempt(async () => {
          await deleteReward(p.reward.id)
        }, 'Reward deleted')
    }
  }

  async function save(value: RewardInput) {
    if (editing) await updateReward(editing.id, value)
    else await createReward(coupleId, userId, value)
    invalidate()
    toast.success(editing ? 'Reward updated' : 'Reward created ✨')
  }

  const dialog = describe(pending, partnerName)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Rewards"
        description="Spend your Love Points on sweet things for each other."
        icon={Gift}
        actions={
          <Button
            variant="gradient"
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus aria-hidden /> New reward
          </Button>
        }
      />

      <Card className="animate-fade-in">
        <CardContent className="flex items-center gap-4 p-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-blush to-brand-lavender text-brand-burgundy">
            <Coins className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">Balance</p>
            <p className="text-2xl font-bold tabular-nums">{balance.toLocaleString()} points</p>
          </div>
          {reserved > 0 && <p className="ml-auto max-w-[12rem] text-right text-xs text-muted-foreground">{reserved} points are tied up in your open requests.</p>}
        </CardContent>
      </Card>

      <Tabs defaultValue="shop">
        <TabsList aria-label="Rewards sections" className="w-full sm:w-auto">
          <TabsTrigger value="shop">Shop</TabsTrigger>
          <TabsTrigger value="pending" className="gap-1.5">
            Pending
            {pendingRows.length > 0 && (
              <Badge variant={needsMe > 0 ? 'default' : 'muted'} aria-label={`${pendingRows.length} pending, ${needsMe} waiting on you`}>
                {pendingRows.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="shop" className="space-y-4">
          {rewards.isLoading ? (
            <Grid>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-56 rounded-3xl" />
              ))}
            </Grid>
          ) : rewards.error ? (
            <ErrorState error={rewards.error} onRetry={() => void rewards.refetch()} />
          ) : active.length === 0 ? (
            <EmptyState icon={Gift} title="The shop is empty" description="Create a reward your partner can redeem." />
          ) : (
            <Grid>
              {active.map((r) => (
                <RewardCard
                  key={r.id}
                  reward={r}
                  balance={balance}
                  requested={openRequestFor.has(r.id)}
                  partnerName={partnerName}
                  onRequest={() => setPending({ kind: 'request', reward: r })}
                  onEdit={() => {
                    setEditing(r)
                    setFormOpen(true)
                  }}
                  onArchive={() => setPending({ kind: 'archive', reward: r })}
                  onDelete={() => setPending({ kind: 'delete', reward: r })}
                />
              ))}
            </Grid>
          )}
          {archived.length > 0 && (
            <div className="space-y-3">
              <Button variant="ghost" size="sm" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
                <Archive aria-hidden /> {showArchived ? 'Hide' : 'Show'} archived ({archived.length})
              </Button>
              {showArchived && (
                <ul className="space-y-2">
                  {archived.map((r) => (
                    <li key={r.id}>
                      <Card>
                        <CardContent className="flex items-center gap-3 p-4">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{r.name}</p>
                            <p className="text-xs text-muted-foreground">{r.points_required} points</p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void attempt(async () => void (await updateReward(r.id, { is_active: true })), 'Reward restored')}
                          >
                            <ArchiveRestore aria-hidden /> Restore
                          </Button>
                        </CardContent>
                      </Card>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </TabsContent>

        <TabsContent value="pending" className="space-y-3">
          {redemptions.isLoading ? (
            <Skeleton className="h-28 rounded-3xl" />
          ) : redemptions.error ? (
            <ErrorState error={redemptions.error} onRetry={() => void redemptions.refetch()} />
          ) : pendingRows.length === 0 ? (
            <EmptyState icon={Hourglass} title="Nothing pending" description="Requests waiting for a reply or for fulfilment show up here." />
          ) : (
            <ul className="space-y-3">
              {pendingRows.map((r) => (
                <li key={r.id}>
                  <RedemptionCard
                    row={r}
                    userId={userId}
                    partnerName={partnerName}
                    onAction={(kind) => setPending({ kind, redemption: r })}
                  />
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="history" className="space-y-3">
          {history.length === 0 ? (
            <EmptyState icon={HandHeart} title="No history yet" description="Completed, declined and cancelled requests will appear here." />
          ) : (
            <ul className="space-y-3">
              {history.map((r) => (
                <li key={r.id}>
                  <RedemptionCard row={r} userId={userId} partnerName={partnerName} onAction={() => undefined} />
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => {
          if (!o) setPending(null)
        }}
        title={dialog.title}
        description={dialog.description}
        confirmLabel={dialog.confirmLabel}
        destructive={dialog.destructive}
        onConfirm={confirm}
      />
      <RewardFormDialog open={formOpen} onOpenChange={setFormOpen} reward={editing} onSave={save} />
    </div>
  )
}

function describe(p: Pending | null, partnerName: string): { title: string; description: ReactNode; confirmLabel: string; destructive: boolean } {
  if (!p) return { title: '', description: '', confirmLabel: 'Confirm', destructive: false }
  switch (p.kind) {
    case 'request':
      return {
        title: `Request “${p.reward.name}”?`,
        description: `${partnerName} will be asked to grant this. ${p.reward.points_required} points are only spent if they accept.`,
        confirmLabel: 'Send request',
        destructive: false,
      }
    case 'accept':
      return {
        title: `Accept “${p.redemption.reward_name}”?`,
        description: `Accepting spends ${p.redemption.points_cost} of your shared Love Points right away. You'll then mark it fulfilled once you've delivered.`,
        confirmLabel: `Accept & spend ${p.redemption.points_cost}`,
        destructive: false,
      }
    case 'decline':
      return {
        title: 'Decline this request?',
        description: `“${p.redemption.reward_name}” won't be granted and no points are spent.`,
        confirmLabel: 'Decline',
        destructive: true,
      }
    case 'fulfil':
      return {
        title: 'Mark as fulfilled?',
        description: `Confirm you've delivered “${p.redemption.reward_name}”. Time to celebrate!`,
        confirmLabel: 'Yes, fulfilled',
        destructive: false,
      }
    case 'cancel':
      return {
        title: 'Cancel your request?',
        description: `“${p.redemption.reward_name}” will be withdrawn. No points are spent.`,
        confirmLabel: 'Cancel request',
        destructive: true,
      }
    case 'archive':
      return {
        title: `Archive “${p.reward.name}”?`,
        description: 'It disappears from the shop but you can restore it any time.',
        confirmLabel: 'Archive',
        destructive: false,
      }
    case 'delete':
      return {
        title: `Delete “${p.reward.name}”?`,
        description: 'This permanently removes the reward. Past requests stay in your history.',
        confirmLabel: 'Delete',
        destructive: true,
      }
  }
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
}

interface RewardCardProps {
  reward: RewardRow
  balance: number
  requested: boolean
  partnerName: string
  onRequest: () => void
  onEdit: () => void
  onArchive: () => void
  onDelete: () => void
}

function RewardCard({ reward, balance, requested, partnerName, onRequest, onEdit, onArchive, onDelete }: RewardCardProps) {
  const [imageFailed, setImageFailed] = useState(false)
  const affordable = canAfford(balance, reward.points_required)
  const short = pointsShort(balance, reward.points_required)
  const descId = `reward-${reward.id}-hint`
  return (
    <Card className="flex animate-fade-in flex-col overflow-hidden">
      {reward.image_url && !imageFailed ? (
        <img src={reward.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} className="h-32 w-full object-cover" />
      ) : (
        <div className="flex h-24 items-center justify-center bg-gradient-to-br from-brand-blush/70 to-brand-lavender/60 dark:from-brand-burgundy/40 dark:to-brand-lavender/20" aria-hidden>
          <Gift className="h-10 w-10 text-brand-burgundy/70 dark:text-brand-blush" />
        </div>
      )}
      <CardContent className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold leading-snug">{reward.name}</h3>
          <Badge className="shrink-0 tabular-nums">{reward.points_required} pts</Badge>
        </div>
        {reward.is_default && (
          <Badge variant="secondary" className="w-fit">
            Default
          </Badge>
        )}
        {reward.description && <p className="line-clamp-3 text-sm text-muted-foreground">{reward.description}</p>}
        <div className="mt-auto space-y-2">
          <Button
            variant={affordable && !requested ? 'gradient' : 'outline'}
            className="w-full"
            disabled={!affordable || requested}
            aria-describedby={!affordable || requested ? descId : undefined}
            onClick={onRequest}
          >
            <Gift aria-hidden /> {requested ? 'Requested' : 'Request'}
          </Button>
          {(!affordable || requested) && (
            <p id={descId} className="text-center text-xs text-muted-foreground">
              {requested ? `Waiting for ${partnerName}…` : `You need ${short} more ${short === 1 ? 'point' : 'points'}.`}
            </p>
          )}
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${reward.name}`}>
              <Pencil aria-hidden />
            </Button>
            <Button variant="ghost" size="sm" onClick={onArchive} aria-label={`Archive ${reward.name}`}>
              <Archive aria-hidden />
            </Button>
            {!reward.is_default && (
              <Button variant="ghost" size="sm" className="text-destructive" onClick={onDelete} aria-label={`Delete ${reward.name}`}>
                <Trash2 aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function RedemptionCard({
  row,
  userId,
  partnerName,
  onAction,
}: {
  row: RedemptionRow
  userId: string
  partnerName: string
  onAction: (kind: 'accept' | 'decline' | 'fulfil' | 'cancel') => void
}) {
  const info = statusInfo(row.status)
  const action = actionFor(row, userId)
  const mine = row.requested_by === userId
  const tone = row.status === 'completed' ? 'success' : row.status === 'declined' ? 'destructive' : row.status === 'cancelled' ? 'muted' : 'default'
  return (
    <Card className={cn(action === 'respond' || action === 'fulfil' ? 'border-primary/50 shadow-glow' : '')}>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <span className="text-2xl" aria-hidden>
            {info.emoji}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{row.reward_name}</p>
            <p className="text-sm text-muted-foreground">
              {mine ? 'You asked' : `${partnerName} asked`} · {row.points_cost} points ·{' '}
              {new Date(row.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </p>
          </div>
          <Badge variant={tone}>{info.label}</Badge>
        </div>
        {action === 'respond' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="gradient" className="flex-1" onClick={() => onAction('accept')}>
              <Check aria-hidden /> Accept
            </Button>
            <Button variant="outline" className="flex-1" onClick={() => onAction('decline')}>
              <X aria-hidden /> Decline
            </Button>
          </div>
        )}
        {action === 'cancel' && (
          <Button variant="outline" size="sm" onClick={() => onAction('cancel')}>
            Cancel request
          </Button>
        )}
        {action === 'fulfil' && (
          <Button variant="gradient" className="w-full" onClick={() => onAction('fulfil')}>
            <HandHeart aria-hidden /> Mark as fulfilled
          </Button>
        )}
        {action === 'wait_fulfilment' && <p className="text-sm text-muted-foreground">{partnerName} will mark this fulfilled once they&apos;ve delivered it. 💝</p>}
      </CardContent>
    </Card>
  )
}
