import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, AlertCircle, Loader2, MessageCircleHeart, RotateCcw, X } from 'lucide-react'
import { EmptyState, ErrorState } from '@/components/common/common'
import { Skeleton } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ChatApi, PendingUpload } from './hooks'
import { MessageBubble, type BubbleHandlers } from './MessageBubble'
import { buildTimeline, isNearBottom } from './messageLogic'

interface Props {
  chat: ChatApi
  partnerName: string
  partnerAvatar: string | null
  highlightId: string | null
  handlers: BubbleHandlers
}

function ListSkeleton() {
  const rows = [false, false, true, false, true, true, false]
  return (
    <div className="flex flex-1 flex-col justify-end gap-3 p-4" aria-busy="true" aria-label="Loading messages">
      {rows.map((mine, i) => (
        <Skeleton key={i} className={cn('h-10 rounded-2xl', mine ? 'self-end' : 'self-start', i % 3 === 0 ? 'w-2/3' : 'w-1/2')} />
      ))}
    </div>
  )
}

function UploadBubble({ upload, onRetry, onDrop }: { upload: PendingUpload; onRetry: () => void; onDrop: () => void }) {
  const failed = upload.status === 'failed'
  return (
    <div className="flex justify-end px-3 py-1">
      <div className={cn('flex max-w-[80%] items-center gap-3 rounded-2xl rounded-br-md bg-primary/15 p-2 pr-3 text-sm', failed && 'ring-1 ring-destructive/50')}>
        {upload.previewUrl && upload.kind === 'image' ? (
          <img src={upload.previewUrl} alt="" className={cn('h-16 w-16 rounded-lg object-cover', !failed && 'opacity-60')} />
        ) : upload.previewUrl ? (
          <video src={upload.previewUrl} muted className={cn('h-16 w-16 rounded-lg object-cover', !failed && 'opacity-60')} />
        ) : null}
        <div className="min-w-0">
          <p className="truncate font-medium">{upload.name}</p>
          {failed ? (
            <p role="alert" className="flex items-center gap-1 text-xs text-destructive">
              <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" /> {upload.error ?? 'Upload failed.'}
            </p>
          ) : (
            <p role="status" className="flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Uploading…
            </p>
          )}
        </div>
        {failed && (
          <div className="flex shrink-0 gap-1">
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onRetry} aria-label="Retry upload">
              <RotateCcw className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onDrop} aria-label="Discard upload">
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

export function MessageList({ chat, partnerName, partnerAvatar, highlightId, handlers }: Props) {
  const { messages, userId, hasMore, loadingOlder, loadOlder, uploads, isLoading, error, refetch } = chat
  const scroller = useRef<HTMLDivElement>(null)
  const topSentinel = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const hasMessages = messages.length > 0
  const prevRef = useRef<{ first: string | null; last: string | null; height: number }>({ first: null, last: null, height: 0 })
  const [showJump, setShowJump] = useState(false)

  const timeline = useMemo(() => buildTimeline(messages, userId), [messages, userId])
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  const lookup = useCallback((id: string) => byId.get(id), [byId])

  const scrollToBottom = useCallback((smooth: boolean) => {
    const el = scroller.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }, [])

  // Keep the viewport stable when older pages are prepended; stick to the bottom for new messages.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const first = messages[0]?.id ?? null
    const last = messages[messages.length - 1]?.id ?? null
    const prev = prevRef.current
    if (prev.last === null && last !== null) {
      el.scrollTop = el.scrollHeight
    } else if (prev.first !== first && prev.last === last) {
      el.scrollTop += el.scrollHeight - prev.height
    } else if (prev.last !== last) {
      const mine = messages[messages.length - 1]?.sender_id === userId
      if (stickRef.current || mine) el.scrollTop = el.scrollHeight
      else setShowJump(true)
    }
    prevRef.current = { first, last, height: el.scrollHeight }
  }, [messages, userId])

  useLayoutEffect(() => {
    if (uploads.length > 0 && stickRef.current) scrollToBottom(false)
  }, [uploads.length, scrollToBottom])

  // Media and images change heights after load; keep pinned to the bottom if the user is there.
  useEffect(() => {
    const el = scroller.current
    if (!el || typeof ResizeObserver === 'undefined' || !el.firstElementChild) return
    const ro = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight
      prevRef.current.height = el.scrollHeight
    })
    ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [isLoading, error, hasMessages])

  useEffect(() => {
    const target = topSentinel.current
    const root = scroller.current
    if (!target || !root || !hasMore || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadOlder()
    }, { root, rootMargin: '200px 0px 0px 0px' })
    io.observe(target)
    return () => io.disconnect()
  }, [hasMore, loadOlder, messages.length])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const near = isNearBottom(el)
    stickRef.current = near
    setShowJump((v) => (near ? false : v))
  }

  if (error && messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <ErrorState title="Couldn't load your chat" error={error} onRetry={() => void refetch()} />
      </div>
    )
  }
  if (isLoading) return <ListSkeleton />
  if (messages.length === 0 && uploads.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <EmptyState icon={MessageCircleHeart} title="Say hello" description={`This is the start of your chat with ${partnerName}. Send a message, a photo or a voice note.`} />
      </div>
    )
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain" role="log" aria-live="polite" aria-label={`Conversation with ${partnerName}`}>
        <div className="flex min-h-full flex-col justify-end pb-2">
          <div ref={topSentinel} className="flex h-10 items-center justify-center">
            {hasMore ? (
              <Button variant="ghost" size="sm" onClick={() => void loadOlder()} disabled={loadingOlder}>
                {loadingOlder ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {loadingOlder ? 'Loading…' : 'Load older messages'}
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Beginning of your conversation 💞</span>
            )}
          </div>
          {timeline.map((item) =>
            item.type === 'day' ? (
              <div key={item.key} className="sticky top-1 z-10 my-2 flex justify-center">
                <span className="rounded-full bg-background/90 px-3 py-0.5 text-xs font-medium text-muted-foreground shadow-sm ring-1 ring-border backdrop-blur">{item.label}</span>
              </div>
            ) : (
              <MessageBubble
                key={item.key}
                message={item.message}
                mine={item.mine}
                startsGroup={item.startsGroup}
                endsGroup={item.endsGroup}
                reactions={chat.reactions.get(item.message.id) ?? []}
                meId={userId}
                partnerName={partnerName}
                partnerAvatar={partnerAvatar}
                lookup={lookup}
                highlighted={highlightId === item.message.id}
                {...handlers}
              />
            ),
          )}
          {uploads.map((u) => (
            <UploadBubble key={u.id} upload={u} onRetry={() => chat.retryUpload(u.id)} onDrop={() => chat.dropUpload(u.id)} />
          ))}
        </div>
      </div>
      {showJump && (
        <Button
          size="sm"
          variant="secondary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 gap-1 rounded-full shadow-lg"
          onClick={() => {
            scrollToBottom(true)
            setShowJump(false)
          }}
        >
          <ArrowDown className="h-4 w-4" aria-hidden="true" /> New messages
        </Button>
      )}
    </div>
  )
}
