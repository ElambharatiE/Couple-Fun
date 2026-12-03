import { DemoUnsupportedError } from './errors'

/** A single `column <op> value` filter. `op` uses PostgREST operator names (eq, neq, gt, ..., in, is, cs, fts). */
export interface Condition {
  kind: 'cond'
  column: string
  op: string
  value: unknown
  negate: boolean
}

export interface Logic {
  kind: 'logic'
  op: 'and' | 'or'
  negate: boolean
  children: FilterNode[]
}

export type FilterNode = Condition | Logic

export interface OrderSpec {
  column: string
  ascending: boolean
  nullsFirst?: boolean
}

export type QueryAction = 'select' | 'insert' | 'update' | 'upsert' | 'delete'
export type CountMode = 'exact' | 'planned' | 'estimated'

export interface QuerySpec {
  table: string
  action: QueryAction
  /** Column list for the select, or for `returning` after a mutation (null = no representation). */
  columns: string | null
  count?: CountMode
  head?: boolean
  filters: FilterNode[]
  orders: OrderSpec[]
  limit?: number
  offset?: number
  values?: Record<string, unknown> | Record<string, unknown>[]
  onConflict?: string
  ignoreDuplicates?: boolean
}

export interface BuildContext {
  /** Primary key columns; the default conflict target of upsert. */
  primaryKey?: string[]
}

export interface BuiltQuery {
  /** Statement returning one row with a jsonb `data` column (or nothing for mutations without representation). */
  text: string
  values: (string | null)[]
  /** Statement returning one row with an integer `count` column. */
  countText?: string
  countValues?: (string | null)[]
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

export function quoteIdent(name: string): string {
  if (!IDENT.test(name)) throw new DemoUnsupportedError(`the identifier "${name}"`)
  return `"${name}"`
}

const OPERATORS: Record<string, string> = {
  eq: '=',
  neq: '<>',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  like: 'like',
  ilike: 'ilike',
  match: '~',
  imatch: '~*',
  cs: '@>',
  cd: '<@',
  ov: '&&',
  sl: '<<',
  sr: '>>',
  nxl: '&>',
  nxr: '&<',
  adj: '-|-',
  isdistinct: 'is distinct from',
}

const FTS_FUNCTIONS: Record<string, string> = {
  fts: 'to_tsquery',
  plfts: 'plainto_tsquery',
  phfts: 'phraseto_tsquery',
  wfts: 'websearch_to_tsquery',
}

const IS_VALUES: Record<string, string> = { null: 'null', true: 'true', false: 'false', unknown: 'unknown' }

export function isKnownOperator(op: string): boolean {
  return op in OPERATORS || op in FTS_FUNCTIONS || op === 'in' || op === 'is'
}

/** Formats a JS array as a Postgres array literal, e.g. ['a', 'b c'] -> {a,"b c"}. */
export function pgArrayLiteral(items: readonly unknown[]): string {
  const parts = items.map((item) => {
    if (item === null || item === undefined) return 'NULL'
    const text = typeof item === 'object' ? JSON.stringify(item) : String(item)
    return /[\s,{}"\\]/.test(text) || text === '' || text.toUpperCase() === 'NULL' ? `"${text.replace(/["\\]/g, '\\$&')}"` : text
  })
  return `{${parts.join(',')}}`
}

/** Converts a filter operand to the text form sent as a bind parameter. */
export function toParam(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return pgArrayLiteral(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Splits `a,b(c,d),"e,f"` on top-level commas. */
export function splitTopLevel(input: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quoted = false
  let current = ''
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (quoted) {
      current += ch
      if (ch === '\\' && i + 1 < input.length) {
        current += input[i + 1]
        i += 1
      } else if (ch === '"') quoted = false
      continue
    }
    if (ch === '"') quoted = true
    else if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else current += ch
  }
  if (current !== '') parts.push(current)
  return parts
}

function unquote(raw: string): string {
  const v = raw.trim()
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(/\\(["\\])/g, '$1')
  return v
}

/** Parses the PostgREST list syntax `(a,b,"c d")` used by `in`. */
export function parseList(value: string): string[] {
  const v = value.trim()
  const inner = v.startsWith('(') && v.endsWith(')') ? v.slice(1, -1) : v
  return splitTopLevel(inner).map(unquote)
}

/** Parses the argument of `.or()` / `.and()`: `a.eq.1,b.gt.2,and(c.eq.3,d.eq.4)`. */
export function parseLogicTree(input: string): FilterNode[] {
  return splitTopLevel(input)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(parseLogicElement)
}

function parseLogicElement(element: string): FilterNode {
  const group = /^(not\.)?(and|or)\(([\s\S]*)\)$/.exec(element)
  if (group) {
    return { kind: 'logic', op: group[2] as 'and' | 'or', negate: Boolean(group[1]), children: parseLogicTree(group[3]) }
  }
  const firstDot = element.indexOf('.')
  if (firstDot < 1) throw new DemoUnsupportedError(`the filter "${element}"`)
  const column = element.slice(0, firstDot)
  let rest = element.slice(firstDot + 1)
  let negate = false
  if (rest.startsWith('not.')) {
    negate = true
    rest = rest.slice(4)
  }
  const opEnd = rest.indexOf('.')
  if (opEnd < 1) throw new DemoUnsupportedError(`the filter "${element}"`)
  const op = rest.slice(0, opEnd)
  if (!isKnownOperator(op)) throw new DemoUnsupportedError(`the filter operator "${op}"`)
  const rawValue = rest.slice(opEnd + 1)
  return { kind: 'cond', column, op, value: op === 'in' ? parseList(rawValue) : unquote(rawValue), negate }
}

class Params {
  readonly values: (string | null)[] = []

  add(value: unknown): string {
    this.values.push(toParam(value))
    return `$${this.values.length}`
  }
}

function column(name: string): string {
  return `_t.${quoteIdent(name)}`
}

function conditionSql(c: Condition, params: Params): string {
  const col = column(c.column)
  let sql: string
  if (c.op === 'is') {
    const key = c.value === null ? 'null' : String(c.value).toLowerCase()
    const literal = IS_VALUES[key]
    if (!literal) throw new DemoUnsupportedError(`is.${key}`)
    sql = `${col} is ${literal}`
  } else if (c.op === 'in') {
    const items = Array.isArray(c.value) ? c.value : parseList(String(c.value))
    sql = items.length === 0 ? 'false' : `${col} in (${items.map((item) => params.add(item)).join(', ')})`
  } else if (c.op in FTS_FUNCTIONS) {
    const [config, query] = Array.isArray(c.value) ? (c.value as [string | null, string]) : [null, String(c.value)]
    const fn = FTS_FUNCTIONS[c.op]
    sql = config ? `${col} @@ ${fn}(${params.add(config)}::regconfig, ${params.add(query)})` : `${col} @@ ${fn}(${params.add(query)})`
  } else {
    const sqlOp = OPERATORS[c.op]
    if (!sqlOp) throw new DemoUnsupportedError(`the filter operator "${c.op}"`)
    if ((c.op === 'eq' || c.op === 'neq') && c.value === null) sql = `${col} is ${c.op === 'eq' ? '' : 'not '}null`
    else sql = `${col} ${sqlOp} ${params.add(c.value)}`
  }
  return c.negate ? `not (${sql})` : sql
}

function nodeSql(node: FilterNode, params: Params): string {
  if (node.kind === 'cond') return conditionSql(node, params)
  const parts = node.children.map((child) => `(${nodeSql(child, params)})`)
  const joined = parts.length === 0 ? 'true' : parts.join(node.op === 'and' ? ' and ' : ' or ')
  return node.negate ? `not (${joined})` : joined
}

function whereSql(filters: FilterNode[], params: Params): string {
  if (filters.length === 0) return ''
  return ` where ${filters.map((f) => `(${nodeSql(f, params)})`).join(' and ')}`
}

const TYPE_NAME = /^[A-Za-z_][A-Za-z0-9_ ]*(\[\])?$/

/** Translates a PostgREST `select=` column list into a SQL select list over alias `_t`. */
export function selectListSql(columns: string): string {
  const trimmed = columns.trim()
  if (trimmed === '' || trimmed === '*') return '_t.*'
  return splitTopLevel(trimmed)
    .map((raw) => {
      const part = raw.trim()
      if (part === '*') return '_t.*'
      if (part.includes('(') || part.includes('!') || part.includes('->')) {
        throw new DemoUnsupportedError(`embedded resources or JSON paths in select("${part}")`)
      }
      let alias: string | undefined
      let rest = part
      const colon = /^([A-Za-z_][A-Za-z0-9_]*):(?!:)(.+)$/.exec(part)
      if (colon) {
        alias = colon[1]
        rest = colon[2].trim()
      }
      const cast = rest.split('::')
      const name = cast[0].trim()
      let sql = column(name)
      if (cast.length > 1) {
        const type = cast[1].trim()
        if (!TYPE_NAME.test(type)) throw new DemoUnsupportedError(`the cast "${type}"`)
        sql += `::${type}`
      }
      return alias ? `${sql} as ${quoteIdent(alias)}` : cast.length > 1 ? `${sql} as ${quoteIdent(name)}` : sql
    })
    .join(', ')
}

function orderSql(orders: OrderSpec[]): string {
  if (orders.length === 0) return ''
  const parts = orders.map((o) => {
    const nulls = o.nullsFirst === undefined ? '' : o.nullsFirst ? ' nulls first' : ' nulls last'
    return `${column(o.column)} ${o.ascending ? 'asc' : 'desc'}${nulls}`
  })
  return ` order by ${parts.join(', ')}`
}

function rowsOf(values: QuerySpec['values']): Record<string, unknown>[] {
  if (values === undefined) return []
  return Array.isArray(values) ? values : [values]
}

/** Columns present in at least one row, in first-seen order. */
function unionColumns(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>()
  for (const row of rows) for (const [key, value] of Object.entries(row)) if (value !== undefined) seen.add(key)
  return [...seen]
}

export function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))
}

function representation(statement: string, columns: string | null): string {
  if (columns === null) return statement
  return `with _m as (${statement} returning ${selectListSql(columns)}) select coalesce(jsonb_agg(to_jsonb(_m)), '[]'::jsonb) as data from _m`
}

/** Builds the parameterized SQL for a PostgREST-style request. Pure: no database access. */
export function buildQuery(spec: QuerySpec, ctx: BuildContext = {}): BuiltQuery {
  const table = `public.${quoteIdent(spec.table)}`
  const params = new Params()

  if (spec.action === 'select') {
    const where = whereSql(spec.filters, params)
    const inner =
      `select ${selectListSql(spec.columns ?? '*')} from ${table} as _t${where}${orderSql(spec.orders)}` +
      `${spec.limit !== undefined ? ` limit ${Math.max(0, Math.trunc(spec.limit))}` : ''}` +
      `${spec.offset ? ` offset ${Math.max(0, Math.trunc(spec.offset))}` : ''}`
    const built: BuiltQuery = {
      text: spec.head
        ? `select '[]'::jsonb as data`
        : `select coalesce(jsonb_agg(to_jsonb(_s)), '[]'::jsonb) as data from (${inner}) as _s`,
      values: params.values.slice(),
    }
    if (spec.count) {
      built.countText = `select count(*)::int as count from ${table} as _t${where}`
      built.countValues = params.values.slice()
    }
    return built
  }

  if (spec.action === 'delete') {
    const where = whereSql(spec.filters, params)
    return { text: representation(`delete from ${table} as _t${where}`, spec.columns), values: params.values }
  }

  if (spec.action === 'update') {
    const row = rowsOf(spec.values)[0] ?? {}
    const columns = unionColumns([row])
    if (columns.length === 0) throw new DemoUnsupportedError('an update with no columns')
    const payload = params.add(toJson(row))
    const assignments = columns.map((c) => `${quoteIdent(c)} = _r.${quoteIdent(c)}`).join(', ')
    const where = whereSql(spec.filters, params)
    const statement = `update ${table} as _t set ${assignments} from jsonb_populate_record(null::${table}, ${payload}::jsonb) as _r${where}`
    return { text: representation(statement, spec.columns), values: params.values }
  }

  // insert / upsert
  const rows = rowsOf(spec.values)
  const columns = unionColumns(rows)
  const payload = params.add(toJson(rows.length === 1 && !Array.isArray(spec.values) ? rows[0] : rows))
  let statement: string
  if (rows.length === 0) {
    statement = `select 1 where false`
    return { text: spec.columns === null ? statement : `select '[]'::jsonb as data`, values: [] }
  }
  if (columns.length === 0) statement = `insert into ${table} as _t default values`
  else {
    const list = columns.map(quoteIdent).join(', ')
    const source = Array.isArray(spec.values)
      ? `jsonb_populate_recordset(null::${table}, ${payload}::jsonb)`
      : `jsonb_populate_record(null::${table}, ${payload}::jsonb)`
    statement = `insert into ${table} as _t (${list}) select ${list} from ${source}`
  }
  if (spec.action === 'upsert') {
    const target = spec.onConflict ? splitTopLevel(spec.onConflict).map((c) => c.trim()) : ctx.primaryKey
    if (!target || target.length === 0) throw new DemoUnsupportedError('upsert without onConflict on a table lacking a primary key')
    const targetSql = target.map(quoteIdent).join(', ')
    statement += spec.ignoreDuplicates
      ? ` on conflict (${targetSql}) do nothing`
      : ` on conflict (${targetSql}) do update set ${columns.map((c) => `${quoteIdent(c)} = excluded.${quoteIdent(c)}`).join(', ')}`
  }
  return { text: representation(statement, spec.columns), values: params.values }
}

/** Builds `select * from public.fn(p_a => $1, ...)` wrapped to return PostgREST-shaped JSON. */
export interface RpcShape {
  returnsSet: boolean
  /** True for composite/table results (rows are objects), false for scalar results. */
  composite: boolean
  isVoid: boolean
}

export function buildRpc(
  fn: string,
  args: Record<string, unknown>,
  shape: RpcShape,
  paramTypes: Record<string, string>,
): BuiltQuery {
  const params = new Params()
  const named = Object.entries(args)
    .filter(([, v]) => v !== undefined)
    .map(([key, value]) => {
      const isArrayParam = (paramTypes[key] ?? '').endsWith('[]')
      const bound = Array.isArray(value) && !isArrayParam ? toJson(value) : value
      return `${quoteIdent(key)} => ${params.add(bound)}`
    })
  const call = `public.${quoteIdent(fn)}(${named.join(', ')})`
  let text: string
  if (shape.isVoid) text = `select null::jsonb as data from (select ${call}) as _v`
  else if (shape.returnsSet) text = `select coalesce(jsonb_agg(to_jsonb(_f)), '[]'::jsonb) as data from ${call} as _f`
  else if (shape.composite) text = `select to_jsonb(_f) as data from ${call} as _f`
  else text = `select to_jsonb(${call}) as data`
  return { text, values: params.values }
}
