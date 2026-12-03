import { DemoUnsupportedError, guardUnsupported, type PostgrestErrorLike } from './errors'
import {
  isKnownOperator,
  parseLogicTree,
  type CountMode,
  type FilterNode,
  type QueryAction,
  type QuerySpec,
} from './sqlBuilder'

export interface PostgrestResponse {
  data: unknown
  error: PostgrestErrorLike | null
  count: number | null
  status: number
  statusText: string
}

export type ResultMode = 'many' | 'single' | 'maybeSingle'

/** Executes built requests against the demo database. Implemented in queryExecutor.ts. */
export interface QueryRunner {
  run(spec: QuerySpec, mode: ResultMode): Promise<PostgrestResponse>
  rpc(name: string, args: Record<string, unknown>, mode: ResultMode): Promise<PostgrestResponse>
}

interface SelectOptions {
  count?: CountMode
  head?: boolean
}

interface OrderOptions {
  ascending?: boolean
  nullsFirst?: boolean
  foreignTable?: string
  referencedTable?: string
}

const MUTATIONS: readonly QueryAction[] = ['insert', 'update', 'upsert', 'delete']

class ThrownPostgrestError extends Error {
  readonly details: string | null
  readonly hint: string | null
  readonly code: string

  constructor(error: PostgrestErrorLike) {
    super(error.message)
    this.name = 'PostgrestError'
    this.details = error.details
    this.hint = error.hint
    this.code = error.code
  }
}

/** Shared promise-like behaviour of builders: `await builder` executes the request. */
abstract class Thenable implements PromiseLike<PostgrestResponse> {
  protected mode: ResultMode = 'many'
  protected shouldThrow = false

  protected abstract execute(): Promise<PostgrestResponse>

  then<R1 = PostgrestResponse, R2 = never>(
    onfulfilled?: ((value: PostgrestResponse) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    const run = this.execute().then((res) => {
      if (this.shouldThrow && res.error) throw new ThrownPostgrestError(res.error)
      return res
    })
    return run.then(onfulfilled, onrejected)
  }

  single(): this {
    this.mode = 'single'
    return this
  }

  maybeSingle(): this {
    this.mode = 'maybeSingle'
    return this
  }

  throwOnError(): this {
    this.shouldThrow = true
    return this
  }

  abortSignal(): this {
    return this
  }

  returns(): this {
    return this
  }

  overrideTypes(): this {
    return this
  }
}

export class DemoQueryBuilder extends Thenable {
  private readonly spec: QuerySpec

  constructor(
    private readonly runner: QueryRunner,
    table: string,
  ) {
    super()
    this.spec = { table, action: 'select', columns: '*', filters: [], orders: [] }
  }

  select(columns = '*', options: SelectOptions = {}): this {
    if (MUTATIONS.includes(this.spec.action)) {
      this.spec.columns = columns
    } else {
      this.spec.action = 'select'
      this.spec.columns = columns
      this.spec.count = options.count
      this.spec.head = options.head
    }
    return this
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    return this.mutate('insert', values)
  }

  update(values: Record<string, unknown>): this {
    return this.mutate('update', values)
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], options: { onConflict?: string; ignoreDuplicates?: boolean } = {}): this {
    this.spec.onConflict = options.onConflict
    this.spec.ignoreDuplicates = options.ignoreDuplicates
    return this.mutate('upsert', values)
  }

  delete(): this {
    return this.mutate('delete', undefined)
  }

  private mutate(action: QueryAction, values: QuerySpec['values']): this {
    this.spec.action = action
    this.spec.values = values
    this.spec.columns = null
    return this
  }

  private cond(column: string, op: string, value: unknown, negate = false): this {
    this.spec.filters.push({ kind: 'cond', column, op, value, negate })
    return this
  }

  eq(column: string, value: unknown): this {
    return this.cond(column, 'eq', value)
  }
  neq(column: string, value: unknown): this {
    return this.cond(column, 'neq', value)
  }
  gt(column: string, value: unknown): this {
    return this.cond(column, 'gt', value)
  }
  gte(column: string, value: unknown): this {
    return this.cond(column, 'gte', value)
  }
  lt(column: string, value: unknown): this {
    return this.cond(column, 'lt', value)
  }
  lte(column: string, value: unknown): this {
    return this.cond(column, 'lte', value)
  }
  like(column: string, pattern: string): this {
    return this.cond(column, 'like', pattern)
  }
  ilike(column: string, pattern: string): this {
    return this.cond(column, 'ilike', pattern)
  }
  is(column: string, value: boolean | null): this {
    return this.cond(column, 'is', value)
  }
  in(column: string, values: readonly unknown[]): this {
    return this.cond(column, 'in', [...values])
  }
  contains(column: string, value: unknown): this {
    return this.cond(column, 'cs', value)
  }
  containedBy(column: string, value: unknown): this {
    return this.cond(column, 'cd', value)
  }
  overlaps(column: string, value: unknown): this {
    return this.cond(column, 'ov', value)
  }
  rangeLt(column: string, range: string): this {
    return this.cond(column, 'sl', range)
  }
  rangeGt(column: string, range: string): this {
    return this.cond(column, 'sr', range)
  }
  rangeGte(column: string, range: string): this {
    return this.cond(column, 'nxl', range)
  }
  rangeLte(column: string, range: string): this {
    return this.cond(column, 'nxr', range)
  }
  rangeAdjacent(column: string, range: string): this {
    return this.cond(column, 'adj', range)
  }
  regexMatch(column: string, pattern: string): this {
    return this.cond(column, 'match', pattern)
  }
  regexIMatch(column: string, pattern: string): this {
    return this.cond(column, 'imatch', pattern)
  }

  likeAllOf(column: string, patterns: readonly string[]): this {
    return this.group('and', column, 'like', patterns)
  }
  likeAnyOf(column: string, patterns: readonly string[]): this {
    return this.group('or', column, 'like', patterns)
  }
  ilikeAllOf(column: string, patterns: readonly string[]): this {
    return this.group('and', column, 'ilike', patterns)
  }
  ilikeAnyOf(column: string, patterns: readonly string[]): this {
    return this.group('or', column, 'ilike', patterns)
  }

  private group(op: 'and' | 'or', column: string, filterOp: string, values: readonly unknown[]): this {
    const children: FilterNode[] = values.map((value) => ({ kind: 'cond', column, op: filterOp, value, negate: false }))
    this.spec.filters.push({ kind: 'logic', op, negate: false, children })
    return this
  }

  textSearch(column: string, query: string, options: { config?: string; type?: 'plain' | 'phrase' | 'websearch' } = {}): this {
    const op = options.type === 'plain' ? 'plfts' : options.type === 'phrase' ? 'phfts' : options.type === 'websearch' ? 'wfts' : 'fts'
    return this.cond(column, op, [options.config ?? null, query])
  }

  match(query: Record<string, unknown>): this {
    for (const [column, value] of Object.entries(query)) this.cond(column, 'eq', value)
    return this
  }

  not(column: string, operator: string, value: unknown): this {
    if (!isKnownOperator(operator)) throw new DemoUnsupportedError(`the filter operator "${operator}"`)
    return this.cond(column, operator, value, true)
  }

  filter(column: string, operator: string, value: unknown): this {
    if (!isKnownOperator(operator)) throw new DemoUnsupportedError(`the filter operator "${operator}"`)
    return this.cond(column, operator, value)
  }

  or(filters: string, options: { foreignTable?: string; referencedTable?: string } = {}): this {
    if (options.foreignTable || options.referencedTable) throw new DemoUnsupportedError('or() on a foreign table')
    this.spec.filters.push({ kind: 'logic', op: 'or', negate: false, children: parseLogicTree(filters) })
    return this
  }

  and(filters: string): this {
    this.spec.filters.push({ kind: 'logic', op: 'and', negate: false, children: parseLogicTree(filters) })
    return this
  }

  order(column: string, options: OrderOptions = {}): this {
    if (options.foreignTable || options.referencedTable) throw new DemoUnsupportedError('order() on a foreign table')
    this.spec.orders.push({ column, ascending: options.ascending ?? true, nullsFirst: options.nullsFirst })
    return this
  }

  limit(count: number, options: { foreignTable?: string; referencedTable?: string } = {}): this {
    if (options.foreignTable || options.referencedTable) throw new DemoUnsupportedError('limit() on a foreign table')
    this.spec.limit = count
    return this
  }

  range(from: number, to: number): this {
    this.spec.offset = from
    this.spec.limit = to - from + 1
    return this
  }

  protected execute(): Promise<PostgrestResponse> {
    const { spec } = this
    if (MUTATIONS.includes(spec.action) && (spec.orders.length > 0 || spec.limit !== undefined)) {
      return Promise.reject(new DemoUnsupportedError('order/limit/range on insert, update or delete'))
    }
    return this.runner.run({ ...spec, filters: [...spec.filters], orders: [...spec.orders] }, this.mode)
  }
}

export class DemoRpcBuilder extends Thenable {
  constructor(
    private readonly runner: QueryRunner,
    private readonly fn: string,
    private readonly args: Record<string, unknown>,
  ) {
    super()
  }

  protected execute(): Promise<PostgrestResponse> {
    return this.runner.rpc(this.fn, this.args, this.mode)
  }
}

export function createQueryBuilder(runner: QueryRunner, table: string): DemoQueryBuilder {
  return guardUnsupported(new DemoQueryBuilder(runner, table), `from("${table}")`)
}

export function createRpcBuilder(runner: QueryRunner, fn: string, args: Record<string, unknown> = {}): DemoRpcBuilder {
  return guardUnsupported(new DemoRpcBuilder(runner, fn, args), `rpc("${fn}")`)
}
