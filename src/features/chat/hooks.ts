import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { getSupabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/utils'
import { useAuth } from '@/providers/AuthProvider'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'
import { baseMime, fetchMedia, mediaKindOf, uploadCoupleMedia, validateMediaFile } from '@/api/media'
import { blockUser, fetchBlocks, unblockUser } from '@/api/profile'
import {
  addReaction,
  deleteMessage,
  editMessage,
  fetchLastMessage,
  fetchMessage,
  fetchMessagePage,
  fetchReactionsFor,
  fetchUnreadCount,
  isDuplicateError,
  markMessagesRead,
  removeReaction,
  sendMessage,
  type NewMessage,
} from '@/api/chat'
import type { Row } from '@/types/database'
import {
  EMPTY_CACHE,
  addReactionLocal,
  applyMessageUpdate,
  buildOptimisticMessage,
  hasReaction,
  mergeLatestPage,
  mergeOlderPage,
  messagePreview,
  normalizeBody,
  oldestCursor,
  reactionsByMessage,
  reconcileSent,
  removeMessage,
  removeReactionLocal,
  sendErrorMessage,
  setMessageStatus,
  upsertMessage,
  type ChatCache,
  type ChatMessage,
  type Reaction,
} from './messageLogic'

export const chatKey = (coupleId: string) => ['messages', coupleId] as const
const mediaKey = (id: string) => ['chat-media', id] as const
const unreadKey = (coupleId: string, userId: string) => ['chat-unread', coupleId, userId] as const
const lastKey = (coupleId: string) => ['chat-last', coupleId] as const

// Shared realtime hub ------------------------------------------------------------------------------

interface LiveListener {
  onMessage?: (type: 'INSERT' | 'UPDATE', row: Row<'messages'>) => void
  onReaction?: (type: 'INSERT' | 'DELETE', row: Partial<Reaction>) => void
  onMembers?: () => void
  onSubscribed?: () => void
}

interface Hub {
  channel: RealtimeChannel
  listeners: Set<LiveListener>
}

const hubs = new Map<string, Hub>()
let hubSeq = 0

/** One postgres_changes channel per couple, shared by every chat hook (chat page, unread badge, last message). */
function retainChatLive(coupleId: string, listener: LiveListener): () => void {
  let hub = hubs.get(coupleId)
  if (!hub) {
    const listeners = new Set<LiveListener>()
    const emit = (fn: (l: LiveListener) => void) => listeners.forEach(fn)
    const filter = `couple_id=eq.${coupleId}`
    const channel = getSupabase()
      .channel(`chat-live:${coupleId}:${++hubSeq}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (p) =>
        emit((l) => l.onMessage?.('INSERT', p.new as Row<'messages'>)),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter }, (p) =>
        emit((l) => l.onMessage?.('UPDATE', p.new as Row<'messages'>)),
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions', filter }, (p) =>
        emit((l) => l.onReaction?.('INSERT', p.new as Reaction)),
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions', filter }, (p) =>
        emit((l) => l.onReaction?.('DELETE', p.old as Partial<Reaction>)),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'couple_members', filter }, () => emit((l) => l.onMembers?.()))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') emit((l) => l.onSubscribed?.())
      })
    hub = { channel, listeners }
    hubs.set(coupleId, hub)
  }
  hub.listeners.add(listener)
  const current = hub
  return () => {
    current.listeners.delete(listener)
    if (current.listeners.size === 0) {
      if (hubs.get(coupleId) === current) hubs.delete(coupleId)
      void getSupabase().removeChannel(current.channel)
    }
  }
}

function useLive(coupleId: string | null | undefined, listener: LiveListener) {
  const ref = useRef(listener)
  useEffect(() => {
    ref.current = listener
  })
  useEffect(() => {
    if (!coupleId) return
    const proxy: LiveListener = {
      onMessage: (t, r) => ref.current.onMessage?.(t, r),
      onReaction: (t, r) => ref.current.onReaction?.(t, r),
      onMembers: () => ref.current.onMembers?.(),
      onSubscribed: () => ref.current.onSubscribed?.(),
    }
    return retainChatLive(coupleId, proxy)
  }, [coupleId])
}

// Media cache --------------------------------------------------------------------------------------

async function primeMedia(qc: QueryClient, messages: readonly ChatMessage[]): Promise<void> {
  const ids = [...new Set(messages.map((m) => m.media_id).filter((id): id is string => Boolean(id) && !qc.getQueryData(mediaKey(id as string))))]
  if (ids.length === 0) return
  try {
    for (const row of await fetchMedia(ids)) qc.setQueryData(mediaKey(row.id), row)
  } catch {
    // Media rows are fetched lazily per bubble as a fallback.
  }
}

export function useMediaRow(mediaId: string | null | undefined) {
  return useQuery({
    queryKey: mediaKey(mediaId ?? ''),
    queryFn: async () => (await fetchMedia([mediaId as string]))[0] ?? null,
    enabled: Boolean(mediaId),
    staleTime: Infinity,
  })
}

// Unread / last message (usable anywhere inside the providers) -----------------------------------------

/** Partner messages that have not been read yet. Updates in realtime. */
export function useUnreadCount(): number {
  const { user } = useAuth()
  const { coupleId, status } = useCouple()
  const qc = useQueryClient()
  const userId = user?.id ?? null
  const active = status === 'active' && Boolean(coupleId) && Boolean(userId)
  const query = useQuery({
    queryKey: unreadKey(coupleId ?? '', userId ?? ''),
    queryFn: () => fetchUnreadCount(coupleId as string, userId as string),
    enabled: active,
    staleTime: 30_000,
  })
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['chat-unread'] })
  }, [qc])
  useLive(active ? coupleId : null, { onMessage: refresh, onMembers: refresh, onSubscribed: refresh })
  return query.data ?? 0
}

/** Most recent message in the chat (for dashboard cards). Updates in realtime. */
export function useLastMessage() {
  const { user } = useAuth()
  const { coupleId, status } = useCouple()
  const qc = useQueryClient()
  const active = status === 'active' && Boolean(coupleId)
  const query = useQuery({
    queryKey: lastKey(coupleId ?? ''),
    queryFn: () => fetchLastMessage(coupleId as string),
    enabled: active,
    staleTime: 30_000,
  })
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['chat-last'] })
  }, [qc])
  useLive(active ? coupleId : null, { onMessage: refresh, onSubscribed: refresh })
  const message = query.data ?? null
  return { ...query, message, preview: message ? messagePreview(message) : '', fromMe: message ? message.sender_id === user?.id : false }
}

// Chat state ---------------------------------------------------------------------------------------

export type UploadKind = 'image' | 'video' | 'voice' | 'video_note'

export interface PendingUpload {
  id: string
  kind: UploadKind
  name: string
  blob: Blob
  durationMs: number | null
  replyToId: string | null
  previewUrl: string | null
  status: 'uploading' | 'failed'
  error?: string
}

export function useChat() {
  const { coupleId, userId, partnerId } = useActiveCouple()
  const qc = useQueryClient()
  const key = useMemo(() => chatKey(coupleId), [coupleId])
  const [loadingOlder, setLoadingOlder] = useState(false)
  const loadingRef = useRef(false)
  const [uploads, setUploads] = useState<PendingUpload[]>([])
  const uploadsRef = useRef(uploads)
  useEffect(() => {
    uploadsRef.current = uploads
  }, [uploads])

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<ChatCache> => {
      const page = await fetchMessagePage(coupleId)
      const [reactions] = await Promise.all([fetchReactionsFor(coupleId, page.messages.map((m) => m.id)), primeMedia(qc, page.messages)])
      return mergeLatestPage(qc.getQueryData<ChatCache>(key), page, reactions)
    },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  const update = useCallback(
    (fn: (c: ChatCache) => ChatCache) => {
      qc.setQueryData<ChatCache>(key, (prev) => fn(prev ?? EMPTY_CACHE))
    },
    [qc, key],
  )

  const catchUp = useCallback(() => {
    void qc.invalidateQueries({ queryKey: key })
  }, [qc, key])

  // Realtime: new/updated messages and reactions -------------------------------------------------
  useLive(coupleId, {
    onMessage: (type, row) => {
      void primeMedia(qc, [row])
      if (type === 'INSERT') update((c) => ({ ...c, messages: upsertMessage(c.messages, row) }))
      else update((c) => ({ ...c, messages: applyMessageUpdate(c.messages, row) }))
    },
    onReaction: (type, r) => {
      if (!r.message_id || !r.user_id || !r.emoji) {
        catchUp()
        return
      }
      const key3 = { message_id: r.message_id, user_id: r.user_id, emoji: r.emoji }
      if (type === 'INSERT') update((c) => ({ ...c, reactions: addReactionLocal(c.reactions, r as Reaction) }))
      else update((c) => ({ ...c, reactions: removeReactionLocal(c.reactions, key3) }))
    },
    onSubscribed: catchUp,
  })

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') catchUp()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', catchUp)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', catchUp)
    }
  }, [catchUp])

  const cache = query.data ?? EMPTY_CACHE

  // Pagination ---------------------------------------------------------------------------------
  const loadOlder = useCallback(async (): Promise<boolean> => {
    const cur = qc.getQueryData<ChatCache>(key)
    const cursor = cur ? oldestCursor(cur.messages) : undefined
    if (!cur?.hasMore || !cursor || loadingRef.current) return false
    loadingRef.current = true
    setLoadingOlder(true)
    try {
      const page = await fetchMessagePage(coupleId, cursor)
      const [reactions] = await Promise.all([fetchReactionsFor(coupleId, page.messages.map((m) => m.id)), primeMedia(qc, page.messages)])
      update((c) => mergeOlderPage(c, page, reactions))
      return page.messages.length > 0
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't load older messages."))
      return false
    } finally {
      loadingRef.current = false
      setLoadingOlder(false)
    }
  }, [qc, key, coupleId, update])

  /** Loads older pages until the message created at `createdAt` is in memory (bounded). */
  const ensureLoaded = useCallback(
    async (messageId: string, createdAt: string): Promise<boolean> => {
      for (let i = 0; i < 40; i++) {
        const cur = qc.getQueryData<ChatCache>(key)
        if (cur?.messages.some((m) => m.id === messageId)) return true
        const cursor = cur ? oldestCursor(cur.messages) : undefined
        if (!cur?.hasMore || !cursor || Date.parse(cursor) <= Date.parse(createdAt)) return false
        if (!(await loadOlder())) {
          if (loadingRef.current) await new Promise((r) => setTimeout(r, 150))
          else return false
        }
      }
      return false
    },
    [qc, key, loadOlder],
  )

  // Sending ------------------------------------------------------------------------------------
  const deliver = useCallback(
    async (m: NewMessage) => {
      try {
        const row = await sendMessage(m)
        update((c) => ({ ...c, messages: reconcileSent(c.messages, m.id, row) }))
        void qc.invalidateQueries({ queryKey: lastKey(coupleId) })
      } catch (e) {
        if (isDuplicateError(e)) {
          const row = await fetchMessage(m.id).catch(() => null)
          if (row) {
            update((c) => ({ ...c, messages: reconcileSent(c.messages, m.id, row) }))
            return
          }
        }
        update((c) => ({ ...c, messages: setMessageStatus(c.messages, m.id, 'failed') }))
        toast.error(sendErrorMessage(e))
      }
    },
    [qc, coupleId, update],
  )

  const send = useCallback(
    (input: Pick<NewMessage, 'kind' | 'body' | 'mediaId' | 'gifUrl' | 'replyToId'>) => {
      const m: NewMessage = { id: crypto.randomUUID(), coupleId, senderId: userId, ...input }
      update((c) => ({ ...c, messages: upsertMessage(c.messages, buildOptimisticMessage({ ...m })) }))
      return deliver(m)
    },
    [coupleId, userId, update, deliver],
  )

  const sendText = useCallback(
    (body: string, replyToId?: string | null) => {
      const text = normalizeBody(body)
      if (!text) return Promise.resolve()
      return send({ kind: 'text', body: text, replyToId: replyToId ?? null })
    },
    [send],
  )

  const sendGif = useCallback((url: string, replyToId?: string | null) => send({ kind: 'gif', gifUrl: url, replyToId: replyToId ?? null }), [send])

  const retry = useCallback(
    (id: string) => {
      const m = qc.getQueryData<ChatCache>(key)?.messages.find((x) => x.id === id)
      if (!m || m.status !== 'failed') return Promise.resolve()
      update((c) => ({ ...c, messages: setMessageStatus(c.messages, id, 'sending') }))
      return deliver({
        id,
        coupleId,
        senderId: userId,
        kind: m.kind as NewMessage['kind'],
        body: m.body,
        mediaId: m.media_id,
        gifUrl: m.gif_url,
        replyToId: m.reply_to_id,
      })
    },
    [qc, key, update, deliver, coupleId, userId],
  )

  const discard = useCallback((id: string) => update((c) => ({ ...c, messages: removeMessage(c.messages, id) })), [update])

  // Auto-retry failed messages once the browser is back online.
  useEffect(() => {
    const onOnline = () => {
      for (const m of qc.getQueryData<ChatCache>(key)?.messages ?? []) if (m.status === 'failed') void retry(m.id)
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [qc, key, retry])

  // Media uploads ------------------------------------------------------------------------------
  const patchUpload = useCallback((id: string, patch: Partial<PendingUpload>) => {
    setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...patch } : u)))
  }, [])

  const dropUpload = useCallback((id: string) => {
    setUploads((list) => {
      const u = list.find((x) => x.id === id)
      if (u?.previewUrl) URL.revokeObjectURL(u.previewUrl)
      return list.filter((x) => x.id !== id)
    })
  }, [])

  const runUpload = useCallback(
    async (u: PendingUpload) => {
      patchUpload(u.id, { status: 'uploading', error: undefined })
      try {
        const media = await uploadCoupleMedia(u.blob, { coupleId, userId, durationMs: u.durationMs ?? undefined })
        qc.setQueryData(mediaKey(media.id), media)
        dropUpload(u.id)
        await send({ kind: u.kind, mediaId: media.id, replyToId: u.replyToId })
      } catch (e) {
        patchUpload(u.id, { status: 'failed', error: errorMessage(e, 'Upload failed.') })
      }
    },
    [coupleId, userId, qc, patchUpload, dropUpload, send],
  )

  const sendMedia = useCallback(
    async (blob: Blob, kind: UploadKind, opts: { name?: string; durationMs?: number | null; replyToId?: string | null } = {}) => {
      const problem = validateMediaFile({ type: baseMime(blob.type), size: blob.size })
      if (problem) {
        toast.error(problem)
        return
      }
      const mk = mediaKindOf(blob.type)
      const ok = kind === 'image' ? mk === 'image' : kind === 'voice' ? mk === 'audio' : mk === 'video'
      if (!ok) {
        toast.error(kind === 'image' ? 'Please choose an image.' : 'That file type does not match.')
        return
      }
      const u: PendingUpload = {
        id: crypto.randomUUID(),
        kind,
        name: opts.name ?? (kind === 'voice' ? 'Voice message' : kind === 'video_note' ? 'Video message' : kind === 'image' ? 'Photo' : 'Video'),
        blob,
        durationMs: opts.durationMs ?? null,
        replyToId: opts.replyToId ?? null,
        previewUrl: kind === 'voice' ? null : URL.createObjectURL(blob),
        status: 'uploading',
      }
      setUploads((list) => [...list, u])
      await runUpload(u)
    },
    [runUpload],
  )

  const retryUpload = useCallback(
    (id: string) => {
      const u = uploadsRef.current.find((x) => x.id === id)
      if (u) void runUpload(u)
    },
    [runUpload],
  )

  useEffect(
    () => () => {
      for (const u of uploadsRef.current) if (u.previewUrl) URL.revokeObjectURL(u.previewUrl)
    },
    [],
  )

  // Edit / delete / react ------------------------------------------------------------------------
  const edit = useCallback(
    async (id: string, body: string) => {
      const text = normalizeBody(body)
      if (!text) throw new Error('A message can’t be empty.')
      const row = await editMessage(id, text)
      update((c) => ({ ...c, messages: applyMessageUpdate(c.messages, row) }))
    },
    [update],
  )

  const remove = useCallback(
    async (id: string) => {
      const row = await deleteMessage(id)
      update((c) => ({ ...c, messages: applyMessageUpdate(c.messages, row) }))
      void qc.invalidateQueries({ queryKey: lastKey(coupleId) })
    },
    [update, qc, coupleId],
  )

  const toggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      const k = { message_id: messageId, user_id: userId, emoji }
      const had = hasReaction(qc.getQueryData<ChatCache>(key)?.reactions ?? [], k)
      const reaction: Reaction = { ...k, couple_id: coupleId, created_at: new Date().toISOString() }
      update((c) => ({ ...c, reactions: had ? removeReactionLocal(c.reactions, k) : addReactionLocal(c.reactions, reaction) }))
      try {
        if (had) await removeReaction({ messageId, userId, emoji })
        else await addReaction({ messageId, coupleId, userId, emoji })
      } catch (e) {
        update((c) => ({ ...c, reactions: had ? addReactionLocal(c.reactions, reaction) : removeReactionLocal(c.reactions, k) }))
        toast.error(errorMessage(e))
      }
    },
    [qc, key, userId, coupleId, update],
  )

  // Blocks -------------------------------------------------------------------------------------
  const blocks = useQuery({ queryKey: ['chat-blocks', userId], queryFn: () => fetchBlocks(userId), staleTime: 30_000 })
  const iBlockedPartner = (blocks.data ?? []).includes(partnerId)
  const setBlocked = useCallback(
    async (blocked: boolean) => {
      try {
        if (blocked) await blockUser(userId, partnerId)
        else await unblockUser(userId, partnerId)
        await qc.invalidateQueries({ queryKey: ['chat-blocks', userId] })
      } catch (e) {
        toast.error(errorMessage(e))
      }
    },
    [qc, userId, partnerId],
  )

  const reactions = useMemo(() => reactionsByMessage(cache.reactions), [cache.reactions])

  // Mark partner messages read while the chat is visible and focused ----------------------------------
  const latestPartnerMessageId = useMemo(() => {
    for (let i = cache.messages.length - 1; i >= 0; i--) {
      const m = cache.messages[i]
      if (m.sender_id !== userId && !m.deleted_at) return m.id
    }
    return null
  }, [cache.messages, userId])

  useEffect(() => {
    if (!latestPartnerMessageId) return
    let last = 0
    const run = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      if (Date.now() - last < 1500) return
      last = Date.now()
      markMessagesRead()
        .then(() => qc.invalidateQueries({ queryKey: ['chat-unread'] }))
        .catch(() => undefined)
    }
    run()
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [latestPartnerMessageId, qc])

  return {
    coupleId,
    userId,
    partnerId,
    messages: cache.messages as readonly ChatMessage[],
    reactions,
    hasMore: cache.hasMore,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    loadingOlder,
    loadOlder,
    ensureLoaded,
    sendText,
    sendGif,
    sendMedia,
    retry,
    discard,
    uploads,
    retryUpload,
    dropUpload,
    edit,
    remove,
    toggleReaction,
    iBlockedPartner,
    setBlocked,
  }
}

export type ChatApi = ReturnType<typeof useChat>
