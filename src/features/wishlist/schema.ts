import { z } from 'zod'
import { CURRENCIES, OCCASION_VALUES, parsePrice } from './logic'

const optionalUrl = (protocols: RegExp, message: string) =>
  z
    .string()
    .trim()
    .max(2000, 'That link is too long')
    .refine((v) => v === '' || (protocols.test(v) && URL.canParse(v)), message)

export const wishlistSchema = z.object({
  name: z.string().trim().min(1, 'Give the item a name').max(120, 'Keep the name under 120 characters'),
  image_url: optionalUrl(/^https:\/\//i, 'Image links must start with https://'),
  link_url: optionalUrl(/^https?:\/\//i, 'Links must start with http:// or https://'),
  price: z.string().refine((v) => v.trim() === '' || parsePrice(v) !== null, 'Enter a price like 49.99'),
  currency: z.enum(CURRENCIES),
  priority: z.enum(['1', '2', '3']),
  notes: z.string().trim().max(500, 'Notes can be up to 500 characters'),
  occasion: z.enum(OCCASION_VALUES),
  visibility: z.enum(['shared', 'private']),
})

export type WishlistFormValues = z.infer<typeof wishlistSchema>
