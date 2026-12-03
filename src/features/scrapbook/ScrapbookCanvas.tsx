import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { SignedMedia } from '@/features/memories/MediaView'
import type { ScrapbookItem } from '@/api/scrapbook'
import { cn } from '@/lib/utils'
import { KIND_LABEL, clampPosition, dragPosition, isScrapbookKind, paintOrder, sizeOf, themeOf } from './logic'

interface Props {
  theme: string
  items: ScrapbookItem[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** Called once when a drag (or keyboard nudge) finishes. */
  onMove: (id: string, pos: { x: number; y: number }) => void
}

interface DragState {
  id: string
  startX: number
  startY: number
  origin: { x: number; y: number }
  moved: boolean
}

export function itemLabel(item: ScrapbookItem): string {
  const kind = isScrapbookKind(item.kind) ? KIND_LABEL[item.kind] : 'Item'
  const detail = item.label ?? item.content
  return detail ? `${kind}: ${detail.slice(0, 40)}` : kind
}

export function ScrapbookCanvas({ theme, items, selectedId, onSelect, onMove }: Props) {
  const t = themeOf(theme)
  const canvas = useRef<HTMLDivElement>(null)
  const drag = useRef<DragState | null>(null)
  const [live, setLive] = useState<{ id: string; x: number; y: number } | null>(null)
  const ordered = useMemo(() => paintOrder(items), [items])

  function positionFor(e: PointerEvent<HTMLDivElement>, item: ScrapbookItem, d: DragState) {
    const rect = canvas.current?.getBoundingClientRect()
    return dragPosition(item.kind, d.origin, { dx: e.clientX - d.startX, dy: e.clientY - d.startY }, { width: rect?.width ?? 0, height: rect?.height ?? 0 })
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>, item: ScrapbookItem) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: item.id, startX: e.clientX, startY: e.clientY, origin: { x: item.x, y: item.y }, moved: false }
    onSelect(item.id)
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>, item: ScrapbookItem) {
    const d = drag.current
    if (!d || d.id !== item.id) return
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return
    d.moved = true
    setLive({ id: item.id, ...positionFor(e, item, d) })
  }

  function finish(e: PointerEvent<HTMLDivElement>, item: ScrapbookItem, commit: boolean) {
    const d = drag.current
    drag.current = null
    setLive(null)
    if (!d || d.id !== item.id || !d.moved || !commit) return
    const pos = positionFor(e, item, d)
    if (pos.x !== item.x || pos.y !== item.y) onMove(item.id, pos)
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, item: ScrapbookItem) {
    const step = e.shiftKey ? 5 : 1
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const move = delta[e.key]
    if (move) {
      e.preventDefault()
      const pos = clampPosition(item.kind, item.x + move[0], item.y + move[1])
      if (pos.x !== item.x || pos.y !== item.y) onMove(item.id, pos)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(item.id)
    } else if (e.key === 'Escape') {
      onSelect(null)
    }
  }

  return (
    <div
      ref={canvas}
      className="relative aspect-square w-full select-none overflow-hidden rounded-3xl border shadow-soft"
      style={{ background: t.paper, color: t.ink, containerType: 'inline-size' }}
      onPointerDown={(e) => e.target === e.currentTarget && onSelect(null)}
      aria-label="Scrapbook page. Select an item and use the arrow keys to move it."
      role="group"
    >
      {ordered.length === 0 && (
        <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm opacity-70" style={{ fontSize: '3.2cqw' }}>
          This page is empty. Add a photo, a note or a sticker to start.
        </p>
      )}
      {ordered.map((item, index) => {
        const { w, h } = sizeOf(item.kind)
        const pos = live?.id === item.id ? live : item
        const selected = selectedId === item.id
        const style: CSSProperties = {
          left: `${pos.x}%`,
          top: `${pos.y}%`,
          width: `${w}%`,
          height: `${h}%`,
          transform: `rotate(${item.rotation}deg)`,
          zIndex: live?.id === item.id ? ordered.length + 2 : index + 1,
          touchAction: 'none',
        }
        return (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            aria-label={itemLabel(item)}
            style={style}
            className={cn(
              'absolute cursor-grab outline-none transition-shadow active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-ring',
              selected && 'ring-2 ring-primary ring-offset-2',
              live?.id === item.id && 'shadow-2xl',
            )}
            onPointerDown={(e) => onPointerDown(e, item)}
            onPointerMove={(e) => onPointerMove(e, item)}
            onPointerUp={(e) => finish(e, item, true)}
            onPointerCancel={(e) => finish(e, item, false)}
            onKeyDown={(e) => onKeyDown(e, item)}
            onFocus={() => onSelect(item.id)}
          >
            <ItemFace item={item} theme={theme} />
          </div>
        )
      })}
    </div>
  )
}

function ItemFace({ item, theme }: { item: ScrapbookItem; theme: string }) {
  const t = themeOf(theme)
  const frame: CSSProperties = { background: t.card, color: t.ink, padding: '1cqw', borderRadius: '1cqw' }

  if (item.kind === 'sticker') {
    return (
      <span className="flex h-full w-full items-center justify-center leading-none" style={{ fontSize: '9cqw' }} aria-hidden>
        {item.content}
      </span>
    )
  }
  if (item.kind === 'quote' || item.kind === 'message') {
    return (
      <div className="flex h-full w-full flex-col justify-center overflow-hidden shadow-md" style={{ ...frame, padding: '2cqw', fontSize: '2.8cqw', lineHeight: 1.25 }}>
        <p className={cn('whitespace-pre-wrap break-words', item.kind === 'quote' ? 'font-display italic' : 'font-medium')}>{item.kind === 'quote' ? `“${item.content ?? ''}”` : item.content}</p>
      </div>
    )
  }
  return (
    <div className="flex h-full w-full flex-col shadow-md" style={frame}>
      <div className="min-h-0 flex-1 overflow-hidden" style={{ borderRadius: '0.5cqw' }}>
        {item.media ? <SignedMedia media={item.media} alt={item.label ?? 'Scrapbook picture'} fit={item.kind === 'drawing' ? 'contain' : 'cover'} /> : <div className="flex h-full items-center justify-center text-center opacity-70" style={{ fontSize: '2.4cqw' }}>{item.label ?? 'Missing picture'}</div>}
      </div>
      {item.label && item.media && (
        <p className="truncate text-center font-medium" style={{ fontSize: '2.2cqw', paddingTop: '0.8cqw' }}>
          {item.label}
        </p>
      )}
    </div>
  )
}
