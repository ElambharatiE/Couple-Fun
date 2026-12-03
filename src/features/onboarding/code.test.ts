import { describe, expect, it } from 'vitest'
import { coupleInviteLink, formatCodeInput, parseCoupleCode } from './code'

describe('couple code helpers', () => {
  it('extracts codes from bare text and links, rejecting ambiguous characters', () => {
    expect(parseCoupleCode(' tl-abc234 ')).toBe('TL-ABC234')
    expect(parseCoupleCode('https://app.example.com/onboarding?code=TL-XYZ789')).toBe('TL-XYZ789')
    expect(parseCoupleCode('TL-ABCDE0')).toBeNull()
    expect(parseCoupleCode('hello')).toBeNull()
  })

  it('builds invite links', () => {
    expect(coupleInviteLink('https://x.test/', 'TL-ABC234')).toBe('https://x.test/onboarding?code=TL-ABC234')
  })

  it('formats typing', () => {
    expect(formatCodeInput('abc234')).toBe('TL-ABC234')
    expect(formatCodeInput('tl-abc2345678')).toBe('TL-ABC234')
    expect(formatCodeInput('')).toBe('')
  })
})
