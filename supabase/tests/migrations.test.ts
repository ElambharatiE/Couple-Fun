import { describe, expect, it } from 'vitest'
import { createDatabase } from './harness'

describe('migrations', () => {
  it('apply cleanly to an empty database', async () => {
    const db = await createDatabase()
    const res = await db.query<{ n: number }>(`select count(*)::int as n from public.challenges`)
    expect(res.rows[0].n).toBeGreaterThan(20)
  }, 60_000)
})
