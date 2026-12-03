import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env, isSupabaseConfigured } from './env'

let client: SupabaseClient | null = null

export type BackendMode = 'live' | 'demo' | 'unconfigured'

export function backendMode(): BackendMode {
  if (env.demoMode) return 'demo'
  return isSupabaseConfigured ? 'live' : 'unconfigured'
}

/** Must be awaited once before the app renders. Demo mode lazily loads the in-memory mock backend. */
export async function initBackend(): Promise<void> {
  if (client) return
  if (env.demoMode) {
    const { createDemoClient } = await import('@/demo/client')
    client = createDemoClient()
    return
  }
  if (isSupabaseConfigured) {
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      realtime: { params: { eventsPerSecond: 20 } },
    })
  }
}

/** Single access point for the Supabase client. All data access lives in src/api/*. */
export function getSupabase(): SupabaseClient {
  if (!client) throw new Error('Backend is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  return client
}

export function hasBackend(): boolean {
  return client !== null
}
