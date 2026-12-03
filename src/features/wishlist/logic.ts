import type { Row } from '@/types/database'

export type WishlistItem = Row<'wishlist_items'>
export type WishlistClaim = Row<'wishlist_item_claims'>

export type WishlistTab = 'mine' | 'partner' | 'shared'

export const OCCASIONS = [
  { value: 'birthday', label: 'Birthday', emoji: '🎂' },
  { value: 'anniversary', label: 'Anniversary', emoji: '💍' },
  { value: 'valentines', label: "Valentine's Day", emoji: '💘' },
  { value: 'christmas', label: 'Christmas', emoji: '🎄' },
  { value: 'just_because', label: 'Just because', emoji: '🎁' },
  { value: 'personal', label: 'Personal', emoji: '✨' },
] as const

export type Occasion = (typeof OCCASIONS)[number]['value']

export const OCCASION_VALUES = OCCASIONS.map((o) => o.value) as [Occasion, ...Occasion[]]

export function occasionMeta(value: string) {
  return OCCASIONS.find((o) => o.value === value) ?? { value, label: value, emoji: '🎁' }
}

/** Database priority: 1 = low, 2 = medium, 3 = high. */
export const PRIORITIES = [
  { value: 3, label: 'High', emoji: '🔥' },
  { value: 2, label: 'Medium', emoji: '⭐' },
  { value: 1, label: 'Low', emoji: '🌱' },
] as const

export function priorityMeta(value: number) {
  return PRIORITIES.find((p) => p.value === value) ?? PRIORITIES[1]
}

export type WishlistSort = 'priority' | 'price_asc' | 'price_desc' | 'newest'

/** Mirrors the wishlist_select policy: your own items, plus the partner's shared ones. */
export function readableItems(items: readonly WishlistItem[], userId: string): WishlistItem[] {
  return items.filter((i) => i.owner_id === userId || i.visibility === 'shared')
}

export function itemsForTab(items: readonly WishlistItem[], tab: WishlistTab, userId: string): WishlistItem[] {
  const readable = readableItems(items, userId)
  switch (tab) {
    case 'mine':
      return readable.filter((i) => i.owner_id === userId)
    case 'partner':
      return readable.filter((i) => i.owner_id !== userId)
    case 'shared':
      return readable.filter((i) => i.visibility === 'shared')
  }
}

export function filterByOccasion<T extends { occasion: string }>(items: readonly T[], occasion: string): T[] {
  return occasion === 'all' ? [...items] : items.filter((i) => i.occasion === occasion)
}

export function sortItems(items: readonly WishlistItem[], sort: WishlistSort): WishlistItem[] {
  const byNewest = (a: WishlistItem, b: WishlistItem) => b.created_at.localeCompare(a.created_at)
  const list = [...items]
  switch (sort) {
    case 'priority':
      return list.sort((a, b) => b.priority - a.priority || byNewest(a, b))
    case 'price_asc':
      return list.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || byNewest(a, b))
    case 'price_desc':
      return list.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity) || byNewest(a, b))
    case 'newest':
      return list.sort(byNewest)
  }
}

/**
 * Claims this user may be shown. The owner of an item must never learn that it was claimed while
 * surprise gifts are on. RLS already withholds those rows; this repeats the rule as a safeguard.
 */
export function visibleClaims(
  claims: readonly WishlistClaim[],
  items: readonly WishlistItem[],
  userId: string,
  surpriseGifts: boolean,
): Map<string, WishlistClaim> {
  const owners = new Map(items.map((i) => [i.id, i.owner_id]))
  const map = new Map<string, WishlistClaim>()
  for (const c of claims) {
    const owner = owners.get(c.item_id)
    if (!owner) continue
    if (owner === userId && surpriseGifts) continue
    map.set(c.item_id, c)
  }
  return map
}

export function formatPrice(price: number | null, currency: string, locale = 'en'): string | null {
  if (price === null || Number.isNaN(price)) return null
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(price)
  } catch {
    return `${price.toFixed(2)} ${currency}`
  }
}

/** Parses a user-typed price ("1,299.50", "  12 ") to a number, or null when empty/invalid. */
export function parsePrice(input: string): number | null {
  const clean = input.replace(/[,\s]/g, '')
  if (clean === '') return null
  const n = Number(clean)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'CHF', 'MXN', 'BRL'] as const
