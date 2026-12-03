import { describe, expect, it } from 'vitest'
import { loginSchema, otpSchema, passwordStrength, phoneSchema, resetSchema, signUpSchema } from './schemas'

const valid = {
  displayName: 'Alex',
  username: 'Alex_01',
  email: ' Alex@Example.com ',
  password: 'sunshine12',
  confirmPassword: 'sunshine12',
  ageConfirmed: true as const,
  termsAccepted: true as const,
}

describe('signUpSchema', () => {
  it('normalizes username and email', () => {
    const parsed = signUpSchema.parse(valid)
    expect(parsed.username).toBe('alex_01')
    expect(parsed.email).toBe('alex@example.com')
  })

  it('rejects weak or mismatched passwords', () => {
    expect(signUpSchema.safeParse({ ...valid, password: 'short1', confirmPassword: 'short1' }).success).toBe(false)
    expect(signUpSchema.safeParse({ ...valid, password: 'onlyletters', confirmPassword: 'onlyletters' }).success).toBe(false)
    const mismatch = signUpSchema.safeParse({ ...valid, confirmPassword: 'different12' })
    expect(mismatch.success).toBe(false)
  })

  it('requires age and terms confirmation and a valid username', () => {
    expect(signUpSchema.safeParse({ ...valid, ageConfirmed: false }).success).toBe(false)
    expect(signUpSchema.safeParse({ ...valid, termsAccepted: false }).success).toBe(false)
    expect(signUpSchema.safeParse({ ...valid, username: 'a b' }).success).toBe(false)
  })
})

describe('other schemas', () => {
  it('validates login, reset, phone and otp', () => {
    expect(loginSchema.safeParse({ email: 'nope', password: 'x' }).success).toBe(false)
    expect(resetSchema.safeParse({ password: 'sunshine12', confirmPassword: 'sunshine13' }).success).toBe(false)
    expect(phoneSchema.safeParse('+14155550123').success).toBe(true)
    expect(phoneSchema.safeParse('4155550123').success).toBe(false)
    expect(otpSchema.safeParse('123456').success).toBe(true)
    expect(otpSchema.safeParse('12345').success).toBe(false)
  })

  it('scores password strength', () => {
    expect(passwordStrength('abc').score).toBe(0)
    expect(passwordStrength('Sunshine12!x').score).toBe(4)
  })
})
