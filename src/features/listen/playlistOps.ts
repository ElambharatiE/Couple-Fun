export interface Positioned {
  id: string
  position: number
}

/** Returns a copy with the item at `from` moved to `to` (indices are clamped). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= items.length) return [...items]
  const target = Math.max(0, Math.min(items.length - 1, to))
  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(target, 0, moved)
  return next
}

/** Minimal set of `position` updates needed after reordering (positions become 0..n-1). */
export function positionUpdates(before: readonly Positioned[], after: readonly Positioned[]): Positioned[] {
  const old = new Map(before.map((i) => [i.id, i.position]))
  const updates: Positioned[] = []
  after.forEach((item, index) => {
    if (old.get(item.id) !== index) updates.push({ id: item.id, position: index })
  })
  return updates
}

export function nextPosition(items: readonly Positioned[]): number {
  return items.reduce((max, i) => Math.max(max, i.position), -1) + 1
}

/** The item that follows `currentId` in queue order, or null at the end (no looping). */
export function nextItemId(items: readonly Positioned[], currentId: string | null): string | null {
  if (items.length === 0) return null
  if (!currentId) return items[0].id
  const index = items.findIndex((i) => i.id === currentId)
  if (index === -1) return items[0].id
  return items[index + 1]?.id ?? null
}

export function previousItemId(items: readonly Positioned[], currentId: string | null): string | null {
  const index = items.findIndex((i) => i.id === currentId)
  return index > 0 ? items[index - 1].id : null
}
