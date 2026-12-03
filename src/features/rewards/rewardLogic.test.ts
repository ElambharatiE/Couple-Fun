import { describe, expect, it } from 'vitest'
import { actionFor, canAfford, parseRewardForm, partitionRedemptions, pointsShort, rewardErrorMessage } from './rewardLogic'

const r = (id: string, requested_by: string, status: string, created_at = '2026-03-01T00:00:00Z') => ({ id, requested_by, status, created_at })

describe('redemption permissions', () => {
  it('follows the RPC rules for who can respond, fulfil and cancel', () => {
    expect(actionFor(r('1', 'me', 'requested'), 'me')).toBe('cancel')
    expect(actionFor(r('1', 'p', 'requested'), 'me')).toBe('respond')
    expect(actionFor(r('1', 'me', 'accepted'), 'me')).toBe('wait_fulfilment')
    // complete_redemption: only the partner of the requester may fulfil.
    expect(actionFor(r('1', 'p', 'accepted'), 'me')).toBe('fulfil')
    for (const status of ['declined', 'completed', 'cancelled']) expect(actionFor(r('1', 'p', status), 'me')).toBe('none')
  })

  it('splits pending vs history (newest first) and counts items needing me', () => {
    const rows = [
      r('a', 'p', 'requested', '2026-03-01T00:00:00Z'),
      r('b', 'me', 'requested', '2026-03-02T00:00:00Z'),
      r('c', 'p', 'accepted', '2026-03-03T00:00:00Z'),
      r('d', 'me', 'completed', '2026-03-04T00:00:00Z'),
      r('e', 'me', 'cancelled', '2026-03-05T00:00:00Z'),
    ]
    const out = partitionRedemptions(rows, 'me')
    expect(out.pending.map((x) => x.id)).toEqual(['c', 'b', 'a'])
    expect(out.history.map((x) => x.id)).toEqual(['e', 'd'])
    expect(out.needsMe).toBe(2)
  })
})

describe('affordability', () => {
  it('reports shortfalls', () => {
    expect(canAfford(50, 50)).toBe(true)
    expect(canAfford(49, 50)).toBe(false)
    expect(pointsShort(30, 50)).toBe(20)
    expect(pointsShort(80, 50)).toBe(0)
  })
})

describe('reward form', () => {
  it('normalizes valid input', () => {
    expect(parseRewardForm({ name: '  Massage ', description: '', points: '40', imageUrl: '' })).toEqual({
      ok: true,
      value: { name: 'Massage', description: null, points_required: 40, image_url: null },
    })
  })

  it('mirrors database constraints', () => {
    const bad = parseRewardForm({ name: '', description: 'x'.repeat(501), points: '0', imageUrl: 'http://x.test/a.png' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(['description', 'image_url', 'name', 'points_required'])
    const nan = parseRewardForm({ name: 'Ok', description: '', points: 'abc', imageUrl: '' })
    expect(nan.ok).toBe(false)
    expect(parseRewardForm({ name: 'Ok', description: '', points: '1.5', imageUrl: '' }).ok).toBe(false)
    expect(parseRewardForm({ name: 'Ok', description: '', points: '100001', imageUrl: '' }).ok).toBe(false)
  })

  it('maps database error codes to friendly copy', () => {
    expect(rewardErrorMessage('insufficient_points')).toMatch(/Not enough/)
    expect(rewardErrorMessage('only_partner_can_complete')).toMatch(/partner/)
    expect(rewardErrorMessage('boom')).toBeNull()
  })
})
