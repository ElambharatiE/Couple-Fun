import { describe, expect, it } from 'vitest'
import { dropClosePoints, shapePoints, simplifyRdp, simplifyStroke, smoothSegments } from './geometry'
import {
  addStroke, applyClear, emptyDoc, ingestPersisted, nextClear, opsToPersist, redoOwn, removeStroke, undoOwn, applyBackground,
} from './doc'
import { mergeForWrite, normalizeOps, parseOps, parseStroke, type Op, type Stroke } from './ops'
import { applyPoints, parseDrawMessage, PointBatcher, pruneLive, type LiveStroke } from './protocol'

const A = 'user-a'
const B = 'user-b'

function stroke(id: string, u: string, t: number, over: Partial<Stroke> = {}): Stroke {
  return { k: 'stroke', id, u, tool: 'pen', c: '#112233', w: 4, e: 0, t, p: [0, 0, 10, 10], ...over }
}

describe('geometry', () => {
  it('drops near points but keeps endpoints', () => {
    const out = dropClosePoints([0, 0, 0.1, 0, 0.2, 0, 5, 0, 5.1, 0, 9, 0], 1)
    expect(out).toEqual([0, 0, 5, 0, 9, 0])
  })

  it('RDP collapses collinear points and keeps corners', () => {
    expect(simplifyRdp([0, 0, 5, 0, 10, 0], 0.5)).toEqual([0, 0, 10, 0])
    expect(simplifyRdp([0, 0, 5, 0, 5, 5], 0.5)).toEqual([0, 0, 5, 0, 5, 5])
  })

  it('simplifyStroke quantizes to one decimal and survives very long strokes', () => {
    const flat: number[] = []
    for (let i = 0; i < 20000; i++) flat.push(i * 0.05, Math.sin(i / 50) * 100 + 300)
    const out = simplifyStroke(flat)
    expect(out.length).toBeLessThan(flat.length / 4)
    expect(out.every((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9)).toBe(true)
    expect(simplifyStroke([3.14159, 2.71828])).toEqual([3.1, 2.7])
  })

  it('builds midpoint quadratic segments', () => {
    const s = smoothSegments([0, 0, 10, 0, 20, 10])
    expect(s?.segments).toEqual([
      { cx: 10, cy: 0, x: 15, y: 5 },
      { cx: 20, cy: 10, x: 20, y: 10 },
    ])
    expect(smoothSegments([])).toBeNull()
    expect(shapePoints(1.04, 2.06, 3, 4)).toEqual([1, 2.1, 3, 4])
  })
})

describe('ops parsing', () => {
  it('rejects malformed strokes and unknown ops but keeps valid ones', () => {
    const ops = parseOps([
      stroke('ok', A, 1),
      { ...stroke('bad-color', A, 2), c: 'red' },
      { ...stroke('odd-points', A, 3), p: [1, 2, 3] },
      { ...stroke('nan', A, 4), p: [1, Number.NaN] },
      { ...stroke('tool', A, 5), tool: 'laser' },
      { k: 'virus' },
      'x',
      { k: 'bg', id: 'bg', u: A, c: '#ffffff', t: 1 },
    ])
    expect(ops.map((o) => (o.k === 'stroke' ? o.id : o.k))).toEqual(['ok', 'bg'])
    expect(parseOps({ not: 'an array' })).toEqual([])
    expect(parseStroke({ ...stroke('far', A, 1), p: [0, 0, 99999, 0] })).toBeNull()
  })

  it('normalizes: dedupes by id, orders by time, newest clear drops older epochs', () => {
    const ops: Op[] = [
      stroke('s2', A, 20),
      stroke('s1', B, 10),
      stroke('s1', B, 10, { c: '#ffffff' }),
      stroke('old', A, 5, { e: 0 }),
      { k: 'clear', id: 'c1', u: B, e: 1, t: 15 },
      stroke('s3', A, 30, { e: 1 }),
      { k: 'bg', id: 'bg', u: A, c: '#000000', t: 1 },
      { k: 'bg', id: 'bg', u: B, c: '#ffffff', t: 2 },
    ]
    const n = normalizeOps(ops)
    expect(n.epoch).toBe(1)
    expect(n.strokes.map((s) => s.id)).toEqual(['s3'])
    expect(n.bg?.c).toBe('#ffffff')
  })
})

describe('concurrent persistence merge', () => {
  it('never loses the partner strokes when both clients write from stale reads', () => {
    let stored: Op[] = []
    const a1 = stroke('a1', A, 1)
    const b1 = stroke('b1', B, 2)
    // both read the empty row, then write in turn: the second write must still contain the first
    stored = mergeForWrite(stored, [a1], A)
    stored = mergeForWrite(stored, [b1], B)
    expect(stored.filter((o) => o.k === 'stroke').map((o) => o.id)).toEqual(['a1', 'b1'])
    // A later writes again with an extra stroke: B's stroke stays
    stored = mergeForWrite(stored, [a1, stroke('a2', A, 3)], A)
    expect(stored.filter((o) => o.k === 'stroke').map((o) => o.id)).toEqual(['a1', 'b1', 'a2'])
  })

  it('an own undo (stroke missing from "mine") is persisted without touching the partner', () => {
    const stored: Op[] = [stroke('a1', A, 1), stroke('b1', B, 2)]
    const merged = mergeForWrite(stored, [], A)
    expect(merged.map((o) => o.id)).toEqual(['b1'])
  })

  it('a clear from one client drops older strokes of both, newer strokes survive', () => {
    const stored: Op[] = [stroke('a1', A, 1), stroke('b1', B, 2)]
    const clear = { k: 'clear' as const, id: 'c', u: A, e: 1, t: 3 }
    const afterClear = mergeForWrite(stored, [clear], A)
    expect(afterClear).toEqual([clear])
    // B had not yet seen the clear and persists its stale epoch-0 stroke: dropped; a fresh epoch-1 stroke stays
    const merged = mergeForWrite(afterClear, [stroke('b1', B, 2), stroke('b2', B, 4, { e: 1 })], B)
    expect(merged.filter((o) => o.k === 'stroke').map((o) => o.id)).toEqual(['b2'])
  })
})

describe('drawing doc', () => {
  it('undo/redo only affects own strokes and redo is cleared by new strokes', () => {
    let doc = addStroke(emptyDoc(), stroke('a1', A, 1))
    doc = addStroke(doc, stroke('b1', B, 2), { keepRedo: true })
    doc = addStroke(doc, stroke('a2', A, 3))
    const u1 = undoOwn(doc, A)
    expect(u1.stroke?.id).toBe('a2')
    expect(u1.doc.strokes.map((s) => s.id)).toEqual(['a1', 'b1'])
    const u2 = undoOwn(u1.doc, A)
    expect(u2.stroke?.id).toBe('a1')
    expect(undoOwn(u2.doc, A).stroke).toBeNull() // partner's stroke is not ours to undo
    const r = redoOwn(u2.doc)
    expect(r.stroke?.id).toBe('a1')
    expect(r.doc.strokes.map((s) => s.id)).toEqual(['a1', 'b1'])
    expect(addStroke(r.doc, stroke('a3', A, 9)).redo).toEqual([])
  })

  it('applies a clear by epoch and ignores late strokes from older epochs', () => {
    let doc = addStroke(emptyDoc(), stroke('a1', A, 1))
    doc = applyClear(doc, nextClear(doc, B, 'c', 5))
    expect(doc.strokes).toEqual([])
    expect(doc.epoch).toBe(1)
    expect(addStroke(doc, stroke('late', A, 6, { e: 0 })).strokes).toEqual([])
    expect(applyClear(doc, { k: 'clear', id: 'old', u: A, e: 1, t: 1 })).toBe(doc)
  })

  it('does not resurrect a removed stroke from a stale persisted copy, but a redo re-adds it', () => {
    let doc = addStroke(emptyDoc(), stroke('b1', B, 1), { keepRedo: true })
    doc = removeStroke(doc, 'b1')
    const stale = ingestPersisted(doc, [stroke('b1', B, 1)], A, 'merge')
    expect(stale.strokes).toEqual([])
    expect(addStroke(stale, stroke('b1', B, 1), { keepRedo: true }).strokes).toHaveLength(1)
  })

  it('ingest modes: merge keeps own strokes authoritative, initial loads them, replace-others drops missed undos', () => {
    const persisted: Op[] = [stroke('a-old', A, 1), stroke('b1', B, 2)]
    const mine = addStroke(emptyDoc(), stroke('a-new', A, 3))
    const merged = ingestPersisted(mine, persisted, A, 'merge')
    expect(merged.strokes.map((s) => s.id)).toEqual(['b1', 'a-new'])
    const initial = ingestPersisted(emptyDoc(), persisted, A, 'initial')
    expect(initial.strokes.map((s) => s.id)).toEqual(['a-old', 'b1'])
    const replaced = ingestPersisted(initial, [stroke('a-old', A, 1)], A, 'replace-others')
    expect(replaced.strokes.map((s) => s.id)).toEqual(['a-old'])
  })

  it('persists only own ops and resolves background last-writer-wins', () => {
    let doc = addStroke(emptyDoc(), stroke('a1', A, 1))
    doc = addStroke(doc, stroke('b1', B, 2), { keepRedo: true })
    doc = applyBackground(doc, { k: 'bg', id: 'bg', u: B, c: '#000000', t: 5 })
    doc = applyBackground(doc, { k: 'bg', id: 'bg', u: A, c: '#ffffff', t: 4 })
    expect(doc.bg?.c).toBe('#000000')
    expect(opsToPersist(doc, A).map((o) => o.id)).toEqual(['a1'])
    expect(opsToPersist(doc, B).map((o) => o.id)).toEqual(['bg', 'b1'])
  })
})

describe('draw protocol', () => {
  const meta = { sid: 's1', tool: 'pen', c: '#112233', w: 4, e: 0, t: 1 }

  it('validates untrusted broadcast payloads', () => {
    expect(parseDrawMessage({ type: 'pts', sess: 'x', u: A, meta, pts: [1, 2, 3, 4] })?.type).toBe('pts')
    expect(parseDrawMessage({ type: 'pts', sess: 'x', u: A, meta, pts: [1, 2, 3] })).toBeNull()
    expect(parseDrawMessage({ type: 'pts', sess: 'x', u: A, meta: { ...meta, c: 'javascript:1' }, pts: [1, 2] })).toBeNull()
    expect(parseDrawMessage({ type: 'end', sess: 'x', u: A, stroke: stroke('s1', A, 1) })?.type).toBe('end')
    expect(parseDrawMessage({ type: 'end', sess: 'x', u: A, stroke: { nope: 1 } })).toBeNull()
    expect(parseDrawMessage({ type: 'boom', sess: 'x', u: A })).toBeNull()
    expect(parseDrawMessage(null)).toBeNull()
  })

  it('accumulates live points for freehand strokes and replaces them for shapes', () => {
    const msg = (pts: number[], tool = 'pen') => parseDrawMessage({ type: 'pts', sess: 'x', u: A, meta: { ...meta, tool }, pts }) as Extract<NonNullable<ReturnType<typeof parseDrawMessage>>, { type: 'pts' }>
    let live = new Map<string, LiveStroke>()
    live = applyPoints(live, msg([1, 1]), 10)
    live = applyPoints(live, msg([2, 2]), 20)
    expect(live.get('s1')?.p).toEqual([1, 1, 2, 2])
    let shapes = new Map<string, LiveStroke>()
    shapes = applyPoints(shapes, msg([0, 0, 5, 5], 'rect'), 10)
    shapes = applyPoints(shapes, msg([0, 0, 9, 9], 'rect'), 20)
    expect(shapes.get('s1')?.p).toEqual([0, 0, 9, 9])
    expect(pruneLive(live, 10_000, 1000).size).toBe(0)
  })

  it('batcher coalesces points between flushes', () => {
    const b = new PointBatcher({ ...meta, tool: 'pen' })
    expect(b.take()).toBeNull()
    b.push(1, 1)
    b.push(2, 2)
    expect(b.take()).toEqual({ pts: [1, 1, 2, 2], replace: false })
    expect(b.hasPending).toBe(false)
    const shape = new PointBatcher({ ...meta, tool: 'rect' })
    shape.setShape(0, 0, 1, 1)
    shape.setShape(0, 0, 4, 4)
    expect(shape.take()).toEqual({ pts: [0, 0, 4, 4], replace: true })
  })
})
