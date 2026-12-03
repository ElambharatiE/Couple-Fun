import { describe, expect, it, vi } from 'vitest'
import { createChatCompletion, readAiConfig, type AiConfig } from './ai-client.ts'
import { errorBody, toAppError, AppError, ERROR_STATUS } from './errors.ts'

const CONFIG: AiConfig = { apiKey: 'sk-test', baseUrl: 'https://llm.example/v1', model: 'm' }
const messages = [{ role: 'user', content: 'hi' }] as const

function ok(content: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })
}

describe('readAiConfig', () => {
  const env = (vars: Record<string, string>) => (name: string) => vars[name]

  it('returns null without an API key (never guesses)', () => {
    expect(readAiConfig(env({}))).toBeNull()
    expect(readAiConfig(env({ AI_API_KEY: '   ' }))).toBeNull()
  })

  it('applies OpenAI defaults and normalises custom base URLs', () => {
    expect(readAiConfig(env({ AI_API_KEY: 'k' }))).toEqual({ apiKey: 'k', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' })
    expect(readAiConfig(env({ AI_API_KEY: 'k', AI_BASE_URL: 'https://api.groq.com/openai/v1//', AI_MODEL: 'llama' }))).toEqual({
      apiKey: 'k',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama',
    })
  })

  it('rejects insecure or credentialed base URLs but allows plain http on localhost', () => {
    expect(readAiConfig(env({ AI_API_KEY: 'k', AI_BASE_URL: 'http://llm.example/v1' }))).toBeNull()
    expect(readAiConfig(env({ AI_API_KEY: 'k', AI_BASE_URL: 'https://user:pw@llm.example/v1' }))).toBeNull()
    expect(readAiConfig(env({ AI_API_KEY: 'k', AI_BASE_URL: 'garbage' }))).toBeNull()
    expect(readAiConfig(env({ AI_API_KEY: 'k', AI_BASE_URL: 'http://localhost:11434/v1' }))?.baseUrl).toBe('http://localhost:11434/v1')
  })
})

describe('createChatCompletion', () => {
  it('posts an OpenAI-compatible request and returns the assistant text', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok('{"a":1}'))
    const text = await createChatCompletion({ config: CONFIG, fetch: fetchMock, messages: [...messages] })
    expect(text).toBe('{"a":1}')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://llm.example/v1/chat/completions')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test')
    const body = JSON.parse(init.body as string)
    expect(body).toMatchObject({ model: 'm', response_format: { type: 'json_object' } })
  })

  it('retries once without response_format when the provider rejects it', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('bad', { status: 400 })).mockResolvedValueOnce(ok('done'))
    await expect(createChatCompletion({ config: CONFIG, fetch: fetchMock, messages: [...messages] })).resolves.toBe('done')
    expect(JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string).response_format).toBeUndefined()
  })

  it('maps upstream failures to safe error codes without leaking provider bodies', async () => {
    const leak = new Response('secret provider detail sk-test', { status: 500 })
    await expect(createChatCompletion({ config: CONFIG, fetch: vi.fn().mockResolvedValue(leak), messages: [...messages] })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: expect.not.stringContaining('secret'),
    })
    await expect(
      createChatCompletion({ config: CONFIG, fetch: vi.fn().mockResolvedValue(new Response('', { status: 401 })), messages: [...messages] }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
    await expect(
      createChatCompletion({ config: CONFIG, fetch: vi.fn().mockRejectedValue(new TypeError('network')), messages: [...messages] }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })

  it('times out slow providers as UPSTREAM_TIMEOUT', async () => {
    const slow = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })
    await expect(createChatCompletion({ config: CONFIG, fetch: slow, messages: [...messages], timeoutMs: 10 })).rejects.toMatchObject({
      code: 'UPSTREAM_TIMEOUT',
    })
  })

  it('rejects empty or non-JSON provider responses', async () => {
    await expect(createChatCompletion({ config: CONFIG, fetch: vi.fn().mockResolvedValue(ok('  ')), messages: [...messages] })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    })
    await expect(
      createChatCompletion({ config: CONFIG, fetch: vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })), messages: [...messages] }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' })
  })
})

describe('error mapping', () => {
  it('maps codes to HTTP statuses and hides unknown errors', () => {
    expect(ERROR_STATUS.AI_NOT_CONFIGURED).toBe(503)
    expect(ERROR_STATUS.RATE_LIMITED).toBe(429)
    expect(ERROR_STATUS.NOT_IN_COUPLE).toBe(403)
    expect(new AppError('INVALID_INPUT').status).toBe(400)
    const hidden = toAppError(new Error('db password is hunter2'))
    expect(hidden.code).toBe('INTERNAL')
    expect(hidden.message).not.toContain('hunter2')
    expect(errorBody('RATE_LIMITED').error.code).toBe('RATE_LIMITED')
  })
})
