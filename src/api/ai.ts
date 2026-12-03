import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Json, Row } from '@/types/database'

export type AiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'NOT_IN_COUPLE'
  | 'UNAUTHORIZED'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'STATEMENTS_PENDING'
  | 'SESSION_CLOSED'
  | 'SAFETY_CONCERN'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'UNAVAILABLE'
  | 'NETWORK'
  | 'INTERNAL'

const KNOWN_CODES: readonly AiErrorCode[] = [
  'AI_NOT_CONFIGURED',
  'RATE_LIMITED',
  'NOT_IN_COUPLE',
  'UNAUTHORIZED',
  'INVALID_INPUT',
  'NOT_FOUND',
  'STATEMENTS_PENDING',
  'SESSION_CLOSED',
  'SAFETY_CONCERN',
  'UPSTREAM_ERROR',
  'UPSTREAM_TIMEOUT',
  'INTERNAL',
]

const FALLBACK_MESSAGES: Record<AiErrorCode, string> = {
  AI_NOT_CONFIGURED: 'The AI service is not configured on this server.',
  RATE_LIMITED: 'You have reached the AI usage limit for now. Please try again later.',
  NOT_IN_COUPLE: 'You need an active couple connection to use this feature.',
  UNAUTHORIZED: 'Please sign in again.',
  INVALID_INPUT: 'Some of the details were not valid.',
  NOT_FOUND: 'We could not find that.',
  STATEMENTS_PENDING: 'Both partners need to share their side first.',
  SESSION_CLOSED: 'This session was closed before a summary was created.',
  SAFETY_CONCERN: 'This looks like it needs real support rather than an AI tool.',
  UPSTREAM_ERROR: 'The AI provider could not complete the request. Please try again.',
  UPSTREAM_TIMEOUT: 'The AI provider took too long to answer. Please try again.',
  UNAVAILABLE: 'The AI service is not available right now.',
  NETWORK: 'Could not reach the server. Check your connection and try again.',
  INTERNAL: 'Something went wrong. Please try again.',
}

export class AiError extends Error {
  readonly code: AiErrorCode
  readonly status: number | null
  constructor(code: AiErrorCode, message?: string, status: number | null = null) {
    super(message || FALLBACK_MESSAGES[code])
    this.name = 'AiError'
    this.code = code
    this.status = status
  }
}

export const isAiNotConfigured = (e: unknown): boolean =>
  e instanceof AiError && (e.code === 'AI_NOT_CONFIGURED' || e.code === 'UNAVAILABLE')
export const isRateLimited = (e: unknown): boolean => e instanceof AiError && e.code === 'RATE_LIMITED'

function asCode(value: unknown): AiErrorCode | null {
  return typeof value === 'string' && (KNOWN_CODES as readonly string[]).includes(value) ? (value as AiErrorCode) : null
}

interface ResponseLike {
  status?: number
  json?: () => Promise<unknown>
}

/**
 * Maps whatever `functions.invoke` rejects with onto an `AiError`. The function's JSON envelope
 * (`{ error: { code, message } }`) is read from the response even on non-2xx statuses.
 */
export async function toAiError(error: unknown): Promise<AiError> {
  if (error instanceof AiError) return error
  const name = typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : ''
  const context: unknown = typeof error === 'object' && error !== null && 'context' in error ? (error as { context: unknown }).context : null

  if (name === 'FunctionsFetchError') return new AiError('NETWORK')

  if (typeof context === 'object' && context !== null) {
    const res = context as ResponseLike
    const status = typeof res.status === 'number' ? res.status : null
    let body: unknown
    try {
      body = typeof res.json === 'function' ? await res.json() : null
    } catch {
      body = null
    }
    const envelope = typeof body === 'object' && body !== null && 'error' in body ? (body as { error: unknown }).error : null
    if (typeof envelope === 'object' && envelope !== null) {
      const e = envelope as { code?: unknown; message?: unknown }
      const code = asCode(e.code)
      if (code) return new AiError(code, typeof e.message === 'string' ? e.message : undefined, status)
    }
    // The function isn't deployed (404) or the gateway rejected the call without our envelope.
    if (status === 404 || status === 502 || status === 503) return new AiError('UNAVAILABLE', undefined, status)
    if (status === 401) return new AiError('UNAUTHORIZED', undefined, status)
    if (status === 429) return new AiError('RATE_LIMITED', undefined, status)
    return new AiError('INTERNAL', undefined, status)
  }

  if (name === 'TypeError') return new AiError('NETWORK')
  return new AiError('INTERNAL')
}

type InvokeResult = { data: unknown; error: unknown }
type Invoker = (name: string, body: Record<string, unknown>) => Promise<InvokeResult>

const defaultInvoker: Invoker = (name, body) => getSupabase().functions.invoke(name, { body })

/** Invokes an Edge Function and returns its JSON body, throwing `AiError` on any failure. */
export async function invokeFunction<T>(name: string, body: Record<string, unknown>, invoker: Invoker = defaultInvoker): Promise<T> {
  let result: InvokeResult
  try {
    result = await invoker(name, body)
  } catch (e) {
    throw await toAiError(e)
  }
  if (result.error) throw await toAiError(result.error)
  if (result.data === null || result.data === undefined) throw new AiError('INTERNAL')
  return result.data as T
}

/* ---------------------------------- Assistant ---------------------------------- */

export const ASSISTANT_KINDS = ['what_to_say', 'apology', 'date_ideas', 'gift_ideas', 'conversation_starter', 'surprise'] as const
export type AssistantKind = (typeof ASSISTANT_KINDS)[number]

export interface AssistantResponse {
  kind: AssistantKind
  items: Array<Record<string, string>>
  tips: string[]
  disclaimer: string
}

export function askAssistant(kind: AssistantKind, inputs: Record<string, string>): Promise<AssistantResponse> {
  return invokeFunction<AssistantResponse>('ai-assistant', { kind, inputs })
}

/* ---------------------------------- Mediator ---------------------------------- */

export interface MediatorResponse {
  session_id: string
  status: string
  summary: Json
  solutions: Json
  cached: boolean
}

export function generateMediatorSummary(sessionId: string): Promise<MediatorResponse> {
  return invokeFunction<MediatorResponse>('ai-mediator', { session_id: sessionId })
}

export type AiSession = Row<'ai_sessions'>
export type AiStatement = Row<'ai_session_statements'>
export type AiVote = Row<'ai_solution_votes'>
export type AiAgreement = Row<'ai_agreements'>

export async function fetchMediatorSessions(coupleId: string): Promise<AiSession[]> {
  return unwrap(
    await getSupabase().from('ai_sessions').select('*').eq('couple_id', coupleId).eq('kind', 'mediator').order('created_at', { ascending: false }).limit(50),
  ) as AiSession[]
}

/** RLS: your own statement, or both once two exist. */
export async function fetchStatements(sessionId: string): Promise<AiStatement[]> {
  return unwrap(await getSupabase().from('ai_session_statements').select('*').eq('session_id', sessionId)) as AiStatement[]
}

/** RLS: your own vote, or both once two exist. */
export async function fetchVotes(sessionId: string): Promise<AiVote[]> {
  return unwrap(await getSupabase().from('ai_solution_votes').select('*').eq('session_id', sessionId)) as AiVote[]
}

export async function fetchAgreement(sessionId: string): Promise<AiAgreement | null> {
  return unwrap(await getSupabase().from('ai_agreements').select('*').eq('session_id', sessionId).maybeSingle()) as AiAgreement | null
}

export async function fetchAgreements(coupleId: string): Promise<AiAgreement[]> {
  return unwrap(
    await getSupabase().from('ai_agreements').select('*').eq('couple_id', coupleId).order('agreed_at', { ascending: false }).limit(50),
  ) as AiAgreement[]
}

export function createMediatorSession(topic: string): Promise<AiSession> {
  return rpc<AiSession>('create_mediator_session', { p_topic: topic })
}

export function submitMediatorStatement(sessionId: string, what: string, felt: string, needed: string): Promise<{ both_submitted: boolean }> {
  return rpc<{ both_submitted: boolean }>('submit_mediator_statement', {
    p_session: sessionId,
    p_what: what,
    p_felt: felt,
    p_needed: needed.trim() ? needed : null,
  })
}

export function voteAiSolution(sessionId: string, solutionId: string): Promise<{ agreed: boolean; mismatch: boolean }> {
  return rpc<{ agreed: boolean; mismatch: boolean }>('vote_ai_solution', { p_session: sessionId, p_solution_id: solutionId })
}

export function closeMediatorSession(sessionId: string): Promise<void> {
  return rpc<void>('close_mediator_session', { p_session: sessionId })
}
