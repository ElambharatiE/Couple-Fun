import { getSupabase } from '@/lib/supabase'

export interface DbResult<T> {
  data: T | null
  error: { message: string } | null
}

/** Throws the Supabase error or returns the data. Messages are mapped to friendly copy by `errorMessage`. */
export function unwrap<T>(result: DbResult<T>): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

/** Calls a Postgres RPC (all sensitive writes go through these) and unwraps the result. */
export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const res = await getSupabase().rpc(fn, args)
  return unwrap(res as DbResult<T>)
}
