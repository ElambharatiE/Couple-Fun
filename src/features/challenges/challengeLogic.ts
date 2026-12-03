export const STREAK_MILESTONES = [
  { days: 7, bonus: 10 },
  { days: 30, bonus: 25 },
  { days: 100, bonus: 50 },
] as const

export interface NextMilestone {
  days: number
  bonus: number
  remaining: number
  progress: number
}

/** Next streak bonus to chase (7 / 30 / 100 days), or null once all are behind you. */
export function nextStreakMilestone(current: number): NextMilestone | null {
  const next = STREAK_MILESTONES.find((m) => current < m.days)
  if (!next) return null
  const previous = [...STREAK_MILESTONES].reverse().find((m) => m.days <= current)?.days ?? 0
  const progress = Math.round(((current - previous) / (next.days - previous)) * 100)
  return { days: next.days, bonus: next.bonus, remaining: next.days - current, progress }
}

export interface CompletionLite {
  user_id: string
  note: string | null
  completed_at: string
}

export interface CompletionStatus {
  mine: CompletionLite | null
  partner: CompletionLite | null
  meDone: boolean
  partnerDone: boolean
  bothDone: boolean
  count: number
}

export function completionStatus(completions: CompletionLite[], me: string, partner: string): CompletionStatus {
  const mine = completions.find((c) => c.user_id === me) ?? null
  const theirs = completions.find((c) => c.user_id === partner) ?? null
  return {
    mine,
    partner: theirs,
    meDone: Boolean(mine),
    partnerDone: Boolean(theirs),
    bothDone: Boolean(mine && theirs),
    count: (mine ? 1 : 0) + (theirs ? 1 : 0),
  }
}

export type ChallengePhase = 'open' | 'waiting_partner' | 'partner_waiting_you' | 'both_done'

export function challengePhase(status: CompletionStatus): ChallengePhase {
  if (status.bothDone) return 'both_done'
  if (status.meDone) return 'waiting_partner'
  if (status.partnerDone) return 'partner_waiting_you'
  return 'open'
}

export interface HistoryEntry {
  id: string
  date: string
  title: string
  isSpecial: boolean
  points: number
  mine: boolean
  partner: boolean
  both: boolean
  /** Points were only earned if both partners completed it. */
  earned: number
}

export function buildHistoryEntry(
  daily: { id: string; challenge_date: string },
  challenge: { title: string; is_special: boolean; points: number } | undefined,
  completions: { user_id: string }[],
  me: string,
  partner: string,
): HistoryEntry {
  const mine = completions.some((c) => c.user_id === me)
  const theirs = completions.some((c) => c.user_id === partner)
  const both = mine && theirs
  const points = challenge?.points ?? 10
  return {
    id: daily.id,
    date: daily.challenge_date,
    title: challenge?.title ?? 'Love Challenge',
    isSpecial: challenge?.is_special ?? false,
    points,
    mine,
    partner: theirs,
    both,
    earned: both ? points : 0,
  }
}

export const NOTE_MAX_LENGTH = 1000
