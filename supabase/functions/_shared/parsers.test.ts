import { describe, expect, it } from 'vitest'
import { buildSafetyMediatorResult, extractJson, parseAssistantOutput, parseMediatorOutput, sanitizeOutputText } from './parsers.ts'

const NOW = '2026-01-01T00:00:00.000Z'
const IDS = ['user-a', 'user-b'] as const

const goodMediator = {
  safety_concern: false,
  overview: 'They disagreed about weekend plans.',
  partner_a: { summary: 'Partner A wanted time together.', feelings: ['lonely'], needs: ['quality time'] },
  partner_b: { summary: 'Partner B was exhausted.', feelings: ['tired'], needs: ['rest'] },
  shared_ground: ['Both want a good weekend'],
  solutions: [
    { title: 'Split the weekend', description: 'One planned activity, one rest block.' },
    { title: 'Weekly check-in', description: 'Plan on Thursday.' },
    { title: 'Alternate choices', description: 'Take turns picking.' },
    { title: 'Fourth', description: 'Extra solutions are dropped.' },
  ],
  conversation_prompts: ['What would a perfect Saturday look like?'],
}

describe('extractJson', () => {
  it('parses plain, fenced and prose-wrapped JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 })
    expect(extractJson('Sure! Here you go: {"a":3} Hope that helps')).toEqual({ a: 3 })
  })

  it('throws UPSTREAM_ERROR on malformed or non-object output', () => {
    expect(() => extractJson('not json at all')).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
    expect(() => extractJson('{"a": ')).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
    expect(() => extractJson('42')).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
  })
})

describe('sanitizeOutputText', () => {
  it('caps length, strips markup and control characters, and ignores non-strings', () => {
    expect(sanitizeOutputText('x'.repeat(50), 10)).toHaveLength(10)
    expect(sanitizeOutputText('<script>alert(1)</script>Hello\u0000', 100)).toBe('alert(1)Hello')
    expect(sanitizeOutputText(123, 10)).toBe('')
  })
})

describe('parseAssistantOutput', () => {
  it('keeps valid items, drops invalid ones, caps counts and field lengths', () => {
    const items = [
      { text: 'a'.repeat(5000), tone: 'sweet' },
      { tone: 'missing text' },
      { text: 'two' },
      { text: 'three' },
      { text: 'four (over the cap of 3)' },
    ]
    const out = parseAssistantOutput('what_to_say', JSON.stringify({ items, tips: ['t1', 5, 't2'] }))
    expect(out.items).toHaveLength(3)
    expect(out.items[0].text.length).toBeLessThanOrEqual(600)
    expect(out.items[1]).toEqual({ text: 'two' })
    expect(out.tips).toEqual(['t1', 't2'])
  })

  it('accepts a bare array of items', () => {
    expect(parseAssistantOutput('date_ideas', JSON.stringify([{ title: 'Picnic', description: 'In the park' }])).items).toHaveLength(1)
  })

  it('never fabricates: empty or unusable output is an UPSTREAM_ERROR', () => {
    expect(() => parseAssistantOutput('gift_ideas', '{"items": []}')).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
    expect(() => parseAssistantOutput('gift_ideas', '{"items": [{"title": "No description"}]}')).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
  })

  it('maps a model-raised safety flag to SAFETY_CONCERN with support resources', () => {
    expect(() => parseAssistantOutput('apology', '{"safety_concern": true, "items": []}')).toThrowError(
      expect.objectContaining({ code: 'SAFETY_CONCERN', message: expect.stringContaining('988') }),
    )
  })
})

describe('parseMediatorOutput', () => {
  it('builds the stored summary and exactly three id-tagged solutions', () => {
    const { summary, solutions } = parseMediatorOutput(JSON.stringify(goodMediator), IDS, NOW)
    expect(solutions.map((s) => s.id)).toEqual(['s1', 's2', 's3'])
    expect(summary.perspectives.map((p) => p.user_id)).toEqual(['user-a', 'user-b'])
    expect(summary.safety.flagged).toBe(false)
    expect(summary.disclaimer).toMatch(/not a therapist/i)
    expect(summary.generated_at).toBe(NOW)
  })

  it('requires both perspectives and at least two solutions', () => {
    const noB = { ...goodMediator, partner_b: undefined }
    expect(() => parseMediatorOutput(JSON.stringify(noB), IDS, NOW)).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
    const oneSolution = { ...goodMediator, solutions: goodMediator.solutions.slice(0, 1) }
    expect(() => parseMediatorOutput(JSON.stringify(oneSolution), IDS, NOW)).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
  })

  it('rejects output containing diagnostic or labelling language', () => {
    const labelled = { ...goodMediator, overview: 'Partner B is clearly a narcissist.' }
    expect(() => parseMediatorOutput(JSON.stringify(labelled), IDS, NOW)).toThrowError(expect.objectContaining({ code: 'UPSTREAM_ERROR' }))
  })

  it('replaces everything with static support guidance when the model flags a safety concern', () => {
    const { summary, solutions } = parseMediatorOutput('{"safety_concern": true, "overview": "ignored"}', IDS, NOW)
    expect(solutions).toEqual([])
    expect(summary.safety.flagged).toBe(true)
    expect(summary.overview).not.toContain('ignored')
    expect(summary.safety.resources?.join(' ')).toContain('988')
  })
})

describe('buildSafetyMediatorResult', () => {
  it('has no solutions and carries the categories', () => {
    const r = buildSafetyMediatorResult(['abuse'], NOW)
    expect(r.solutions).toEqual([])
    expect(r.summary.safety.categories).toEqual(['abuse'])
  })
})
