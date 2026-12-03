import { z } from 'zod'

export type RedemptionStatus = 'requested' | 'accepted' | 'declined' | 'completed' | 'cancelled'

export interface RedemptionLite {
  id: string
  requested_by: string
  status: string
  created_at: string
}

export const STATUS_LABELS: Record<string, { label: string; emoji: string }> = {
  requested: { label: 'Waiting for a response', emoji: '⏳' },
  accepted: { label: 'Accepted — waiting to be fulfilled', emoji: '💝' },
  declined: { label: 'Declined', emoji: '🙅' },
  completed: { label: 'Fulfilled', emoji: '🎉' },
  cancelled: { label: 'Cancelled', emoji: '↩️' },
}

export function statusInfo(status: string): { label: string; emoji: string } {
  return STATUS_LABELS[status] ?? { label: status, emoji: '•' }
}

export function isPending(status: string): boolean {
  return status === 'requested' || status === 'accepted'
}

/** What the viewer can do with a redemption, following respond/complete/cancel RPC permissions. */
export type RedemptionAction = 'respond' | 'cancel' | 'fulfil' | 'wait_fulfilment' | 'none'

export function actionFor(r: RedemptionLite, me: string): RedemptionAction {
  const mine = r.requested_by === me
  if (r.status === 'requested') return mine ? 'cancel' : 'respond'
  if (r.status === 'accepted') return mine ? 'wait_fulfilment' : 'fulfil'
  return 'none'
}

export function partitionRedemptions<T extends RedemptionLite>(rows: T[], me: string): { pending: T[]; history: T[]; needsMe: number } {
  const byNewest = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const pending = byNewest.filter((r) => isPending(r.status))
  const history = byNewest.filter((r) => !isPending(r.status))
  const needsMe = pending.filter((r) => {
    const action = actionFor(r, me)
    return action === 'respond' || action === 'fulfil'
  }).length
  return { pending, history, needsMe }
}

export function canAfford(balance: number, cost: number): boolean {
  return balance >= cost
}

export function pointsShort(balance: number, cost: number): number {
  return Math.max(0, cost - balance)
}

/** Balance already promised to other pending requests is not reserved by the server, but worth warning about. */
export function reservedByPending(rows: (RedemptionLite & { points_cost: number })[]): number {
  return rows.filter((r) => r.status === 'requested').reduce((sum, r) => sum + r.points_cost, 0)
}

export const rewardFormSchema = z.object({
  name: z.string().trim().min(1, 'Give the reward a name.').max(80, 'Keep the name under 80 characters.'),
  description: z.string().trim().max(500, 'Keep the description under 500 characters.'),
  points_required: z
    .number({ error: 'Enter how many points it costs.' })
    .int('Use whole points.')
    .min(1, 'It must cost at least 1 point.')
    .max(100000, 'That is a lot of points — keep it under 100,000.'),
  image_url: z
    .string()
    .trim()
    .refine((v) => v === '' || /^https:\/\//i.test(v), 'Image links must start with https://'),
})

export type RewardFormValues = z.infer<typeof rewardFormSchema>

export interface RewardFormInput {
  name: string
  description: string
  points: string
  imageUrl: string
}

export type RewardFormResult =
  | { ok: true; value: { name: string; description: string | null; points_required: number; image_url: string | null } }
  | { ok: false; errors: Partial<Record<'name' | 'description' | 'points_required' | 'image_url', string>> }

export function parseRewardForm(input: RewardFormInput): RewardFormResult {
  const trimmed = input.points.trim()
  const pointsNumber = trimmed === '' ? Number.NaN : Number(trimmed)
  const parsed = rewardFormSchema.safeParse({
    name: input.name,
    description: input.description,
    points_required: pointsNumber,
    image_url: input.imageUrl,
  })
  if (!parsed.success) {
    const errors: Partial<Record<'name' | 'description' | 'points_required' | 'image_url', string>> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if ((key === 'name' || key === 'description' || key === 'points_required' || key === 'image_url') && !errors[key]) errors[key] = issue.message
    }
    return { ok: false, errors }
  }
  const v = parsed.data
  return {
    ok: true,
    value: {
      name: v.name,
      description: v.description === '' ? null : v.description,
      points_required: v.points_required,
      image_url: v.image_url === '' ? null : v.image_url,
    },
  }
}

const REWARD_ERRORS: Record<string, string> = {
  insufficient_points: 'Not enough Love Points for that reward yet.',
  already_requested: 'You already have a pending request for this reward.',
  reward_not_found: 'That reward is no longer available.',
  cannot_respond_to_own_request: 'Only your partner can respond to your request.',
  already_responded: 'This request was already answered.',
  only_partner_can_complete: 'Only your partner can mark your reward as fulfilled.',
  not_accepted: 'This reward has not been accepted yet.',
  cannot_cancel: 'This request can no longer be cancelled.',
  redemption_not_found: 'We could not find that request.',
  rate_limited: 'Too many requests. Please wait a bit and try again.',
}

export function rewardErrorMessage(message: string): string | null {
  for (const [code, text] of Object.entries(REWARD_ERRORS)) if (message.includes(code)) return text
  return null
}

/** Friendly text for any thrown value, preferring this feature's own copy over the shared mapper. */
export function rewardFailure(error: unknown, fallback: (e: unknown) => string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return rewardErrorMessage(raw) ?? fallback(error)
}
