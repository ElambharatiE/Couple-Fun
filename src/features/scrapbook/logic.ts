import type { Row } from '@/types/database'

export type ScrapbookTheme = 'rose' | 'lavender' | 'cream' | 'burgundy'
export type ScrapbookKind = 'photo' | 'quote' | 'message' | 'sticker' | 'drawing' | 'memory'

export const THEMES: Record<ScrapbookTheme, { label: string; paper: string; ink: string; accent: string; card: string }> = {
  rose: { label: 'Rose', paper: '#ffe4ec', ink: '#4a0d2b', accent: '#be185d', card: '#fff8fa' },
  lavender: { label: 'Lavender', paper: '#ede9fe', ink: '#2e1065', accent: '#6d28d9', card: '#faf8ff' },
  cream: { label: 'Cream', paper: '#fdf6e3', ink: '#422006', accent: '#a16207', card: '#fffdf6' },
  burgundy: { label: 'Burgundy', paper: '#5b1030', ink: '#fff1f2', accent: '#fda4af', card: '#7a1a42' },
}

export const THEME_KEYS = Object.keys(THEMES) as ScrapbookTheme[]

export function isTheme(value: string): value is ScrapbookTheme {
  return value in THEMES
}

export function themeOf(value: string) {
  return THEMES[isTheme(value) ? value : 'rose']
}

/** The canvas is always square, so width/height percentages are directly comparable. */
export const ITEM_SIZE: Record<ScrapbookKind, { w: number; h: number }> = {
  photo: { w: 32, h: 32 },
  drawing: { w: 32, h: 32 },
  memory: { w: 34, h: 34 },
  quote: { w: 42, h: 24 },
  message: { w: 42, h: 24 },
  sticker: { w: 14, h: 14 },
}

export const KIND_LABEL: Record<ScrapbookKind, string> = {
  photo: 'Photo',
  drawing: 'Drawing',
  memory: 'Memory',
  quote: 'Quote',
  message: 'Note',
  sticker: 'Sticker',
}

export const STICKERS = ['💗', '💕', '💘', '🌹', '✨', '🌙', '⭐', '🎀', '🧸', '🍓', '☕', '🎈', '🌈', '🦋', '🏝️', '📍', '💌', '🥂', '🎶', '🔥'] as const

const MIN_ROTATION = -45
const MAX_ROTATION = 45

export function isScrapbookKind(value: string): value is ScrapbookKind {
  return value in ITEM_SIZE
}

export function sizeOf(kind: string): { w: number; h: number } {
  return isScrapbookKind(kind) ? ITEM_SIZE[kind] : ITEM_SIZE.photo
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const round1 = (n: number) => Math.round(n * 10) / 10

/** Keeps the whole item inside the canvas (x/y are the top-left corner in percent). */
export function clampPosition(kind: string, x: number, y: number): { x: number; y: number } {
  const { w, h } = sizeOf(kind)
  return { x: round1(clamp(x, 0, 100 - w)), y: round1(clamp(y, 0, 100 - h)) }
}

/** Applies a pointer movement (pixels) to a start position (percent) on a canvas of the given pixel size. */
export function dragPosition(
  kind: string,
  start: { x: number; y: number },
  deltaPx: { dx: number; dy: number },
  canvasPx: { width: number; height: number },
): { x: number; y: number } {
  if (canvasPx.width <= 0 || canvasPx.height <= 0) return clampPosition(kind, start.x, start.y)
  return clampPosition(kind, start.x + (deltaPx.dx / canvasPx.width) * 100, start.y + (deltaPx.dy / canvasPx.height) * 100)
}

export function clampRotation(deg: number): number {
  return Math.round(clamp(deg, MIN_ROTATION, MAX_ROTATION))
}

type Z = Pick<Row<'scrapbook_items'>, 'id' | 'z_index'>

export function frontZ(items: readonly Z[], id: string): number {
  const others = items.filter((i) => i.id !== id)
  return others.length === 0 ? 0 : Math.max(...others.map((i) => i.z_index)) + 1
}

export function backZ(items: readonly Z[], id: string): number {
  const others = items.filter((i) => i.id !== id)
  return others.length === 0 ? 0 : Math.min(...others.map((i) => i.z_index)) - 1
}

/** Paint order: lowest z first, ties broken by creation order so rendering is stable for both partners. */
export function paintOrder<T extends Z & { created_at: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.z_index - b.z_index || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

/** A gentle cascade so new items don't stack exactly on top of each other. */
export function defaultPlacement(kind: string, existingCount: number): { x: number; y: number } {
  const step = existingCount % 7
  return clampPosition(kind, 8 + step * 7, 8 + step * 7)
}

export function nextPosition(pages: readonly { position: number }[]): number {
  return pages.length === 0 ? 0 : Math.max(...pages.map((p) => p.position)) + 1
}

/** Greedy word wrap; `measure` returns the rendered width of a string. Long words are hard-split. */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let rest = word
      while (measure(rest) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1
        while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut--
        if (line) {
          lines.push(line)
          line = ''
        }
        lines.push(rest.slice(0, cut))
        rest = rest.slice(cut)
      }
      const candidate = line ? `${line} ${rest}` : rest
      if (line && measure(candidate) > maxWidth) {
        lines.push(line)
        line = rest
      } else {
        line = candidate
      }
    }
    lines.push(line)
  }
  return lines
}
