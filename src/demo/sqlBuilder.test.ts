// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { DemoUnsupportedError } from './errors'
import { createQueryBuilder, createRpcBuilder, type DemoQueryBuilder, type PostgrestResponse, type QueryRunner } from './postgrest'
import { buildQuery, buildRpc, parseLogicTree, selectListSql, type QuerySpec } from './sqlBuilder'

const OK: PostgrestResponse = { data: null, error: null, count: null, status: 200, statusText: 'OK' }

/** Runs a builder against a fake runner and returns the SQL that would be executed. */
async function sqlFor(build: (table: DemoQueryBuilder) => PromiseLike<unknown>, primaryKey?: string[]) {
  let spec: QuerySpec | undefined
  const runner: QueryRunner = {
    run: (s) => {
      spec = s
      return Promise.resolve(OK)
    },
    rpc: () => Promise.resolve(OK),
  }
  await build(createQueryBuilder(runner, 'messages'))
  if (!spec) throw new Error('builder did not run')
  return buildQuery(spec, { primaryKey })
}

describe('filters', () => {
  it.each([
    ['eq', (t: DemoQueryBuilder) => t.select('id').eq('kind', 'text'), '_t."kind" = $1', ['text']],
    ['neq', (t: DemoQueryBuilder) => t.select('id').neq('kind', 'text'), '_t."kind" <> $1', ['text']],
    ['gt', (t: DemoQueryBuilder) => t.select('id').gt('n', 3), '_t."n" > $1', ['3']],
    ['gte', (t: DemoQueryBuilder) => t.select('id').gte('n', 3), '_t."n" >= $1', ['3']],
    ['lt', (t: DemoQueryBuilder) => t.select('id').lt('n', 3), '_t."n" < $1', ['3']],
    ['lte', (t: DemoQueryBuilder) => t.select('id').lte('n', 3), '_t."n" <= $1', ['3']],
    ['like', (t: DemoQueryBuilder) => t.select('id').like('body', 'a%'), '_t."body" like $1', ['a%']],
    ['ilike', (t: DemoQueryBuilder) => t.select('id').ilike('body', '%A%'), '_t."body" ilike $1', ['%A%']],
    ['is null', (t: DemoQueryBuilder) => t.select('id').is('read_at', null), '_t."read_at" is null', []],
    ['is true', (t: DemoQueryBuilder) => t.select('id').is('flag', true), '_t."flag" is true', []],
    ['in', (t: DemoQueryBuilder) => t.select('id').in('kind', ['a', 'b']), '_t."kind" in ($1, $2)', ['a', 'b']],
    ['empty in', (t: DemoQueryBuilder) => t.select('id').in('kind', []), 'false', []],
    ['eq null', (t: DemoQueryBuilder) => t.select('id').eq('read_at', null), '_t."read_at" is null', []],
    ['not', (t: DemoQueryBuilder) => t.select('id').not('read_at', 'is', null), 'not (_t."read_at" is null)', []],
    ['contains', (t: DemoQueryBuilder) => t.select('id').contains('tags', ['x', 'y']), '_t."tags" @> $1', ['{x,y}']],
    ['overlaps', (t: DemoQueryBuilder) => t.select('id').overlaps('tags', ['x']), '_t."tags" && $1', ['{x}']],
    ['filter', (t: DemoQueryBuilder) => t.select('id').filter('n', 'gte', 2), '_t."n" >= $1', ['2']],
  ])('%s', async (_name, build, fragment, values) => {
    const built = await sqlFor(build)
    expect(built.text).toContain(`where (${fragment})`)
    expect(built.values).toEqual(values)
  })

  it('match() ands every key', async () => {
    const built = await sqlFor((t) => t.select('id').match({ a: 1, b: 'x' }))
    expect(built.text).toContain('where (_t."a" = $1) and (_t."b" = $2)')
    expect(built.values).toEqual(['1', 'x'])
  })

  it('or() parses nested groups, negation and in-lists', async () => {
    const built = await sqlFor((t) => t.select('id').or('a.eq.1,and(b.gt.2,c.not.is.null),d.in.(x,"y z")'))
    expect(built.text).toContain('(_t."a" = $1) or ((_t."b" > $2) and (not (_t."c" is null))) or (_t."d" in ($3, $4))')
    expect(built.values).toEqual(['1', '2', 'x', 'y z'])
  })

  it('never inlines values into the SQL text', async () => {
    const built = await sqlFor((t) => t.select('id').eq('body', "x'; drop table messages; --"))
    expect(built.text).not.toContain('drop table')
    expect(built.values).toEqual(["x'; drop table messages; --"])
  })

  it('rejects unknown operators', () => {
    expect(() => parseLogicTree('a.bogus.1')).toThrow(DemoUnsupportedError)
  })
})

describe('select, order, limit, range, count', () => {
  it('orders (with nulls), limits and ranges', async () => {
    const built = await sqlFor((t) => t.select('id, body').order('created_at', { ascending: false }).order('id', { nullsFirst: true }).limit(20))
    expect(built.text).toContain('order by _t."created_at" desc, _t."id" asc nulls first limit 20')
    expect((await sqlFor((t) => t.select('*').range(5, 9))).text).toContain('limit 5 offset 5')
  })

  it('count and head select', async () => {
    const built = await sqlFor((t) => t.select('id', { count: 'exact', head: true }).eq('kind', 'text'))
    expect(built.countText).toContain('select count(*)::int as count from public."messages" as _t where (_t."kind" = $1)')
    expect(built.countValues).toEqual(['text'])
    expect(built.text).toBe(`select '[]'::jsonb as data`)
  })

  it('column lists support aliases and casts, and reject embedded resources', () => {
    expect(selectListSql('id, who:sender_id, n::text')).toBe('_t."id", _t."sender_id" as "who", _t."n"::text as "n"')
    expect(() => selectListSql('id, profiles(username)')).toThrow(DemoUnsupportedError)
    expect(() => selectListSql('id, profiles!inner(username)')).toThrow(DemoUnsupportedError)
  })
})

describe('mutations', () => {
  it('insert (single) returns the row only when select() is chained', async () => {
    const plain = await sqlFor((t) => t.insert({ a: 1, b: null }))
    expect(plain.text).toBe('insert into public."messages" as _t ("a", "b") select "a", "b" from jsonb_populate_record(null::public."messages", $1::jsonb)')
    expect(plain.values).toEqual(['{"a":1,"b":null}'])
    const returning = await sqlFor((t) => t.insert({ a: 1 }).select('id'))
    expect(returning.text).toContain('returning _t."id")')
  })

  it('insert (array) uses a recordset and the union of columns', async () => {
    const built = await sqlFor((t) => t.insert([{ a: 1 }, { b: 2 }]))
    expect(built.text).toContain('("a", "b") select "a", "b" from jsonb_populate_recordset(')
  })

  it('upsert uses onConflict, else the primary key, and supports ignoreDuplicates', async () => {
    expect((await sqlFor((t) => t.upsert({ a: 1, b: 2 }, { onConflict: 'a' }))).text).toContain('on conflict ("a") do update set "a" = excluded."a", "b" = excluded."b"')
    expect((await sqlFor((t) => t.upsert({ id: 1, b: 2 }), ['id'])).text).toContain('on conflict ("id") do update set')
    expect((await sqlFor((t) => t.upsert({ a: 1 }, { onConflict: 'a,b', ignoreDuplicates: true }))).text).toContain('on conflict ("a", "b") do nothing')
  })

  it('update sets only the given columns and is filtered', async () => {
    const built = await sqlFor((t) => t.update({ body: 'hi', read_at: null }).eq('id', 'x').select('*'))
    expect(built.text).toContain('update public."messages" as _t set "body" = _r."body", "read_at" = _r."read_at" from jsonb_populate_record(null::public."messages", $1::jsonb) as _r where (_t."id" = $2)')
    expect(built.text).toContain('returning _t.*')
    expect(built.values).toEqual(['{"body":"hi","read_at":null}', 'x'])
  })

  it('delete', async () => {
    const built = await sqlFor((t) => t.delete().eq('id', 'x'))
    expect(built.text).toBe('delete from public."messages" as _t where (_t."id" = $1)')
  })

  it('rejects order/limit on mutations', async () => {
    const runner: QueryRunner = { run: () => Promise.resolve(OK), rpc: () => Promise.resolve(OK) }
    await expect(Promise.resolve(createQueryBuilder(runner, 'messages').delete().limit(1))).rejects.toBeInstanceOf(DemoUnsupportedError)
  })

  it('unknown builder methods fail loudly', () => {
    const runner: QueryRunner = { run: () => Promise.resolve(OK), rpc: () => Promise.resolve(OK) }
    const table = createQueryBuilder(runner, 'messages') as unknown as { csv: () => void }
    expect(() => table.csv()).toThrow(DemoUnsupportedError)
  })
})

describe('rpc', () => {
  const shape = { returnsSet: false, composite: false, isVoid: false }

  it('uses named arguments and the right result shape', () => {
    expect(buildRpc('join_couple', { p_code: 'TL-ABC234' }, shape, { p_code: 'text' })).toEqual({
      text: 'select to_jsonb(public."join_couple"("p_code" => $1)) as data',
      values: ['TL-ABC234'],
    })
    expect(buildRpc('create_couple', {}, { ...shape, composite: true }, {}).text).toBe('select to_jsonb(_f) as data from public."create_couple"() as _f')
    expect(buildRpc('touch_presence', {}, { ...shape, isVoid: true }, {}).text).toContain('select null::jsonb as data')
    expect(buildRpc('list_things', {}, { ...shape, returnsSet: true, composite: true }, {}).text).toContain('jsonb_agg(to_jsonb(_f))')
  })

  it('binds jsonb objects as JSON and array parameters as array literals', () => {
    const json = buildRpc('update_couple_details', { p_patch: { nickname: 'x' } }, shape, { p_patch: 'jsonb' })
    expect(json.values).toEqual(['{"nickname":"x"}'])
    const arr = buildRpc('f', { p_ids: ['a', 'b'] }, shape, { p_ids: 'uuid[]' })
    expect(arr.values).toEqual(['{a,b}'])
  })

  it('exposes the rpc builder as a thenable', async () => {
    const runner: QueryRunner = { run: () => Promise.resolve(OK), rpc: (name) => Promise.resolve({ ...OK, data: name }) }
    expect((await createRpcBuilder(runner, 'x')).data).toBe('x')
  })
})
