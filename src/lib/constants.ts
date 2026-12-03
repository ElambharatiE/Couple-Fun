export interface LevelInfo {
  level: number
  name: string
  min: number
  next: number | null
  progress: number
}

export const LEVELS = [
  { level: 1, name: 'New Spark', min: 0 },
  { level: 2, name: 'Sweethearts', min: 100 },
  { level: 3, name: 'Soulmates', min: 300 },
  { level: 4, name: 'Inseparable', min: 700 },
  { level: 5, name: 'Forever Together', min: 1500 },
  { level: 6, name: 'True Lovers', min: 3000 },
] as const

/** Mirrors the thresholds in public.couple_level() (lifetime points earned). */
export function levelFromPoints(lifetime: number): LevelInfo {
  let current: (typeof LEVELS)[number] = LEVELS[0]
  for (const l of LEVELS) if (lifetime >= l.min) current = l
  const next = LEVELS.find((l) => l.min > current.min) ?? null
  const progress = next ? Math.round(((lifetime - current.min) / (next.min - current.min)) * 100) : 100
  return { level: current.level, name: current.name, min: current.min, next: next?.min ?? null, progress }
}

export const TIMEZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone')
  } catch {
    return ['UTC']
  }
})()

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export const MOODS = ['😍', '🥰', '😊', '😌', '😔', '😢', '😤', '🥺', '😴', '🤒'] as const
