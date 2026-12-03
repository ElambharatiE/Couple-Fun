import { describe, expect, it } from 'vitest'
import { buildHistoryEntry, challengePhase, completionStatus, nextStreakMilestone } from './challengeLogic'

const comp = (user_id: string) => ({ user_id, note: null, completed_at: '2026-03-10T10:00:00Z' })

describe('challenge completion status', () => {
  it('walks through the phases of a day', () => {
    expect(challengePhase(completionStatus([], 'me', 'p'))).toBe('open')
    expect(challengePhase(completionStatus([comp('p')], 'me', 'p'))).toBe('partner_waiting_you')
    expect(challengePhase(completionStatus([comp('me')], 'me', 'p'))).toBe('waiting_partner')
    const both = completionStatus([comp('me'), comp('p')], 'me', 'p')
    expect(challengePhase(both)).toBe('both_done')
    expect(both.count).toBe(2)
  })
})

describe('streak milestones', () => {
  it('points at the next bonus with progress toward it', () => {
    expect(nextStreakMilestone(0)).toEqual({ days: 7, bonus: 10, remaining: 7, progress: 0 })
    expect(nextStreakMilestone(5)).toMatchObject({ days: 7, remaining: 2 })
    expect(nextStreakMilestone(7)).toMatchObject({ days: 30, bonus: 25, remaining: 23, progress: 0 })
    expect(nextStreakMilestone(65)).toMatchObject({ days: 100, bonus: 50, remaining: 35 })
    expect(nextStreakMilestone(100)).toBeNull()
  })
})

describe('history entries', () => {
  it('awards points only when both completed', () => {
    const daily = { id: 'd1', challenge_date: '2026-03-08' }
    const special = { title: 'Letter', is_special: true, points: 25 }
    expect(buildHistoryEntry(daily, special, [{ user_id: 'me' }], 'me', 'p')).toMatchObject({ both: false, earned: 0, mine: true, partner: false })
    expect(buildHistoryEntry(daily, special, [{ user_id: 'me' }, { user_id: 'p' }], 'me', 'p')).toMatchObject({ both: true, earned: 25, isSpecial: true })
  })
})
