import { z } from 'zod'
import { isValidYmd } from '@/features/calendar/dates'
import { MAX_TAG_LENGTH, MAX_TAGS, parseTags } from './logic'
import { MOOD_VALUES } from './moods'

export const journalSchema = z.object({
  title: z.string().trim().max(120, 'Keep the title under 120 characters'),
  body: z.string().trim().min(1, 'Write something first').max(10000, 'Entries can be up to 10,000 characters'),
  mood: z.enum([...MOOD_VALUES, '']),
  entry_date: z.string().refine(isValidYmd, 'Pick a valid date'),
  tags: z.string().refine((v) => parseTags(v).length <= MAX_TAGS, `Use at most ${MAX_TAGS} tags`).refine(
    (v) => parseTags(v).every((t) => t.length <= MAX_TAG_LENGTH),
    `Keep each tag under ${MAX_TAG_LENGTH} characters`,
  ),
  visibility: z.enum(['private', 'shared']),
})

export type JournalFormValues = z.infer<typeof journalSchema>
