import { createChatCompletion, type AiConfig, type FetchLike } from './ai-client.ts'
import { AppError } from './errors.ts'
import { runAuthedPost, type BaseDeps } from './handler-base.ts'
import { jsonResponse, readJsonBody } from './http.ts'
import { buildSafetyMediatorResult, parseMediatorOutput, type MediatorResult } from './parsers.ts'
import { buildMediatorMessages } from './prompts.ts'
import { enforceRateLimits, RATE_POLICY } from './rate-limit.ts'
import { detectSafetyConcerns } from './safety.ts'
import { parseMediatorRequest } from './validation.ts'

export interface MediatorSessionRow {
  id: string
  couple_id: string
  status: string
  topic: string
  summary: unknown
  solutions: unknown
}

export interface StatementRow {
  user_id: string
  what_happened: string
  how_felt: string
  what_needed: string | null
}

export interface MediatorDeps extends BaseDeps {
  aiConfig: AiConfig | null
  fetch: FetchLike
  now: () => Date
  getActiveCoupleId: (userId: string) => Promise<string | null>
  /** Service-role reads/writes; statements are hidden from clients until both partners submit. */
  loadSession: (sessionId: string) => Promise<MediatorSessionRow | null>
  loadStatements: (sessionId: string) => Promise<StatementRow[]>
  /** Writes summary/solutions and status='summarized' only while status is still 'collecting'. Returns whether it wrote. */
  saveResult: (sessionId: string, result: MediatorResult) => Promise<boolean>
  checkRateLimit: (userId: string, bucket: string, max: number, windowSeconds: number) => Promise<boolean>
  recordUsage: (userId: string, kind: string) => Promise<void>
}

export const MAX_MEDIATOR_BODY_BYTES = 1024

function stored(session: MediatorSessionRow, cached: boolean, cors: Record<string, string>): Response {
  return jsonResponse(
    200,
    { session_id: session.id, status: session.status, summary: session.summary, solutions: session.solutions ?? [], cached },
    cors,
  )
}

export function handleMediatorRequest(req: Request, deps: MediatorDeps): Promise<Response> {
  return runAuthedPost(req, deps, async ({ req: request, user, cors }) => {
    const { sessionId } = parseMediatorRequest(await readJsonBody(request, MAX_MEDIATOR_BODY_BYTES))

    const coupleId = await deps.getActiveCoupleId(user.id)
    if (!coupleId) throw new AppError('NOT_IN_COUPLE')
    const session = await deps.loadSession(sessionId)
    // Same answer for "missing" and "someone else's" so session ids cannot be probed.
    if (!session || session.couple_id !== coupleId) throw new AppError('NOT_FOUND', 'Session not found.')

    // Idempotent: an existing summary is returned as stored, never regenerated.
    if (session.status !== 'collecting') {
      if (session.summary) return stored(session, true, cors)
      throw new AppError('SESSION_CLOSED')
    }

    const statements = await deps.loadStatements(sessionId)
    const distinct = new Set(statements.map((s) => s.user_id))
    if (distinct.size < 2) throw new AppError('STATEMENTS_PENDING')
    const [a, b] = [...statements].sort((x, y) => x.user_id.localeCompare(y.user_id)).slice(0, 2)
    const nowIso = deps.now().toISOString()

    const safety = detectSafetyConcerns(
      session.topic,
      a.what_happened,
      a.how_felt,
      a.what_needed,
      b.what_happened,
      b.how_felt,
      b.what_needed,
    )

    let result: MediatorResult
    if (safety.flagged) {
      // Static, human-written guidance; no model call and nothing private leaves the database.
      result = buildSafetyMediatorResult(safety.categories, nowIso)
    } else {
      if (!deps.aiConfig) throw new AppError('AI_NOT_CONFIGURED')
      await enforceRateLimits(RATE_POLICY.mediator, (bucket, max, windowSeconds) =>
        deps.checkRateLimit(user.id, bucket, max, windowSeconds),
      )
      await deps.recordUsage(user.id, 'mediator')
      const text = await createChatCompletion({
        config: deps.aiConfig,
        fetch: deps.fetch,
        messages: buildMediatorMessages({
          topic: session.topic,
          partnerA: { what_happened: a.what_happened, how_felt: a.how_felt, what_needed: a.what_needed },
          partnerB: { what_happened: b.what_happened, how_felt: b.how_felt, what_needed: b.what_needed },
        }),
        temperature: 0.4,
        maxTokens: 1800,
      })
      result = parseMediatorOutput(text, [a.user_id, b.user_id], nowIso)
    }

    const written = await deps.saveResult(sessionId, result)
    if (!written) {
      // A concurrent request (or a close) won the race; answer with whatever is stored now.
      const latest = await deps.loadSession(sessionId)
      if (latest?.summary) return stored(latest, true, cors)
      throw new AppError('SESSION_CLOSED')
    }
    return jsonResponse(
      200,
      { session_id: sessionId, status: 'summarized', summary: result.summary, solutions: result.solutions, cached: false },
      cors,
    )
  })
}
