// Shared request pipeline: CORS preflight, method check, bearer-token authentication and uniform error responses.

import { corsHeaders } from './cors.ts'
import { AppError } from './errors.ts'
import { bearerToken, errorResponse } from './http.ts'

export interface AuthedUser {
  id: string
}

export interface BaseDeps {
  allowedOrigins: readonly string[]
  /** Validates the caller's JWT (e.g. supabase.auth.getUser(token)); null when invalid or expired. */
  authenticate: (token: string) => Promise<AuthedUser | null>
}

export interface HandlerContext {
  req: Request
  user: AuthedUser
  cors: Record<string, string>
}

export async function runAuthedPost(
  req: Request,
  deps: BaseDeps,
  handle: (ctx: HandlerContext) => Promise<Response>,
): Promise<Response> {
  const cors = corsHeaders(req.headers.get('Origin'), deps.allowedOrigins)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  try {
    if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED')
    const token = bearerToken(req)
    if (!token) throw new AppError('UNAUTHORIZED')
    const user = await deps.authenticate(token)
    if (!user) throw new AppError('UNAUTHORIZED')
    const response = await handle({ req, user, cors })
    return response
  } catch (err) {
    // Only the error code is logged: messages and bodies can contain private user text.
    if (!(err instanceof AppError)) console.error('edge function failure', err instanceof Error ? err.name : 'unknown')
    return errorResponse(err, cors)
  }
}
