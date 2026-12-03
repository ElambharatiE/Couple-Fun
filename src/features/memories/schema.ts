import { z } from 'zod'
import { isValidYmd } from '@/features/calendar/dates'
import { MEMORY_KINDS } from './kinds'

export const memorySchema = z.object({
  title: z.string().trim().min(1, 'Give this memory a title').max(120, 'Keep the title under 120 characters'),
  memory_date: z.string().refine(isValidYmd, 'Pick a valid date'),
  kind: z.enum(MEMORY_KINDS),
  location: z.string().trim().max(120, 'Keep the location under 120 characters'),
  description: z.string().trim().max(5000, 'Keep the description under 5000 characters'),
  tagged: z.array(z.string()),
})

export type MemoryFormValues = z.infer<typeof memorySchema>
