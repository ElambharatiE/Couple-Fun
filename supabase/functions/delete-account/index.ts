// Edge Function: delete-account. Thin Deno wiring around ../_shared/delete-account.ts.
// Removes the caller's storage objects, then deletes the auth user (the database cascades through profiles and
// every couple-owned row; a trigger disconnects the partner's couple).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleDeleteAccountRequest, type DeleteAccountDeps } from '../_shared/delete-account.ts'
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

function buildDeps(): DeleteAccountDeps {
  return {
    allowedOrigins: parseAllowedOrigins(env('ALLOWED_ORIGINS'), env('APP_URL')),
    async authenticate(token) {
      const anon = createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_ANON_KEY') ?? '', {
        ...clientOptions,
        global: { headers: { Authorization: `Bearer ${token}` } },
      })
      const { data, error } = await anon.auth.getUser(token)
      return error || !data.user ? null : { id: data.user.id }
    },
    async listMemberships(userId) {
      const mine = await admin().from('couple_members').select('couple_id').eq('user_id', userId)
      if (mine.error) throw new Error('membership lookup failed')
      const ids = [...new Set((mine.data ?? []).map((row: { couple_id: string }) => row.couple_id))]
      if (ids.length === 0) return []
      const couples = await admin().from('couples').select('id, status').in('id', ids)
      if (couples.error) throw new Error('couple lookup failed')
      const others = await admin()
        .from('couple_members')
        .select('couple_id')
        .in('couple_id', ids)
        .is('left_at', null)
        .neq('user_id', userId)
      if (others.error) throw new Error('member lookup failed')
      const otherCounts = new Map<string, number>()
      for (const row of (others.data ?? []) as Array<{ couple_id: string }>) {
        otherCounts.set(row.couple_id, (otherCounts.get(row.couple_id) ?? 0) + 1)
      }
      return ((couples.data ?? []) as Array<{ id: string; status: string }>).map((c) => ({
        coupleId: c.id,
        coupleStatus: c.status,
        otherLiveMembers: otherCounts.get(c.id) ?? 0,
      }))
    },
    async listStorage(bucket, prefix, offset, limit) {
      const { data, error } = await admin()
        .storage.from(bucket)
        .list(prefix, { limit, offset, sortBy: { column: 'name', order: 'asc' } })
      if (error) throw new Error('storage list failed')
      // Folders come back without an id.
      return (data ?? []).map((entry: { name: string; id: string | null }) => ({ name: entry.name, isFolder: entry.id === null }))
    },
    async removeStorage(bucket, paths) {
      const { error } = await admin().storage.from(bucket).remove(paths)
      if (error) throw new Error('storage remove failed')
    },
    async deleteUser(userId) {
      const { error } = await admin().auth.admin.deleteUser(userId)
      if (error) throw new Error('user deletion failed')
    },
    async releaseCouples(coupleIds) {
      const { error } = await admin()
        .from('couple_members')
        .update({ left_at: new Date().toISOString() })
        .in('couple_id', coupleIds)
        .is('left_at', null)
      if (error) throw new Error('could not release partner membership')
    },
  }
}

Deno.serve((req: Request) => handleDeleteAccountRequest(req, buildDeps()))
