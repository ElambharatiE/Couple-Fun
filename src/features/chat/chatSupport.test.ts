import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseGiphyResponse } from './giphy'
import { createTypingNotifier } from './typing'

describe('typing notifier', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sends true once while typing (throttled) and false after 2.5s idle', () => {
    const send = vi.fn()
    const t = createTypingNotifier(send)
    t.input(true)
    t.input(true)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenLastCalledWith(true)
    vi.advanceTimersByTime(2499)
    expect(send).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(send).toHaveBeenLastCalledWith(false)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('refreshes true after the throttle window and resets the idle timer', () => {
    const send = vi.fn()
    const t = createTypingNotifier(send)
    t.input(true)
    vi.advanceTimersByTime(2000)
    t.input(true)
    expect(send).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(2400)
    expect(send).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(100)
    expect(send).toHaveBeenLastCalledWith(false)
  })

  it('stops immediately on stop() or when the text is cleared, and never sends a stray false', () => {
    const send = vi.fn()
    const t = createTypingNotifier(send)
    t.stop()
    expect(send).not.toHaveBeenCalled()
    t.input(true)
    t.stop()
    expect(send).toHaveBeenLastCalledWith(false)
    t.input(true)
    t.input(false)
    expect(send).toHaveBeenCalledTimes(4)
    vi.advanceTimersByTime(5000)
    expect(send).toHaveBeenCalledTimes(4)
  })
})

describe('giphy parsing', () => {
  const item = (id: string, url: string) => ({ id, title: id, images: { fixed_height: { url }, fixed_height_small: { url } } })

  it('keeps https results and drops unsafe or malformed ones', () => {
    const out = parseGiphyResponse({ data: [item('a', 'https://media.giphy.com/a.gif'), item('b', 'http://media.giphy.com/b.gif'), { id: 'c', images: {} }] })
    expect(out.map((g) => g.id)).toEqual(['a'])
  })

  it('returns nothing for unexpected payloads', () => {
    expect(parseGiphyResponse({ nope: true })).toEqual([])
    expect(parseGiphyResponse(null)).toEqual([])
  })
})
