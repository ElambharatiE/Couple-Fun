/** Ledger presentation helpers. Reasons mirror the CHECK constraint on point_transactions.reason. */

export interface ReasonInfo {
  label: string
  emoji: string
}

export const REASON_INFO: Record<string, ReasonInfo> = {
  daily_challenge: { label: 'Daily Love Challenge', emoji: '💌' },
  special_challenge: { label: 'Special Sunday Challenge', emoji: '🌟' },
  game: { label: 'Couple game', emoji: '🎮' },
  quiz: { label: 'Couple quiz', emoji: '🧠' },
  memory: { label: 'Memory saved', emoji: '📸' },
  journal: { label: 'Journal entry', emoji: '📓' },
  mediator_agreement: { label: 'Love Mediator agreement', emoji: '🕊️' },
  reward_redemption: { label: 'Reward redeemed', emoji: '🎁' },
  streak_bonus: { label: 'Streak bonus', emoji: '🔥' },
  achievement: { label: 'Achievement unlocked', emoji: '🏆' },
}

export function reasonInfo(reason: string): ReasonInfo {
  const known = REASON_INFO[reason]
  if (known) return known
  const pretty = reason.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
  return { label: pretty || 'Love Points', emoji: '💗' }
}

export type LedgerFilter = 'all' | 'earned' | 'spent'
export const LEDGER_FILTERS: { value: LedgerFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'earned', label: 'Earned' },
  { value: 'spent', label: 'Spent' },
]

export interface LedgerRow {
  id: string
  amount: number
  reason: string
  created_at: string
}

export function matchesFilter(amount: number, filter: LedgerFilter): boolean {
  if (filter === 'earned') return amount > 0
  if (filter === 'spent') return amount < 0
  return true
}

export function filterLedger<T extends { amount: number }>(rows: T[], filter: LedgerFilter): T[] {
  return rows.filter((r) => matchesFilter(r.amount, filter))
}

export function formatSigned(amount: number): string {
  return `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${new Intl.NumberFormat('en').format(Math.abs(amount))}`
}

export interface LedgerTotals {
  earned: number
  spent: number
}

export function totalsOf(rows: { amount: number }[]): LedgerTotals {
  return rows.reduce(
    (acc, r) => (r.amount > 0 ? { ...acc, earned: acc.earned + r.amount } : { ...acc, spent: acc.spent + Math.abs(r.amount) }),
    { earned: 0, spent: 0 },
  )
}

/** Level progress text such as "120 / 300 — 180 to Soulmates". */
export function levelProgressText(lifetime: number, next: { name: string; min: number } | null): string {
  if (!next) return 'Top level reached — True Lovers! 👑'
  return `${lifetime} / ${next.min} — ${Math.max(0, next.min - lifetime)} to ${next.name}`
}

export interface EarnWay {
  emoji: string
  title: string
  points: string
  detail: string
}

/** Real award rules from the database (award_points callers). Keep in sync with the SQL. */
export const WAYS_TO_EARN: EarnWay[] = [
  { emoji: '💌', title: 'Daily Love Challenge', points: '+10', detail: 'Awarded once BOTH of you complete the day’s challenge.' },
  { emoji: '🌟', title: 'Special Sunday Challenge', points: '+25', detail: 'Sundays bring a special challenge worth more — again, you both need to finish it.' },
  { emoji: '🎮', title: 'Couple games', points: '+10', detail: 'Finish a game together. Up to 3 rewarded games per day, so play for fun, not for farming.' },
  { emoji: '🧠', title: 'Quiz-style games', points: '+10 to +20', detail: 'In answer-and-guess games every correct guess adds +2 (up to +10).' },
  { emoji: '📸', title: 'Saving memories', points: '+10', detail: 'The first 3 memories you save each day earn points.' },
  { emoji: '🕊️', title: 'Love Mediator agreement', points: '+25', detail: 'Reach an agreement with the Love Mediator.' },
  { emoji: '🔥', title: 'Streak bonuses', points: '+10 / +25 / +50', detail: 'At 7, 30 and 100 day streaks. One missed day never breaks your streak.' },
]

export const SPENDING_NOTE = 'Points are spent when your partner accepts a reward request — never when you just ask.'
