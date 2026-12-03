import { describe, expect, it } from 'vitest'
import { backZ, clampPosition, clampRotation, defaultPlacement, dragPosition, frontZ, paintOrder, sizeOf, themeOf, wrapLines } from './logic'

describe('position clamping', () => {
  it('keeps whole items inside the canvas', () => {
    const { w, h } = sizeOf('photo')
    expect(clampPosition('photo', -10, -5)).toEqual({ x: 0, y: 0 })
    expect(clampPosition('photo', 99, 99)).toEqual({ x: 100 - w, y: 100 - h })
    expect(clampPosition('photo', 25.04, 40)).toEqual({ x: 25, y: 40 })
  })

  it('falls back to a photo-sized box for unknown kinds', () => {
    expect(sizeOf('mystery')).toEqual(sizeOf('photo'))
  })

  it('converts pointer movement to percent of the canvas', () => {
    const canvas = { width: 400, height: 400 }
    expect(dragPosition('sticker', { x: 10, y: 10 }, { dx: 40, dy: -20 }, canvas)).toEqual({ x: 20, y: 5 })
    expect(dragPosition('sticker', { x: 10, y: 10 }, { dx: 9999, dy: 9999 }, canvas)).toEqual({ x: 86, y: 86 })
    expect(dragPosition('sticker', { x: 10, y: 10 }, { dx: 5, dy: 5 }, { width: 0, height: 0 })).toEqual({ x: 10, y: 10 })
  })

  it('limits rotation to the stored range', () => {
    expect(clampRotation(90)).toBe(45)
    expect(clampRotation(-90)).toBe(-45)
    expect(clampRotation(12.4)).toBe(12)
  })

  it('cascades new items', () => {
    expect(defaultPlacement('sticker', 0)).not.toEqual(defaultPlacement('sticker', 1))
    expect(defaultPlacement('sticker', 7)).toEqual(defaultPlacement('sticker', 0))
  })
})

describe('stacking', () => {
  const items = [
    { id: 'a', z_index: 0, created_at: '2026-01-01' },
    { id: 'b', z_index: 3, created_at: '2026-01-02' },
    { id: 'c', z_index: 3, created_at: '2026-01-01' },
  ]

  it('finds z-indexes in front of and behind the others', () => {
    expect(frontZ(items, 'a')).toBe(4)
    expect(frontZ(items, 'b')).toBe(4)
    expect(backZ(items, 'b')).toBe(-1)
    expect(frontZ([items[0]], 'a')).toBe(0)
  })

  it('paints in a stable order', () => {
    expect(paintOrder(items).map((i) => i.id)).toEqual(['a', 'c', 'b'])
  })
})

describe('text wrapping and themes', () => {
  const measure = (s: string) => s.length * 10

  it('wraps at word boundaries and keeps blank lines', () => {
    expect(wrapLines('hello big world', 100, measure)).toEqual(['hello big', 'world'])
    expect(wrapLines('a\n\nb', 100, measure)).toEqual(['a', '', 'b'])
  })

  it('hard-splits words that are too long', () => {
    expect(wrapLines('abcdefghij', 50, measure)).toEqual(['abcde', 'fghij'])
  })

  it('defaults unknown themes to rose', () => {
    expect(themeOf('nope')).toBe(themeOf('rose'))
  })
})
