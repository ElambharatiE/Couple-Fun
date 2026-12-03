import { describe, expect, it } from 'vitest'
import { countSubmitted, normalizeStatus, parseSolutions, parseSummary, validateStatement, voteState } from './summary'

describe('parseSummary', () => {
  it('parses the stored shape and drops junk', () => {
    const s = parseSummary({
      version: 1,
      overview: 'Overview',
      perspectives: [
        { user_id: 'a', summary: 'A side', feelings: ['hurt', 3], needs: ['time'] },
        { user_id: 'b' },
        'junk',
      ],
      shared_ground: ['both care', ''],
      conversation_prompts: ['What helps?'],
      disclaimer: 'Not therapy',
      safety: { flagged: false, categories: [] },
      generated_at: '2026-01-01T00:00:00Z',
    })
    expect(s?.perspectives).toHaveLength(1)
    expect(s?.perspectives[0].feelings).toEqual(['hurt'])
    expect(s?.sharedGround).toEqual(['both care'])
    expect(s?.safety.flagged).toBe(false)
  })

  it('returns null for unusable values and keeps flagged safety results', () => {
    expect(parseSummary(null)).toBeNull()
    expect(parseSummary('x')).toBeNull()
    expect(parseSummary({})).toBeNull()
    const flagged = parseSummary({ safety: { flagged: true, message: 'Please reach out', resources: ['988'] } })
    expect(flagged?.safety).toEqual({ flagged: true, message: 'Please reach out', resources: ['988'] })
  })
})

describe('parseSolutions', () => {
  it('keeps only entries with id and title', () => {
    expect(parseSolutions([{ id: 's1', title: 'T', description: 'D' }, { id: 's2' }, null])).toEqual([{ id: 's1', title: 'T', description: 'D' }])
    expect(parseSolutions(null)).toEqual([])
  })
})

describe('voteState', () => {
  it('derives each phase', () => {
    expect(voteState([], 'me')).toEqual({ phase: 'none' })
    expect(voteState([{ user_id: 'me', solution_id: 's1' }], 'me')).toEqual({ phase: 'waiting-partner', mine: 's1' })
    expect(voteState([{ user_id: 'p', solution_id: 's1' }], 'me')).toEqual({ phase: 'partner-voted-first' })
    expect(voteState([{ user_id: 'me', solution_id: 's2' }, { user_id: 'p', solution_id: 's2' }], 'me')).toEqual({ phase: 'agreed', solutionId: 's2' })
    expect(voteState([{ user_id: 'me', solution_id: 's1' }, { user_id: 'p', solution_id: 's3' }], 'me')).toEqual({ phase: 'mismatch', mine: 's1', theirs: 's3' })
  })
})

describe('helpers', () => {
  it('counts distinct submitters and normalises status', () => {
    expect(countSubmitted([{ user_id: 'a' }, { user_id: 'a' }, { user_id: 'b' }])).toBe(2)
    expect(normalizeStatus('agreed')).toBe('agreed')
    expect(normalizeStatus('weird')).toBe('collecting')
  })

  it('validates statements', () => {
    expect(validateStatement({ what: '', felt: '', needed: '' })).toHaveProperty('what')
    expect(validateStatement({ what: 'a', felt: 'b', needed: '' })).toEqual({})
    expect(validateStatement({ what: 'a', felt: 'b'.repeat(1001), needed: '' })).toHaveProperty('felt')
  })
})
