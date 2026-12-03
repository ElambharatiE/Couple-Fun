import { describe, expect, it } from 'vitest'
import { corsHeaders, DEFAULT_DEV_ORIGINS, normalizeOrigin, parseAllowedOrigins, resolveOrigin } from './cors.ts'

describe('parseAllowedOrigins', () => {
  it('defaults to local dev origins plus APP_URL', () => {
    const list = parseAllowedOrigins(undefined, 'https://truelover.app/some/path')
    expect(list).toEqual([...DEFAULT_DEV_ORIGINS, 'https://truelover.app'])
  })

  it('uses the configured list instead of the dev defaults, ignoring junk entries', () => {
    const list = parseAllowedOrigins('https://a.example, not a url, javascript:alert(1), https://b.example/', undefined)
    expect(list).toEqual(['https://a.example', 'https://b.example'])
  })

  it('does not duplicate APP_URL', () => {
    expect(parseAllowedOrigins('https://a.example', 'https://a.example')).toEqual(['https://a.example'])
  })
})

describe('resolveOrigin / corsHeaders', () => {
  const allowed = ['https://truelover.app']

  it('echoes only exactly-allowed origins', () => {
    expect(resolveOrigin('https://truelover.app', allowed)).toBe('https://truelover.app')
    expect(resolveOrigin('https://evil.example', allowed)).toBeNull()
    expect(resolveOrigin('https://truelover.app.evil.example', allowed)).toBeNull()
    expect(resolveOrigin('https://truelover.app/', allowed)).toBeNull()
    expect(resolveOrigin(null, allowed)).toBeNull()
  })

  it('omits Access-Control-Allow-Origin for disallowed origins but always varies on Origin', () => {
    const denied = corsHeaders('https://evil.example', allowed)
    expect(denied['Access-Control-Allow-Origin']).toBeUndefined()
    expect(denied.Vary).toBe('Origin')
    expect(corsHeaders('https://truelover.app', allowed)['Access-Control-Allow-Origin']).toBe('https://truelover.app')
  })

  it('rejects non-http schemes', () => {
    expect(normalizeOrigin('ftp://x.example')).toBeNull()
  })
})
