import { describe, expect, it } from 'vitest'
import { AppError } from './errors.ts'
import { enforceRateLimits, RATE_POLICY } from './rate-limit.ts'
import { detectSafetyConcerns } from './safety.ts'
import { parseAssistantRequest, parseDeleteAccountRequest, parseMediatorRequest } from './validation.ts'

function codeOf(fn: () => unknown): string {
  try {
    fn()
  } catch (err) {
    return err instanceof AppError ? err.code : 'OTHER'
  }
  return 'NONE'
}

describe('parseAssistantRequest', () => {
  it('accepts valid input, trims it and strips control characters', () => {
    const req = parseAssistantRequest({ kind: 'what_to_say', inputs: { situation: '  Missed our call\u0000  ', tone: 'sweet', ignored: 'x' } })
    expect(req).toEqual({ kind: 'what_to_say', inputs: { situation: 'Missed our call', tone: 'sweet' } })
  })

  it('requires required fields and rejects unknown kinds, wrong types, bad enums and oversize text', () => {
    expect(codeOf(() => parseAssistantRequest({ kind: 'what_to_say', inputs: {} }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseAssistantRequest({ kind: 'hack', inputs: {} }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseAssistantRequest({ kind: 'apology', inputs: { what_happened: 42 } }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseAssistantRequest({ kind: 'date_ideas', inputs: { budget: 'lavish' } }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseAssistantRequest({ kind: 'apology', inputs: { what_happened: 'x'.repeat(601) } }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseAssistantRequest('nope'))).toBe('INVALID_INPUT')
  })

  it('allows kinds without required fields to have no inputs at all', () => {
    expect(parseAssistantRequest({ kind: 'date_ideas' })).toEqual({ kind: 'date_ideas', inputs: {} })
  })
})

describe('other request parsers', () => {
  it('validates mediator session ids', () => {
    expect(parseMediatorRequest({ session_id: '3F2504E0-4F89-41D3-9A0C-0305E82C3301' }).sessionId).toBe('3f2504e0-4f89-41d3-9a0c-0305e82c3301')
    expect(codeOf(() => parseMediatorRequest({ session_id: "1' or 1=1" }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseMediatorRequest({}))).toBe('INVALID_INPUT')
  })

  it('requires the literal DELETE confirmation', () => {
    expect(codeOf(() => parseDeleteAccountRequest({ confirm: 'DELETE' }))).toBe('NONE')
    expect(codeOf(() => parseDeleteAccountRequest({ confirm: 'delete' }))).toBe('INVALID_INPUT')
    expect(codeOf(() => parseDeleteAccountRequest(null))).toBe('INVALID_INPUT')
  })
})

describe('detectSafetyConcerns', () => {
  it('flags self-harm, abuse and violence language', () => {
    expect(detectSafetyConcerns('I want to die').categories).toContain('self_harm')
    expect(detectSafetyConcerns('he hit me last night').categories).toContain('abuse')
    expect(detectSafetyConcerns("I'm scared of my husband").categories).toContain('abuse')
    expect(detectSafetyConcerns('I will kill him').categories).toContain('violence')
  })

  it('does not flag everyday relationship friction or idioms', () => {
    for (const text of ['she beat me at chess', 'it hit me that I forgot our date', "I'm dying to see you", 'He forgot the dishes again and I felt ignored']) {
      expect(detectSafetyConcerns(text).flagged).toBe(false)
    }
  })
})

describe('enforceRateLimits', () => {
  it('stops at the first exhausted bucket and reports RATE_LIMITED', async () => {
    const seen: string[] = []
    const check = async (bucket: string) => {
      seen.push(bucket)
      return bucket !== 'ai_assistant_day'
    }
    await expect(enforceRateLimits(RATE_POLICY.assistant, check)).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 })
    expect(seen).toEqual(['ai_assistant', 'ai_assistant_day'])
  })

  it('resolves when every bucket has quota and passes the configured limits through', async () => {
    const calls: Array<[string, number, number]> = []
    await enforceRateLimits(RATE_POLICY.mediator, async (b, max, win) => {
      calls.push([b, max, win])
      return true
    })
    expect(calls).toEqual(RATE_POLICY.mediator.map((r) => [r.bucket, r.max, r.windowSeconds]))
  })
})
