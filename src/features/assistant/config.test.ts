import { describe, expect, it } from 'vitest'
import { ASSISTANT_TABS, buildInputs, kindFromMode, toCards, validateForm } from './config'

describe('kindFromMode', () => {
  it('maps query modes to tabs', () => {
    expect(kindFromMode('gift')).toBe('gift_ideas')
    expect(kindFromMode('APOLOGY')).toBe('apology')
    expect(kindFromMode('date')).toBe('date_ideas')
    expect(kindFromMode('starter')).toBe('conversation_starter')
    expect(kindFromMode('surprise')).toBe('surprise')
  })
  it('falls back to the first tab', () => {
    expect(kindFromMode(null)).toBe('what_to_say')
    expect(kindFromMode('nope')).toBe('what_to_say')
    expect(kindFromMode('__proto__')).toBe('what_to_say')
  })
})

describe('form helpers', () => {
  it('requires the required fields and enforces caps', () => {
    expect(validateForm('what_to_say', { situation: '  ' })).toHaveProperty('situation')
    expect(validateForm('what_to_say', { situation: 'ok' })).toEqual({})
    expect(validateForm('what_to_say', { situation: 'ok', mood: 'x'.repeat(61) })).toHaveProperty('mood')
  })

  it('builds trimmed inputs with known fields only', () => {
    expect(buildInputs('date_ideas', { location: ' Paris ', budget: '', evil: 'x', mood: 'cozy' })).toEqual({ location: 'Paris', mood: 'cozy' })
  })

  it('has a unique tab per kind', () => {
    expect(new Set(ASSISTANT_TABS.map((t) => t.kind)).size).toBe(6)
  })
})

describe('toCards', () => {
  it('builds message and idea cards and skips empty items', () => {
    const cards = toCards({
      items: [
        { text: ' Hi love ', tone: 'sweet' },
        { title: 'Picnic', description: 'Park picnic', cost: '$', duration: '2h' },
        {},
      ],
    })
    expect(cards).toHaveLength(2)
    expect(cards[0].copyText).toBe('Hi love')
    expect(cards[0].meta).toEqual([{ label: 'Tone', value: 'sweet' }])
    expect(cards[1].copyText).toBe('Picnic\nPark picnic\nCost: $\nTime: 2h')
  })
})
