import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Row } from '@/types/database'
import type { LedgerFilter } from '@/features/points/pointsLogic'

export type PointTransactionRow = Row<'point_transactions'>

export const LEDGER_PAGE_SIZE = 20

export interface LedgerPage {
  rows: PointTransactionRow[]
  hasMore: boolean
}

/** One page of the ledger (newest first). Fetches one extra row to know whether another page exists. */
export async function fetchLedgerPage(coupleId: string, page: number, filter: LedgerFilter, pageSize = LEDGER_PAGE_SIZE): Promise<LedgerPage> {
  let query = getSupabase().from('point_transactions').select('*').eq('couple_id', coupleId)
  if (filter === 'earned') query = query.gt('amount', 0)
  if (filter === 'spent') query = query.lt('amount', 0)
  const from = page * pageSize
  const res = await query.order('created_at', { ascending: false }).range(from, from + pageSize)
  const rows = (unwrap(res) ?? []) as PointTransactionRow[]
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize }
}

export interface StreakSummary {
  current: number
  longest: number
  last_activity_date: string | null
  active_today: boolean
  weekly: number
  monthly: number
  completed_challenges: number
}

export function fetchStreakSummary(): Promise<StreakSummary> {
  return rpc<StreakSummary>('streak_summary')
}
