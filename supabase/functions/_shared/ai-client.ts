import { AppError } from './errors.ts'

export const DEFAULT_AI_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_AI_MODEL = 'gpt-4o-mini'

export interface AiConfig {
  apiKey: string
  baseUrl: string
  model: string
}

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

/**
 * Reads AI provider settings. Returns null when the key is missing or the base URL is unusable, so callers answer
 * AI_NOT_CONFIGURED instead of guessing. Plain http is only accepted for localhost (e.g. a local Ollama server).
 */
export function readAiConfig(env: (name: string) => string | undefined): AiConfig | null {
  const apiKey = (env('AI_API_KEY') ?? '').trim()
  if (!apiKey) return null
  const rawBase = (env('AI_BASE_URL') ?? '').trim() || DEFAULT_AI_BASE_URL
  let url: URL
  try {
    url = new URL(rawBase)
  } catch {
    return null
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && isLocalHost(url.hostname))
  if (!secure || url.username || url.password) return null
  const baseUrl = `${url.origin}${url.pathname}`.replace(/\/+$/, '')
  const model = (env('AI_MODEL') ?? '').trim() || DEFAULT_AI_MODEL
  return { apiKey, baseUrl, model }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatRequest {
  config: AiConfig
  fetch: FetchLike
  messages: ChatMessage[]
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
  /** Ask for a JSON object (OpenAI `response_format`). Retried without it if the provider rejects the parameter. */
  jsonMode?: boolean
}

interface ChatCompletionBody {
  choices?: Array<{ message?: { content?: unknown } }>
}

async function post(req: ChatRequest, withJsonMode: boolean): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 45_000)
  try {
    return await req.fetch(`${req.config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${req.config.apiKey}` },
      body: JSON.stringify({
        model: req.config.model,
        messages: req.messages,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.maxTokens ?? 1200,
        ...(withJsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new AppError('UPSTREAM_TIMEOUT')
    throw new AppError('UPSTREAM_ERROR')
  } finally {
    clearTimeout(timer)
  }
}

/** Calls any OpenAI-compatible `/chat/completions` endpoint and returns the assistant text. */
export async function createChatCompletion(req: ChatRequest): Promise<string> {
  const jsonMode = req.jsonMode ?? true
  let res = await post(req, jsonMode)
  if (jsonMode && (res.status === 400 || res.status === 422)) res = await post(req, false)

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new AppError('UPSTREAM_ERROR', 'The AI provider rejected the server credentials.')
    }
    if (res.status === 429) throw new AppError('UPSTREAM_ERROR', 'The AI provider is busy. Please try again shortly.')
    throw new AppError('UPSTREAM_ERROR')
  }

  let body: ChatCompletionBody
  try {
    body = (await res.json()) as ChatCompletionBody
  } catch {
    throw new AppError('UPSTREAM_ERROR', 'The AI provider returned an unreadable response.')
  }
  const content = body.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new AppError('UPSTREAM_ERROR', 'The AI provider returned an empty response.')
  }
  return content
}
