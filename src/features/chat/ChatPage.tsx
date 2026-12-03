import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Ban, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { useCouple } from '@/providers/CoupleProvider'
import { ChatHeader } from './ChatHeader'
import { ChatSearch } from './ChatSearch'
import { Composer } from './Composer'
import { useChat } from './hooks'
import type { BubbleHandlers } from './MessageBubble'
import { ImageLightbox } from './MessageMedia'
import { MessageList } from './MessageList'
import type { ChatMessage } from './messageLogic'

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export default function ChatPage() {
  const chat = useChat()
  const { partner } = useCouple()
  const partnerName = partner?.display_name ?? 'Your person'
  const partnerAvatar = useAvatarUrl(partner?.avatar_path)
  const online = useOnline()

  const [searchOpen, setSearchOpen] = useState(false)
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current)
    },
    [],
  )

  const { ensureLoaded, remove, edit, toggleReaction, retry, discard } = chat

  const jumpTo = useCallback(
    async (target: Pick<ChatMessage, 'id' | 'created_at'>) => {
      const found = await ensureLoaded(target.id, target.created_at)
      if (!found) return
      // Wait a frame so freshly loaded rows are in the DOM.
      requestAnimationFrame(() => {
        document.getElementById(`msg-${target.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        setHighlightId(target.id)
        if (highlightTimer.current) clearTimeout(highlightTimer.current)
        highlightTimer.current = setTimeout(() => setHighlightId(null), 2000)
      })
    },
    [ensureLoaded],
  )

  const handlers = useMemo<BubbleHandlers>(
    () => ({
      onReply: setReplyTo,
      onReact: (id, emoji) => void toggleReaction(id, emoji),
      onEdit: edit,
      onDelete: remove,
      onRetry: (id) => void retry(id),
      onDiscard: discard,
      onJump: (t) => void jumpTo(t),
      onOpenImage: setLightbox,
    }),
    [toggleReaction, edit, remove, retry, discard, jumpTo],
  )

  return (
    <section
      aria-label="Chat"
      className="mx-auto flex h-[calc(100dvh-7.5rem)] w-full max-w-3xl flex-col overflow-hidden bg-background/60 sm:rounded-2xl sm:border sm:shadow-sm md:h-[calc(100dvh-5.5rem)]"
    >
      <ChatHeader searchOpen={searchOpen} onToggleSearch={() => setSearchOpen((v) => !v)} callsDisabled={chat.iBlockedPartner} />
      {searchOpen && (
        <ChatSearch
          coupleId={chat.coupleId}
          messages={chat.messages}
          meId={chat.userId}
          partnerName={partnerName}
          onClose={() => setSearchOpen(false)}
          onPick={(m) => {
            setSearchOpen(false)
            void jumpTo(m)
          }}
        />
      )}
      {!online && (
        <div role="status" className="flex items-center justify-center gap-2 bg-amber-100 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" /> You’re offline. Messages will be retried when you’re back.
        </div>
      )}

      <MessageList chat={chat} partnerName={partnerName} partnerAvatar={partnerAvatar} highlightId={highlightId} handlers={handlers} />

      {chat.iBlockedPartner ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-card/80 px-4 py-3 text-sm" role="status">
          <span className="flex items-center gap-2 text-muted-foreground">
            <Ban className="h-4 w-4" aria-hidden="true" /> You blocked {partnerName}. Unblock to send messages or call.
          </span>
          <Button size="sm" variant="outline" onClick={() => void chat.setBlocked(false)}>
            Unblock
          </Button>
        </div>
      ) : (
        <Composer chat={chat} replyTo={replyTo} replyName={replyTo?.sender_id === chat.userId ? 'yourself' : partnerName} onClearReply={() => setReplyTo(null)} onSent={() => setReplyTo(null)} />
      )}

      <ImageLightbox url={lightbox} onClose={() => setLightbox(null)} />
    </section>
  )
}
