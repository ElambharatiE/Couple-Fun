import { AppError, errorBody, toAppError } from './errors.ts'

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  })
}

export function errorResponse(err: unknown, headers: Record<string, string> = {}): Response {
  const appError = toAppError(err)
  const extra: Record<string, string> = appError.retryAfterSeconds ? { 'Retry-After': String(appError.retryAfterSeconds) } : {}
  return jsonResponse(appError.status, errorBody(appError.code, appError.message), { ...headers, ...extra })
}

/** Extracts the bearer token from the Authorization header. */
export function bearerToken(req: Request): string | null {
  const header = req.headers.get('Authorization') ?? req.headers.get('authorization')
  if (!header) return null
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]{10,4096})$/.exec(header.trim())
  return match ? match[1] : null
}

/** Reads and parses a JSON body, rejecting oversized or malformed payloads. */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE')
  const text = await req.text()
  if (new TextEncoder().encode(text).length > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE')
  if (!text.trim()) throw new AppError('INVALID_INPUT', 'A JSON body is required.')
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new AppError('INVALID_INPUT', 'The request body must be valid JSON.')
  }
}
