import { z } from 'zod'

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'))

export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Use at most 72 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Include at least one letter and one number')

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.]{3,24}$/, '3–24 characters: letters, numbers, dot or underscore')

export const signUpSchema = z
  .object({
    displayName: z.string().trim().min(1, 'Tell us what to call you').max(60, 'Keep it under 60 characters'),
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
    ageConfirmed: z.literal(true, { error: 'You must be at least 13 to use True Lover' }),
    termsAccepted: z.literal(true, { error: 'Please accept the Terms and Privacy Policy' }),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })

export type SignUpValues = z.input<typeof signUpSchema>

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Enter your password') })
export type LoginValues = z.input<typeof loginSchema>

export const forgotSchema = z.object({ email: emailSchema })

export const resetSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })

export const phoneSchema = z.string().trim().regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +14155550123')
export const otpSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code')

/** Rough 0–4 strength score shown while typing a password. */
export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  let score = 0
  if (pw.length >= 8) score++
  if (pw.length >= 12) score++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++
  const labels = ['Too weak', 'Weak', 'Okay', 'Good', 'Strong'] as const
  const s = Math.min(4, score) as 0 | 1 | 2 | 3 | 4
  return { score: s, label: labels[s] }
}
