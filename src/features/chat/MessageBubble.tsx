import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { format } from 'date-fns'
import { AlertCircle, Ban, Check, CheckCheck, Clock, Copy, CornerUpLeft, MoreVertical, Pencil, RotateCw, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Avatar } from '@/components/ui/controls'
import { Textarea } from '@/components/ui/input'
import { cn, errorMessage } from '@/lib/utils'
import { fetchMessage } from '@/api/chat'
import { MessageMedia } from './MessageMedia'
import {
  MAX_BODY_LENGTH,
  QUICK_REACTIONS,
  canDeleteMessage,
  canEditMessage,
  canReplyTo,
  messagePreview,
  receiptOf,
  summarizeReactions,
  type ChatMessage,
  type Reaction,
} from './messageLogic'

export interface BubbleHandlers {
  onReply: (m: ChatMessage) => void
  onReact: (messageId: string, emoji: string) => void
  onEdit: (id: string, body: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onRetry: (id: string) => void
  onDiscard: (id: string) => void
  onJump: (target: Pick<ChatMessage, 'id' | 'created_at'>) => void
  onOpenImage: (url: string) => void
}

interface Props extends BubbleHandlers {
  message: ChatMessage
  mine: boolean
  startsGroup: boolean
  endsGroup: boolean
  reactions: readonly Reaction[]
  meId: string
  partnerName: string
  partnerAvatar: string | null
  lookup: (id: string) => ChatMessage | undefined
  highlighted: boolean
}

function ReplyPreview({ id, lookup, meId, partnerName, mine, onJump }: { id: string; lookup: Props['lookup']; meId: string; partnerName: string; mine: boolean; onJump: Props['onJump'] }) {
  const local = lookup(id)
  const remote = useQuery({ queryKey: ['chat-message', id], queryFn: () => fetchMessage(id), enabled: !local, staleTime: 5 * 60_000 })
  const target = local ?? remote.data ?? null
  const label = !target ? (remote.isLoading ? '…' : 'Original message unavailable') : messagePreview(target) || 'Message'
  const who = target ? (target.sender_id === meId ? 'You' : partnerName) : ''
  return (
    <button
      type="button"
      disabled={!target}
      onClick={() => target && onJump(target)}
      aria-label={target ? `Replying to ${who}: ${label}. Jump to message` : label}
      className={cn(
        'mb-1.5 block w-full min-w-0 max-w-full rounded-lg border-l-4 px-2 py-1 text-left text-xs',
        mine ? 'border-white/70 bg-white/15' : 'border-primary/70 bg-muted',
      )}
    >
      {who && <span className="block font-semibold">{who}</span>}
      <span className="line-clamp-2 break-words opacity-90">{label}</span>
    </button>
  )
}

function Ticks({ message }: { message: ChatMessage }) {
  const r = receiptOf(message)
  if (r === 'sending') return <Clock className="h-3 w-3" role="img" aria-label="Sending" />
  if (r === 'failed') return <AlertCircle className="h-3 w-3 text-destructive" role="img" aria-label="Failed to send" />
  if (r === 'read') return <CheckCheck className="h-3.5 w-3.5 text-sky-300 dark:text-sky-700" role="img" aria-label="Read" />
  return <Check className="h-3.5 w-3.5" role="img" aria-label="Sent" />
}

export function MessageBubble(p: Props) {
  const { message: m, mine } = p
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (m.kind === 'system') {
    return (
      <div id={`msg-${m.id}`} className="my-2 flex justify-center">
        <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">{m.body}</span>
      </div>
    )
  }

  const deleted = Boolean(m.deleted_at)
  const summaries = summarizeReactions(p.reactions, p.meId)
  const time = format(new Date(m.created_at), 'p')
  const fullTime = format(new Date(m.created_at), 'PPpp')
  const hasMedia = !deleted && ['image', 'video', 'voice', 'video_note', 'gif'].includes(m.kind)
  const bare = hasMedia && m.kind === 'video_note'

  async function copy() {
    if (!m.body) return
    try {
      await navigator.clipboard.writeText(m.body)
      toast.success('Copied')
    } catch {
      toast.error("Couldn't copy. Select the text and copy it manually.")
    }
  }

  async function save() {
    setSaving(true)
    setEditError(null)
    try {
      if (draft.trim() !== (m.body ?? '').trim()) await p.onEdit(m.id, draft)
      setEditing(false)
    } catch (e) {
      setEditError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const showMenu = !deleted && !m.status
  const radius = cn(
    'rounded-2xl',
    mine ? cn(!p.startsGroup && 'rounded-tr-md', !p.endsGroup && 'rounded-br-md') : cn(!p.startsGroup && 'rounded-tl-md', !p.endsGroup && 'rounded-bl-md'),
  )

  return (
    <div
      id={`msg-${m.id}`}
      className={cn('group flex items-end gap-2 px-3 sm:px-4', mine ? 'flex-row-reverse' : 'flex-row', p.startsGroup ? 'mt-2' : 'mt-0.5')}
    >
      {!mine && (p.endsGroup ? <Avatar size="sm" name={p.partnerName} src={p.partnerAvatar} className="mb-1" /> : <span className="w-8 shrink-0" aria-hidden />)}

      <div className={cn('flex min-w-0 max-w-[82%] flex-col sm:max-w-[70%]', mine ? 'items-end' : 'items-start')}>
        <div className={cn('flex items-center gap-1', mine ? 'flex-row-reverse' : 'flex-row')}>
          <div
            title={fullTime}
            className={cn(
              'relative min-w-0 break-words px-3 py-2 text-sm shadow-sm transition-shadow',
              radius,
              bare && 'bg-transparent p-0 shadow-none',
              !bare &&
                (deleted
                  ? 'border border-dashed bg-transparent text-muted-foreground shadow-none'
                  : mine
                    ? 'bg-gradient-to-br from-brand-burgundy to-brand-rose text-white dark:from-brand-rose dark:to-brand-lavender dark:text-brand-charcoal'
                    : 'border bg-card text-card-foreground'),
              m.status === 'failed' && 'ring-1 ring-destructive',
              p.highlighted && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
            )}
          >
            {m.reply_to_id && !deleted && (
              <ReplyPreview id={m.reply_to_id} lookup={p.lookup} meId={p.meId} partnerName={p.partnerName} mine={mine} onJump={p.onJump} />
            )}

            {deleted ? (
              <span className="flex items-center gap-1.5 italic">
                <Ban className="h-3.5 w-3.5" aria-hidden /> Message deleted
              </span>
            ) : editing ? (
              <div className="w-64 max-w-full space-y-2 text-foreground">
                <Textarea
                  autoFocus
                  value={draft}
                  maxLength={MAX_BODY_LENGTH}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setEditing(false)
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      void save()
                    }
                  }}
                  aria-label="Edit message"
                  aria-invalid={Boolean(editError)}
                  className="min-h-[72px] bg-background text-sm"
                />
                {editError && (
                  <p role="alert" className="text-xs text-destructive">
                    {editError}
                  </p>
                )}
                <div className="flex justify-end gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
                    Cancel
                  </Button>
                  <Button size="sm" variant="gradient" onClick={save} loading={saving} disabled={!draft.trim()}>
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {hasMedia && <MessageMedia message={m} mine={mine} onOpenImage={p.onOpenImage} />}
                {m.kind === 'text' && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>}
              </>
            )}

            {!bare && !editing && (
              <span className={cn('mt-1 flex items-center justify-end gap-1 text-[10px] leading-none', mine && !deleted ? 'opacity-80' : 'text-muted-foreground')}>
                {m.edited_at && !deleted && <span>edited</span>}
                <time dateTime={m.created_at}>{time}</time>
                {mine && !deleted && <Ticks message={m} />}
              </span>
            )}
          </div>

          {showMenu && !editing && (
            <Menu.Root>
              <Menu.Trigger asChild>
                <button
                  type="button"
                  aria-label="Message actions"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition hover:bg-accent focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-60"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden />
                </button>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content
                  align={mine ? 'end' : 'start'}
                  sideOffset={4}
                  className="z-50 min-w-44 animate-pop-in rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-xl"
                >
                  <div className="flex items-center justify-between gap-0.5 px-1 py-1" role="group" aria-label="React">
                    {QUICK_REACTIONS.map((emoji) => (
                      <Menu.Item
                        key={emoji}
                        onSelect={() => p.onReact(m.id, emoji)}
                        aria-label={`React with ${emoji}`}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-lg outline-none data-[highlighted]:bg-accent"
                      >
                        {emoji}
                      </Menu.Item>
                    ))}
                  </div>
                  <Menu.Separator className="my-1 h-px bg-border" />
                  {canReplyTo(m) && (
                    <MenuRow icon={CornerUpLeft} label="Reply" onSelect={() => p.onReply(m)} />
                  )}
                  {m.body && <MenuRow icon={Copy} label="Copy text" onSelect={() => void copy()} />}
                  {canEditMessage(m, p.meId) && (
                    <MenuRow
                      icon={Pencil}
                      label="Edit"
                      onSelect={() => {
                        setDraft(m.body ?? '')
                        setEditError(null)
                        setEditing(true)
                      }}
                    />
                  )}
                  {canDeleteMessage(m, p.meId) && <MenuRow icon={Trash2} label="Delete" destructive onSelect={() => setConfirmDelete(true)} />}
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          )}
        </div>

        {summaries.length > 0 && !deleted && (
          <div className={cn('-mt-1 flex flex-wrap gap-1', mine ? 'justify-end pr-1' : 'justify-start pl-1')}>
            {summaries.map((s) => (
              <button
                key={s.emoji}
                type="button"
                aria-pressed={s.mine}
                aria-label={`${s.emoji} ${s.count} ${s.count === 1 ? 'reaction' : 'reactions'}${s.mine ? ', including yours' : ''}. Toggle`}
                onClick={() => p.onReact(m.id, s.emoji)}
                className={cn(
                  'flex items-center gap-1 rounded-full border bg-card px-1.5 py-0.5 text-xs shadow-sm transition hover:scale-105',
                  s.mine && 'border-primary/60 bg-accent',
                )}
              >
                <span>{s.emoji}</span>
                {s.count > 1 && <span className="tabular-nums">{s.count}</span>}
              </button>
            ))}
          </div>
        )}

        {m.status === 'failed' && (
          <div role="alert" className="mt-1 flex items-center gap-2 text-xs text-destructive">
            <span>Not sent.</span>
            <button type="button" onClick={() => p.onRetry(m.id)} className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
              <RotateCw className="h-3 w-3" aria-hidden /> Retry
            </button>
            <button type="button" onClick={() => p.onDiscard(m.id)} className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2">
              <X className="h-3 w-3" aria-hidden /> Discard
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this message?"
        description="It will be replaced with “Message deleted” for both of you. This can't be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          try {
            await p.onDelete(m.id)
          } catch (e) {
            toast.error(errorMessage(e))
          }
        }}
      />
    </div>
  )
}

function MenuRow({ icon: Icon, label, onSelect, destructive }: { icon: typeof Copy; label: string; onSelect: () => void; destructive?: boolean }) {
  return (
    <Menu.Item
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-accent',
        destructive && 'text-destructive data-[highlighted]:bg-destructive/10',
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {label}
    </Menu.Item>
  )
}
