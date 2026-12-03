export const MEMORY_KINDS = [
  'first_meeting',
  'first_date',
  'first_kiss',
  'relationship_start',
  'anniversary',
  'birthday',
  'trip',
  'special',
  'custom',
] as const

export type MemoryKind = (typeof MEMORY_KINDS)[number]

interface KindMeta {
  label: string
  emoji: string
}

/** Memories and calendar events share the same CHECK-constrained set of kinds. */
export const KIND_META: Record<MemoryKind, KindMeta> = {
  first_meeting: { label: 'First meeting', emoji: '👋' },
  first_date: { label: 'First date', emoji: '🌹' },
  first_kiss: { label: 'First kiss', emoji: '💋' },
  relationship_start: { label: 'Relationship start', emoji: '💞' },
  anniversary: { label: 'Anniversary', emoji: '💍' },
  birthday: { label: 'Birthday', emoji: '🎂' },
  trip: { label: 'Trip', emoji: '✈️' },
  special: { label: 'Special moment', emoji: '✨' },
  custom: { label: 'Other', emoji: '💗' },
}

export function isMemoryKind(value: string): value is MemoryKind {
  return (MEMORY_KINDS as readonly string[]).includes(value)
}

export function kindMeta(kind: string): KindMeta {
  return isMemoryKind(kind) ? KIND_META[kind] : KIND_META.custom
}
