// Edge Function: ai-assistant (Romantic Assistant). Thin Deno wiring around ../_shared/assistant-handler.ts.
// Secrets come only from the environment: AI_API_KEY, AI_BASE_URL, AI_MODEL, SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY, ALLOWED_ORIGINS, APP_URL.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleAssistantRequest, type AssistantDeps } from '../_shared/assistant-handler.ts'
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

function buildDeps(): AssistantDeps {
  return {
    allowedOrigins: parseAllowedOrigins(env('ALLOWED_ORIGINS'), env('APP_URL')),
    aiConfig: readAiConfig(env),
    fetch: (input, init) => fetch(input, init),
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
      const { error } = await admin().from('ai_usage').insert({ user_id: userId, kind: `assistant:${kind}` })
      if (error) console.error('ai-assistant: could not record usage')
    },
  }
}

Deno.serve((req: Request) => handleAssistantRequest(req, buildDeps()))
