import { useEffect, useId, useRef } from 'react'
import { getSupabase } from '@/lib/supabase'

/**
 * Subscribes to postgres_changes for the given tables (RLS applies, scoped to the couple) and calls
 * `onChange` (debounced) on any insert/update/delete. Each hook instance owns a uniquely named channel.
 */
export function useTableChanges(coupleId: string | null | undefined, tables: readonly string[], onChange: () => void): void {
  const instance = useId()
  const callback = useRef(onChange)
  const tableKey = tables.join(',')

  useEffect(() => {
    callback.current = onChange
  })

  useEffect(() => {
    if (!coupleId) return
    const supabase = getSupabase()
    let timer: ReturnType<typeof setTimeout> | undefined
    const fire = () => {
      clearTimeout(timer)
      timer = setTimeout(() => callback.current(), 200)
    }
    let channel = supabase.channel(`changes:${coupleId}:${tableKey}:${instance}`)
    for (const table of tableKey.split(',')) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `couple_id=eq.${coupleId}` }, fire)
    }
    channel.subscribe()
    return () => {
      clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [coupleId, tableKey, instance])
}
