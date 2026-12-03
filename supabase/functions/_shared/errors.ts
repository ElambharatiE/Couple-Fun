// Shared error codes and the JSON error envelope returned by every Edge Function.
// Pure module: no Deno/Node APIs so it can be unit-tested with vitest.

export type ErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'NOT_IN_COUPLE'
  | 'UNAUTHORIZED'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'STATEMENTS_PENDING'
  | 'SESSION_CLOSED'
  | 'SAFETY_CONCERN'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'INTERNAL'

export const ERROR_STATUS: Record<ErrorCode, number> = {
  AI_NOT_CONFIGURED: 503,
  RATE_LIMITED: 429,
  NOT_IN_COUPLE: 403,
  UNAUTHORIZED: 401,
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  STATEMENTS_PENDING: 409,
  SESSION_CLOSED: 409,
  SAFETY_CONCERN: 422,
  UPSTREAM_ERROR: 502,
  UPSTREAM_TIMEOUT: 504,
  INTERNAL: 500,
}

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  AI_NOT_CONFIGURED: 'The AI service is not configured on this server.',
  RATE_LIMITED: 'You have reached the AI usage limit for now. Please try again later.',
  NOT_IN_COUPLE: 'You need an active couple connection to use this feature.',
  UNAUTHORIZED: 'Please sign in again.',
  INVALID_INPUT: 'The request was not valid.',
  NOT_FOUND: 'We could not find that.',
  METHOD_NOT_ALLOWED: 'Method not allowed.',
  PAYLOAD_TOO_LARGE: 'The request is too large.',
  STATEMENTS_PENDING: 'Both partners need to share their side first.',
  SESSION_CLOSED: 'This session was closed before a summary was created.',
  SAFETY_CONCERN: 'This looks like it needs real support rather than an AI tool.',
  UPSTREAM_ERROR: 'The AI provider could not complete the request. Please try again.',
  UPSTREAM_TIMEOUT: 'The AI provider took too long to answer. Please try again.',
  INTERNAL: 'Something went wrong on our side.',
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly status: number
  /** Optional extra seconds hint for RATE_LIMITED responses. */
  readonly retryAfterSeconds?: number

  constructor(code: ErrorCode, message?: string, retryAfterSeconds?: number) {
    super(message ?? DEFAULT_MESSAGES[code])
    this.name = 'AppError'
    this.code = code
    this.status = ERROR_STATUS[code]
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export interface ErrorBody {
  error: { code: ErrorCode; message: string }
}

export function errorBody(code: ErrorCode, message?: string): ErrorBody {
  return { error: { code, message: message ?? DEFAULT_MESSAGES[code] } }
}

/** Unknown errors are never echoed to the client (they may contain provider or user details). */
export function toAppError(err: unknown): AppError {
  return err instanceof AppError ? err : new AppError('INTERNAL')
}
