import { useEffect } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { getSupabase } from '@/lib/supabase'

let channelCounter = 0

/**
 * Subscribes to postgres_changes of couple-scoped tables (RLS applies) and invalidates the given
 * query keys on any change. Each call owns a uniquely named channel so several components can mount it.
 */
export function useCoupleTableSync(coupleId: string, name: string, tables: readonly string[], keys: readonly QueryKey[]): void {
  const queryClient = useQueryClient()
  const tableKey = tables.join(',')
  const keyString = JSON.stringify(keys)

  useEffect(() => {
    const supabase = getSupabase()
    const channel = supabase.channel(`${name}:${coupleId}:${++channelCounter}`)
    const invalidate = () => {
      for (const key of JSON.parse(keyString) as QueryKey[]) void queryClient.invalidateQueries({ queryKey: key })
    }
    for (const table of tableKey.split(',')) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `couple_id=eq.${coupleId}` }, invalidate)
    }
    channel.subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [coupleId, name, tableKey, keyString, queryClient])
}
