/** Progress hints for achievements, derived from the same rules as evaluate_achievements() in the SQL. */

export interface AchievementStats {
  connected: boolean
  memories: number
  trips: number
  drawings: number
  gamesCompleted: number
  longestStreak: number
  fulfilledRewards: number
  mediatorAgreements: number
}

export const EMPTY_STATS: AchievementStats = {
  connected: true,
  memories: 0,
  trips: 0,
  drawings: 0,
  gamesCompleted: 0,
  longestStreak: 0,
  fulfilledRewards: 0,
  mediatorAgreements: 0,
}

export interface AchievementProgress {
  current: number
  target: number
  percent: number
  /** e.g. "2 of 3 games" */
  label: string
}

interface Rule {
  target: number
  unit: string
  value: (s: AchievementStats) => number
}

const RULES: Record<string, Rule> = {
  first_connection: { target: 1, unit: 'connection', value: (s) => (s.connected ? 1 : 0) },
  first_memory: { target: 1, unit: 'memory', value: (s) => s.memories },
  game_night: { target: 3, unit: 'games', value: (s) => s.gamesCompleted },
  streak_7: { target: 7, unit: 'days', value: (s) => s.longestStreak },
  streak_30: { target: 30, unit: 'days', value: (s) => s.longestStreak },
  creative_couple: { target: 3, unit: 'drawings', value: (s) => s.drawings },
  memory_makers: { target: 10, unit: 'memories', value: (s) => s.memories },
  generous_partner: { target: 1, unit: 'reward fulfilled', value: (s) => s.fulfilledRewards },
  conflict_solvers: { target: 1, unit: 'agreement', value: (s) => s.mediatorAgreements },
  adventure_couple: { target: 3, unit: 'trips', value: (s) => s.trips },
}

/** Returns null for achievements whose requirement we cannot measure (new catalog entries). */
export function achievementProgress(slug: string, stats: AchievementStats): AchievementProgress | null {
  const rule = RULES[slug]
  if (!rule) return null
  const current = Math.min(rule.value(stats), rule.target)
  return {
    current,
    target: rule.target,
    percent: Math.round((current / rule.target) * 100),
    label: `${current} of ${rule.target} ${rule.unit}`,
  }
}

/** Only celebrate unlocks that happened after the page was opened (never on initial load). */
export function isFreshUnlock(unlockedAt: string, pageOpenedAt: number, seen: ReadonlySet<string>, slug: string): boolean {
  if (seen.has(slug)) return false
  const t = Date.parse(unlockedAt)
  return Number.isFinite(t) && t >= pageOpenedAt - 2000
}

export interface AchievementLike {
  slug: string
  sort_order: number
}

export function splitAchievements<T extends AchievementLike>(all: T[], unlocked: ReadonlyMap<string, string>): { unlocked: T[]; locked: T[] } {
  const sorted = [...all].sort((a, b) => a.sort_order - b.sort_order)
  return { unlocked: sorted.filter((a) => unlocked.has(a.slug)), locked: sorted.filter((a) => !unlocked.has(a.slug)) }
}
