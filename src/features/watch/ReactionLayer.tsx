import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import type { FloatingReaction } from './useReactions'
import { REACTION_EMOJIS, type ReactionEmoji } from './reactions'

function Floating({ reaction }: { reaction: FloatingReaction }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function') return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const animation = reduced
      ? el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1800, fill: 'forwards' })
      : el.animate(
          [
            { transform: 'translateY(0) scale(0.6)', opacity: 0 },
            { transform: 'translateY(-30px) scale(1)', opacity: 1, offset: 0.15 },
            { transform: 'translateY(-240px) scale(1.25)', opacity: 0 },
          ],
          { duration: 2400, easing: 'ease-out', fill: 'forwards' },
        )
    return () => animation.cancel()
  }, [])
  return (
    <span ref={ref} style={{ left: `${reaction.x}%`, opacity: 0 }} className={cn('absolute bottom-6 select-none text-3xl drop-shadow', reaction.mine && 'text-4xl')}>
      {reaction.emoji}
    </span>
  )
}

/** Decorative overlay: emoji float up over the video (pointer events pass through to the player). */
export function ReactionLayer({ items }: { items: FloatingReaction[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {items.map((r) => (
        <Floating key={r.id} reaction={r} />
      ))}
    </div>
  )
}

export function ReactionBar({ onSend, disabled }: { onSend: (emoji: ReactionEmoji) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Send a reaction" className="flex flex-wrap items-center justify-center gap-1">
      {REACTION_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          disabled={disabled}
          aria-label={`Send ${emoji}`}
          onClick={() => onSend(emoji)}
          className="flex size-10 items-center justify-center rounded-full text-xl transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}
