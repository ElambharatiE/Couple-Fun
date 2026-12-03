import type { DemoAuth } from './auth'
import type { DemoDatabase } from './database'
import { DemoUnsupportedError, guardUnsupported } from './errors'
import type { DemoStorage } from './storage'

interface FunctionsDeps {
  db: () => Promise<DemoDatabase>
  auth: DemoAuth
  storage: DemoStorage
}

interface InvokeOptions {
  body?: unknown
}

/** Same shape as supabase-js `FunctionsHttpError` (the response is exposed as `context`). */
class DemoFunctionsHttpError extends Error {
  readonly context: Response

  constructor(response: Response) {
    super('Edge Function returned a non-2xx status code')
    this.name = 'FunctionsHttpError'
    this.context = response
  }
}

function failure(status: number, code: string, message: string) {
  const response = new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
  return { data: null, error: new DemoFunctionsHttpError(response) }
}

/**
 * `functions.invoke` for the demo. AI functions are never simulated (they answer exactly like an unconfigured
 * server); `delete-account` really deletes the demo user.
 */
export function createDemoFunctions(deps: FunctionsDeps): object {
  const invoke = async (name: string, options: InvokeOptions = {}) => {
    if (name === 'ai-assistant' || name === 'ai-mediator') {
      return failure(503, 'AI_NOT_CONFIGURED', 'The AI service is not configured on this server.')
    }
    if (name === 'delete-account') {
      const userId = deps.auth.currentUserId()
      if (!userId) return failure(401, 'UNAUTHORIZED', 'You need to be signed in.')
      const body = options.body as { confirm?: unknown } | undefined
      if (body?.confirm !== 'DELETE') return failure(400, 'BAD_REQUEST', 'Confirmation text is missing.')
      const db = await deps.db()
      await deps.storage.purgeOwnedBy(userId)
      await db.run({ kind: 'service' }, (tx) => tx.query(`delete from auth.users where id = $1`, [userId]), { write: true })
      await deps.auth.signOut()
      return { data: { ok: true }, error: null }
    }
    throw new DemoUnsupportedError(`functions.invoke("${name}")`)
  }
  return guardUnsupported({ invoke }, 'functions')
}
