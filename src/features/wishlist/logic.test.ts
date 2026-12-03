import { describe, expect, it } from 'vitest'
import {
  filterByOccasion,
  formatPrice,
  itemsForTab,
  parsePrice,
  readableItems,
  sortItems,
  visibleClaims,
  type WishlistClaim,
  type WishlistItem,
} from './logic'

function item(id: string, extra: Partial<WishlistItem> = {}): WishlistItem {
  return {
    id,
    couple_id: 'c',
    owner_id: 'me',
    name: id,
    image_url: null,
    link_url: null,
    price: null,
    currency: 'USD',
    priority: 2,
    notes: null,
    occasion: 'just_because',
    visibility: 'shared',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...extra,
  }
}

const claim = (item_id: string, claimed_by = 'partner'): WishlistClaim => ({
  item_id,
  couple_id: 'c',
  claimed_by,
  status: 'planning',
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
})

const items = [
  item('my-shared'),
  item('my-private', { visibility: 'private' }),
  item('their-shared', { owner_id: 'partner' }),
  item('their-private', { owner_id: 'partner', visibility: 'private' }),
]

describe('wishlist tabs', () => {
  it("never exposes the partner's private items", () => {
    expect(readableItems(items, 'me').map((i) => i.id)).toEqual(['my-shared', 'my-private', 'their-shared'])
  })

  it('splits items across Mine / Partner / Shared', () => {
    expect(itemsForTab(items, 'mine', 'me').map((i) => i.id)).toEqual(['my-shared', 'my-private'])
    expect(itemsForTab(items, 'partner', 'me').map((i) => i.id)).toEqual(['their-shared'])
    expect(itemsForTab(items, 'shared', 'me').map((i) => i.id)).toEqual(['my-shared', 'their-shared'])
  })
})

describe('surprise protection', () => {
  const claims = [claim('my-shared'), claim('their-shared', 'me')]

  it('hides claims on my own items while surprise gifts are on', () => {
    const map = visibleClaims(claims, items, 'me', true)
    expect([...map.keys()]).toEqual(['their-shared'])
  })

  it('shows claims on my items when surprise gifts are off', () => {
    expect([...visibleClaims(claims, items, 'me', false).keys()].sort()).toEqual(['my-shared', 'their-shared'])
  })

  it('ignores claims for unknown items', () => {
    expect(visibleClaims([claim('ghost')], items, 'me', false).size).toBe(0)
  })
})

describe('sorting and filtering', () => {
  const list = [
    item('cheap', { price: 5, priority: 1 }),
    item('pricey', { price: 500, priority: 3 }),
    item('nothing', { price: null, priority: 3, created_at: '2026-02-01T00:00:00Z' }),
  ]

  it('sorts by priority with newest first on ties', () => {
    expect(sortItems(list, 'priority').map((i) => i.id)).toEqual(['nothing', 'pricey', 'cheap'])
  })

  it('puts unpriced items last for both price orders', () => {
    expect(sortItems(list, 'price_asc').map((i) => i.id)).toEqual(['cheap', 'pricey', 'nothing'])
    expect(sortItems(list, 'price_desc').map((i) => i.id)).toEqual(['pricey', 'cheap', 'nothing'])
  })

  it('filters by occasion', () => {
    const mixed = [item('a', { occasion: 'birthday' }), item('b')]
    expect(filterByOccasion(mixed, 'birthday').map((i) => i.id)).toEqual(['a'])
    expect(filterByOccasion(mixed, 'all')).toHaveLength(2)
  })
})

describe('prices', () => {
  it('parses typed prices', () => {
    expect(parsePrice('1,299.50')).toBe(1299.5)
    expect(parsePrice(' ')).toBeNull()
    expect(parsePrice('-3')).toBeNull()
    expect(parsePrice('abc')).toBeNull()
  })

  it('formats with currency', () => {
    expect(formatPrice(12.5, 'USD')).toBe('$12.50')
    expect(formatPrice(null, 'USD')).toBeNull()
  })
})
