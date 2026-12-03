import type { DbRole, DemoDatabase } from './database'
import { DemoUnsupportedError, postgrestError, statusForCode, toPostgrestError, type PostgrestErrorLike } from './errors'
import type { PostgrestResponse, QueryRunner, ResultMode } from './postgrest'
import { buildQuery, buildRpc, type QuerySpec } from './sqlBuilder'

/** Raised inside a transaction so a mismatching `.single()` rolls back the write, like PostgREST. */
class RowCountError extends Error {
  readonly pgError: PostgrestErrorLike

  constructor(rows: number) {
    super('JSON object requested, multiple (or no) rows returned')
    this.pgError = postgrestError(this.message, 'PGRST116', `The result contains ${rows} rows`)
  }
}

function failure(error: PostgrestErrorLike): PostgrestResponse {
  const status = statusForCode(error.code)
  return { data: null, error, count: null, status, statusText: 'Error' }
}

function applyMode(data: unknown, mode: ResultMode): unknown {
  if (mode === 'many' || !Array.isArray(data)) return data
  if (data.length === 1) return data[0]
  if (data.length === 0 && mode === 'maybeSingle') return null
  throw new RowCountError(data.length)
}

/** Runs PostgREST-style requests as the signed-in user (or `anon`) against the demo database. */
export class QueryExecutor implements QueryRunner {
  constructor(
    private readonly db: () => Promise<DemoDatabase>,
    private readonly currentUserId: () => string | null,
  ) {}

  private role(): DbRole {
    const id = this.currentUserId()
    return id ? { kind: 'user', id } : { kind: 'anon' }
  }

  async run(spec: QuerySpec, mode: ResultMode): Promise<PostgrestResponse> {
    const db = await this.db()
    const primaryKey = spec.action === 'upsert' && !spec.onConflict ? (await db.tableInfo(spec.table)).primaryKey : undefined
    const built = buildQuery(spec, { primaryKey })
    const isRead = spec.action === 'select'
    try {
      const out = await db.run(
        this.role(),
        async (tx) => {
          let data: unknown = null
          if (!spec.head) {
            const rows = await tx.query<{ data: unknown }>(built.text, built.values)
            data = rows[0]?.data ?? null
          }
          let count: number | null = null
          if (built.countText) count = (await tx.query<{ count: number }>(built.countText, built.countValues))[0]?.count ?? 0
          if (spec.head) return { data: null, count }
          if (!isRead && spec.columns === null) return { data: null, count }
          return { data: applyMode(data, mode), count }
        },
        { write: !isRead },
      )
      const status = isRead ? 200 : spec.action === 'insert' || spec.action === 'upsert' ? 201 : spec.columns === null ? 204 : 200
      return { data: out.data, error: null, count: out.count, status, statusText: 'OK' }
    } catch (error) {
      if (error instanceof RowCountError) return failure(error.pgError)
      if (error instanceof DemoUnsupportedError) throw error
      return failure(toPostgrestError(error))
    }
  }

  async rpc(name: string, args: Record<string, unknown>, mode: ResultMode): Promise<PostgrestResponse> {
    const db = await this.db()
    const overloads = await db.functionInfo(name)
    const provided = Object.keys(args)
    const info = overloads.find((o) => provided.every((key) => key in o.params)) ?? overloads[0]
    if (!info) {
      return failure(
        postgrestError(
          `Could not find the function public.${name}(${provided.join(', ')}) in the schema cache`,
          'PGRST202',
          null,
          'If a new function was created in the database with this name and parameters, try reloading the schema cache.',
        ),
      )
    }
    const built = buildRpc(name, args, info.shape, info.params)
    try {
      const data = await db.run(
        this.role(),
        async (tx) => {
          const rows = await tx.query<{ data: unknown }>(built.text, built.values)
          return applyMode(rows[0]?.data ?? null, mode)
        },
        { write: true },
      )
      return { data, error: null, count: null, status: info.shape.isVoid ? 204 : 200, statusText: 'OK' }
    } catch (error) {
      if (error instanceof RowCountError) return failure(error.pgError)
      if (error instanceof DemoUnsupportedError) throw error
      return failure(toPostgrestError(error))
    }
  }
}
