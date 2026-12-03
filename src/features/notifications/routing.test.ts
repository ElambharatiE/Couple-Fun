import { describe, expect, it } from 'vitest'
import { dayBucket, filterNotifications, groupByDay, notificationRoute } from './routing'

describe('notificationRoute', () => {
  it('routes each notification type to its page', () => {
    expect(notificationRoute({ type: 'new_message', data: {} })).toBe('/app/chat')
    expect(notificationRoute({ type: 'reward_request', data: { redemption_id: 'x' } })).toBe('/app/rewards')
    expect(notificationRoute({ type: 'achievement', data: { slug: 'first' } })).toBe('/app/achievements')
    expect(notificationRoute({ type: 'ai_agreement', data: {} })).toBe('/app/mediator')
  })

  it('distinguishes calendar reminders from the On this day digest', () => {
    expect(notificationRoute({ type: 'memory_reminder', data: { event_id: 'e1', date: '2026-01-01' } })).toBe('/app/calendar')
    expect(notificationRoute({ type: 'memory_reminder', data: {} })).toBe('/app/memories')
  })

  it('opens the invited game and rejects unsafe slugs', () => {
    expect(notificationRoute({ type: 'game_invitation', data: { session_id: 's', game: 'would-you-rather' } })).toBe('/app/games/would-you-rather')
    expect(notificationRoute({ type: 'game_invitation', data: { game: '../evil' } })).toBe('/app/games')
    expect(notificationRoute({ type: 'game_invitation', data: [] })).toBe('/app/games')
  })

  it('sends mediator invitations to the mediator and other system notices home', () => {
    expect(notificationRoute({ type: 'system', data: { session_id: 's1' } })).toBe('/app/mediator')
    expect(notificationRoute({ type: 'system', data: {} })).toBe('/app')
    expect(notificationRoute({ type: 'something_new', data: null })).toBe('/app')
  })
})

describe('filtering and grouping', () => {
  const now = new Date(2026, 5, 15, 12, 0, 0)
  it('keeps only unread items for the unread filter', () => {
    const list = [{ read_at: null }, { read_at: '2026-06-01T00:00:00Z' }]
    expect(filterNotifications(list, 'unread')).toHaveLength(1)
    expect(filterNotifications(list, 'all')).toHaveLength(2)
  })

  it('buckets by local calendar day', () => {
    expect(dayBucket(new Date(2026, 5, 15, 0, 5).toISOString(), now)).toBe('Today')
    expect(dayBucket(new Date(2026, 5, 14, 23, 55).toISOString(), now)).toBe('Yesterday')
    expect(dayBucket(new Date(2026, 5, 1, 9, 0).toISOString(), now)).toBe('Earlier')
  })

  it('returns groups in display order and skips empty ones', () => {
    const items = [
      { created_at: new Date(2026, 5, 1).toISOString() },
      { created_at: new Date(2026, 5, 15, 8).toISOString() },
    ]
    expect(groupByDay(items, now).map((g) => g.label)).toEqual(['Today', 'Earlier'])
  })
})
