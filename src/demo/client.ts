import type { SupabaseClient } from '@supabase/supabase-js'
import { DemoBackend, type BackendOptions } from './backend'
import { setActiveBackend } from './registry'

/**
 * Supabase client backed by an in-browser Postgres (PGlite) running the project's real migrations.
 * See docs/DEMO_MODE.md.
 */
export function createDemoClient(options?: BackendOptions): SupabaseClient {
  const backend = new DemoBackend(options)
  setActiveBackend(backend)
  return backend.client as unknown as SupabaseClient
}
