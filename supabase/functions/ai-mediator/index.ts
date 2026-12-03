// Edge Function: ai-mediator (Love Mediator summary). Thin Deno wiring around ../_shared/mediator-handler.ts.
// Uses the service role to read the statements that clients cannot see until both partners have submitted,
// and to write ai_sessions.summary / solutions / status.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleMediatorRequest, type MediatorDeps } from '../_shared/mediator-handler.ts'
import { readAiConfig } from '../_shared/ai-client.ts'
import { parseAllowedOrigins } from '../_shared/cors.ts'

const env = (name: string): string | undefined => Deno.env.get(name)
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } }

let adminClient: ReturnType<typeof createClient> | null = null
function admin() {
  if (!adminClient) {
    adminClient = createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_SERVICE_ROLE_KEY') ?? '', clientOptions)
  }
  return adminClient
}

function buildDeps(): MediatorDeps {
  return {
    allowedOrigins: parseAllowedOrigins(env('ALLOWED_ORIGINS'), env('APP_URL')),
    aiConfig: readAiConfig(env),
    fetch: (input, init) => fetch(input, init),
    now: () => new Date(),
    async authenticate(token) {
      const anon = createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_ANON_KEY') ?? '', {
        ...clientOptions,
        global: { headers: { Authorization: `Bearer ${token}` } },
      })
      const { data, error } = await anon.auth.getUser(token)
      return error || !data.user ? null : { id: data.user.id }
    },
    async getActiveCoupleId(userId) {
      const member = await admin().from('couple_members').select('couple_id').eq('user_id', userId).is('left_at', null).maybeSingle()
      if (member.error) throw new Error('membership lookup failed')
      if (!member.data) return null
      const couple = await admin().from('couples').select('id').eq('id', member.data.couple_id).eq('status', 'active').maybeSingle()
      if (couple.error) throw new Error('couple lookup failed')
      return couple.data?.id ?? null
    },
    async loadSession(sessionId) {
      const { data, error } = await admin()
        .from('ai_sessions')
        .select('id, couple_id, status, topic, summary, solutions')
        .eq('id', sessionId)
        .maybeSingle()
      if (error) throw new Error('session lookup failed')
      return data
    },
    async loadStatements(sessionId) {
      const { data, error } = await admin()
        .from('ai_session_statements')
        .select('user_id, what_happened, how_felt, what_needed')
        .eq('session_id', sessionId)
      if (error) throw new Error('statement lookup failed')
      return data ?? []
    },
    async saveResult(sessionId, result) {
      // Conditional on status so concurrent or repeated calls can never overwrite an existing summary.
      const { data, error } = await admin()
        .from('ai_sessions')
        .update({ status: 'summarized', summary: result.summary, solutions: result.solutions })
        .eq('id', sessionId)
        .eq('status', 'collecting')
        .select('id')
      if (error) throw new Error('could not save the summary')
      return (data ?? []).length > 0
    },
    async checkRateLimit(userId, bucket, max, windowSeconds) {
      const { data, error } = await admin().rpc('check_rate_limit', {
        p_user: userId,
        p_bucket: bucket,
        p_max: max,
        p_window_seconds: windowSeconds,
      })
      if (error) throw new Error('rate limit check failed')
      return data === true
    },
    async recordUsage(userId, kind) {
      const { error } = await admin().from('ai_usage').insert({ user_id: userId, kind })
      if (error) console.error('ai-mediator: could not record usage')
    },
  }
}

Deno.serve((req: Request) => handleMediatorRequest(req, buildDeps()))
