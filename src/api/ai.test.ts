import { describe, expect, it } from 'vitest'
import { AiError, invokeFunction, isAiNotConfigured, isRateLimited, toAiError } from './ai'

function httpError(status: number, body: unknown, name = 'FunctionsHttpError') {
  return {
    name,
    message: 'Edge Function returned a non-2xx status code',
    context: { status, json: () => (body === undefined ? Promise.reject(new Error('no json')) : Promise.resolve(body)) },
  }
}

describe('toAiError', () => {
  it('reads the function envelope on non-2xx responses', async () => {
    const e = await toAiError(httpError(503, { error: { code: 'AI_NOT_CONFIGURED', message: 'not set up' } }))
    expect(e.code).toBe('AI_NOT_CONFIGURED')
    expect(e.status).toBe(503)
    expect(e.message).toBe('not set up')
    expect(isAiNotConfigured(e)).toBe(true)
  })

  it('detects rate limiting', async () => {
    const e = await toAiError(httpError(429, { error: { code: 'RATE_LIMITED' } }))
    expect(isRateLimited(e)).toBe(true)
    expect(e.message.length).toBeGreaterThan(0)
  })

  it('falls back on status when there is no envelope', async () => {
    expect((await toAiError(httpError(404, undefined))).code).toBe('UNAVAILABLE')
    expect((await toAiError(httpError(429, {}))).code).toBe('RATE_LIMITED')
    expect((await toAiError(httpError(500, 'oops'))).code).toBe('INTERNAL')
  })

  it('ignores unknown codes and maps network failures', async () => {
    expect((await toAiError(httpError(400, { error: { code: 'WAT', message: 'x' } }))).code).toBe('INTERNAL')
    expect((await toAiError({ name: 'FunctionsFetchError', message: 'fail' })).code).toBe('NETWORK')
    expect((await toAiError(new TypeError('Failed to fetch'))).code).toBe('NETWORK')
  })
})

describe('invokeFunction', () => {
  it('returns data on success', async () => {
    const out = await invokeFunction<{ ok: boolean }>('x', {}, () => Promise.resolve({ data: { ok: true }, error: null }))
    expect(out.ok).toBe(true)
  })

  it('throws AiError mapped from invoke errors', async () => {
    const p = invokeFunction('x', {}, () => Promise.resolve({ data: null, error: httpError(409, { error: { code: 'STATEMENTS_PENDING', message: 'wait' } }) }))
    await expect(p).rejects.toMatchObject({ code: 'STATEMENTS_PENDING' })
    await expect(p).rejects.toBeInstanceOf(AiError)
  })

  it('maps thrown errors and empty bodies', async () => {
    await expect(invokeFunction('x', {}, () => Promise.reject(new TypeError('boom')))).rejects.toMatchObject({ code: 'NETWORK' })
    await expect(invokeFunction('x', {}, () => Promise.resolve({ data: null, error: null }))).rejects.toMatchObject({ code: 'INTERNAL' })
  })
})
