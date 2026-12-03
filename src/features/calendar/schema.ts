import { z } from 'zod'
import { MEMORY_KINDS } from '@/features/memories/kinds'
import { isValidYmd } from './dates'

/** `relationship_start` is reserved for the system event created from the couple's details. */
export const EVENT_KINDS = MEMORY_KINDS.filter((k) => k !== 'relationship_start')

export const eventSchema = z.object({
  title: z.string().trim().min(1, 'Give the event a title').max(120, 'Keep the title under 120 characters'),
  event_date: z.string().refine(isValidYmd, 'Pick a valid date'),
  kind: z.enum(MEMORY_KINDS),
  location: z.string().trim().max(120, 'Keep the location under 120 characters'),
  description: z.string().trim().max(1000, 'Keep the notes under 1000 characters'),
  recurs_yearly: z.boolean(),
  remind_days_before: z.string().refine((v) => /^\d{1,2}$/.test(v.trim()) && Number(v) <= 60, 'Enter a number from 0 to 60'),
})

export type EventFormValues = z.infer<typeof eventSchema>
