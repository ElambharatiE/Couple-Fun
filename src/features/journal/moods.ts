/**
 * The DB stores mood as one of these words (CHECK constraint), while `MOODS` in @/lib/constants is a
 * plain list of emoji. This maps the stored word to its emoji and label.
 */
export const JOURNAL_MOODS = [
  { value: 'happy', emoji: '😊', label: 'Happy' },
  { value: 'loved', emoji: '🥰', label: 'Loved' },
  { value: 'grateful', emoji: '🙏', label: 'Grateful' },
  { value: 'excited', emoji: '😍', label: 'Excited' },
  { value: 'calm', emoji: '😌', label: 'Calm' },
  { value: 'sad', emoji: '😢', label: 'Sad' },
  { value: 'anxious', emoji: '🥺', label: 'Anxious' },
  { value: 'angry', emoji: '😤', label: 'Angry' },
  { value: 'tired', emoji: '😴', label: 'Tired' },
] as const

export type JournalMood = (typeof JOURNAL_MOODS)[number]['value']

export const MOOD_VALUES = JOURNAL_MOODS.map((m) => m.value) as [JournalMood, ...JournalMood[]]

export function moodMeta(value: string | null | undefined) {
  return JOURNAL_MOODS.find((m) => m.value === value) ?? null
}
