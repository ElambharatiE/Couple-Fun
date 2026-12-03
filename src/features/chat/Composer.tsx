import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { CornerUpLeft, ImagePlus, Mic, Plus, Send, Smile, Video, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { usePresence } from '@/providers/PresenceProvider'
import { cn } from '@/lib/utils'
import { EmojiPanel } from './EmojiPanel'
import { GifPanel } from './GifPanel'
import { VideoNoteDialog } from './VideoNoteDialog'
import { VoiceRecorderBar } from './VoiceRecorderBar'
import type { ChatApi } from './hooks'
import { MAX_BODY_LENGTH, messagePreview, type ChatMessage } from './messageLogic'
import { createTypingNotifier } from './typing'

interface Props {
  chat: ChatApi
  replyTo: ChatMessage | null
  replyName: string
  onClearReply: () => void
  onSent: () => void
}

type Panel = 'emoji' | 'gif' | null

const MAX_HEIGHT = 140

export function Composer({ chat, replyTo, replyName, onClearReply, onSent }: Props) {
  const { setTyping } = usePresence()
  const [text, setText] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const [voice, setVoice] = useState(false)
  const [videoOpen, setVideoOpen] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const typingRef = useRef<ReturnType<typeof createTypingNotifier> | null>(null)

  useEffect(() => {
    const t = createTypingNotifier(setTyping)
    typingRef.current = t
    return () => {
      t.stop()
      typingRef.current = null
    }
  }, [setTyping])

  const resize = useCallback(() => {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
  }, [])

  useEffect(() => {
    resize()
  }, [text, resize])

  useEffect(() => {
    if (replyTo) areaRef.current?.focus()
  }, [replyTo])

  const replyId = replyTo?.id ?? null

  async function submitText() {
    const body = text.trim()
    if (!body) return
    typingRef.current?.stop()
    setText('')
    setPanel(null)
    onClearReply()
    onSent()
    await chat.sendText(body, replyId)
    areaRef.current?.focus()
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void submitText()
    }
  }

  function onChange(e: ChangeEvent<HTMLTextAreaElement>) {
    setText(e.target.value)
    typingRef.current?.input(e.target.value.trim().length > 0)
  }

  function insertEmoji(emoji: string) {
    const el = areaRef.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    const next = text.slice(0, start) + emoji + text.slice(end)
    if (next.length > MAX_BODY_LENGTH) return
    setText(next)
    typingRef.current?.input(true)
    requestAnimationFrame(() => {
      el?.focus()
      const pos = start + emoji.length
      el?.setSelectionRange(pos, pos)
    })
  }

  function attachFile(file: File | undefined) {
    if (!file) return
    const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : null
    if (!kind) {
      toast.error('Choose a photo or a video.')
      return
    }
    onSent()
    void chat.sendMedia(file, kind, { name: file.name, replyToId: replyId })
    onClearReply()
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
    if (file) {
      e.preventDefault()
      attachFile(file)
    }
  }

  if (voice) {
    return (
      <VoiceRecorderBar
        onClose={() => setVoice(false)}
        onSend={(blob, durationMs) => {
          onSent()
          void chat.sendMedia(blob, 'voice', { durationMs, replyToId: replyId })
          onClearReply()
        }}
      />
    )
  }

  const hasText = text.trim().length > 0

  return (
    <div className="border-t bg-card/80 backdrop-blur-xl">
      {replyTo && (
        <div className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2 text-xs animate-fade-in">
          <CornerUpLeft className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Replying to {replyName}</p>
            <p className="truncate text-muted-foreground">{messagePreview(replyTo) || 'Message'}</p>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Cancel reply" onClick={onClearReply}>
            <X />
          </Button>
        </div>
      )}

      {panel === 'emoji' && <EmojiPanel onPick={insertEmoji} />}
      {panel === 'gif' && (
        <GifPanel
          onPick={(url) => {
            setPanel(null)
            onSent()
            void chat.sendGif(url, replyId)
            onClearReply()
          }}
        />
      )}

      <div className="flex items-end gap-1.5 px-2 py-2 sm:px-3">
        <Menu.Root>
          <Menu.Trigger asChild>
            <Button variant="ghost" size="icon" aria-label="Attach or add" className="shrink-0">
              <Plus />
            </Button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content side="top" align="start" sideOffset={8} className="z-50 min-w-48 animate-pop-in rounded-xl border bg-popover p-1 text-sm shadow-xl">
              <Menu.Item onSelect={() => fileRef.current?.click()} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-accent">
                <ImagePlus className="h-4 w-4" aria-hidden /> Photo or video
              </Menu.Item>
              <Menu.Item onSelect={() => setPanel((p) => (p === 'gif' ? null : 'gif'))} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-accent">
                <span className="flex h-4 w-4 items-center justify-center rounded border text-[8px] font-bold" aria-hidden>
                  GIF
                </span>
                GIF
              </Menu.Item>
              <Menu.Item onSelect={() => setVideoOpen(true)} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-accent">
                <Video className="h-4 w-4" aria-hidden /> Video message
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
          className="hidden"
          aria-label="Choose a photo or video"
          onChange={(e) => {
            attachFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        <Button variant="ghost" size="icon" aria-label="Emoji" aria-pressed={panel === 'emoji'} className={cn('shrink-0', panel === 'emoji' && 'bg-accent')} onClick={() => setPanel((p) => (p === 'emoji' ? null : 'emoji'))}>
          <Smile />
        </Button>

        <textarea
          ref={areaRef}
          value={text}
          rows={1}
          maxLength={MAX_BODY_LENGTH}
          placeholder="Write a message…"
          aria-label="Message"
          onChange={onChange}
          onKeyDown={onKeyDown}
          onBlur={() => typingRef.current?.stop()}
          onPaste={onPaste}
          className="max-h-[140px] min-h-10 flex-1 resize-none rounded-2xl border border-input bg-background/70 px-4 py-2.5 text-sm leading-5 placeholder:text-muted-foreground focus-visible:border-ring"
        />

        {hasText ? (
          <Button variant="gradient" size="icon" aria-label="Send message" className="shrink-0" onClick={() => void submitText()}>
            <Send />
          </Button>
        ) : (
          <Button variant="gradient" size="icon" aria-label="Record voice message" className="shrink-0" onClick={() => setVoice(true)}>
            <Mic />
          </Button>
        )}
      </div>
      {text.length > MAX_BODY_LENGTH - 200 && (
        <p className="px-4 pb-1 text-right text-[11px] text-muted-foreground" role="status">
          {text.length}/{MAX_BODY_LENGTH}
        </p>
      )}

      <VideoNoteDialog
        open={videoOpen}
        onOpenChange={setVideoOpen}
        onSend={(blob, durationMs) => {
          onSent()
          void chat.sendMedia(blob, 'video_note', { durationMs, replyToId: replyId })
          onClearReply()
        }}
      />
    </div>
  )
}
