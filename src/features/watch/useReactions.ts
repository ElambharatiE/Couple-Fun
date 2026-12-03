import { useCallback, useEffect, useRef, useState } from 'react'
import { canSendReaction, parseReaction, pushReaction, REACTION_EVENT, type ReactionEmoji } from './reactions'

export interface FloatingReaction {
  id: number
  emoji: ReactionEmoji
  /** Horizontal position in percent. */
  x: number
  mine: boolean
}

const LIFETIME_MS = 2600

export interface Reactions {
  items: FloatingReaction[]
  handleEvent: (event: string, payload: unknown) => void
  send: (emoji: ReactionEmoji, sendEvent: (event: string, payload: unknown) => void) => void
}

export function useReactions(): Reactions {
  const [items, setItems] = useState<FloatingReaction[]>([])
  const nextId = useRef(1)
  const lastSentAt = useRef(0)
  const timers = useRef(new Set<number>())

  useEffect(() => {
    const active = timers.current
    return () => {
      active.forEach((t) => window.clearTimeout(t))
      active.clear()
    }
  }, [])

  const add = useCallback((emoji: ReactionEmoji, mine: boolean) => {
    const item: FloatingReaction = { id: nextId.current++, emoji, x: 8 + Math.random() * 84, mine }
    setItems((list) => pushReaction(list, item))
    const timer = window.setTimeout(() => {
      timers.current.delete(timer)
      setItems((list) => list.filter((r) => r.id !== item.id))
    }, LIFETIME_MS)
    timers.current.add(timer)
  }, [])

  const handleEvent = useCallback(
    (event: string, payload: unknown) => {
      if (event !== REACTION_EVENT) return
      const emoji = parseReaction(payload)
      if (emoji) add(emoji, false)
    },
    [add],
  )

  const send = useCallback(
    (emoji: ReactionEmoji, sendEvent: (event: string, payload: unknown) => void) => {
      const now = Date.now()
      if (!canSendReaction(lastSentAt.current, now)) return
      lastSentAt.current = now
      add(emoji, true)
      sendEvent(REACTION_EVENT, { emoji })
    },
    [add],
  )

  return { items, handleEvent, send }
}
