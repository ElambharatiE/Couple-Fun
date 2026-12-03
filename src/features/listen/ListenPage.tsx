import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Headphones } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import {
  addPlaylistItem, createPlaylist, deletePlaylist, fetchListenSession, listenRowToState, listPlaylistItems, listPlaylists, removePlaylistItem,
  subscribeListenSession, subscribePlaylistItems, updateItemPositions, upsertListenSession, type Playlist, type PlaylistItem,
} from '@/api/listen'
import { NowPlaying } from './NowPlaying'
import { PlaylistPanel } from './PlaylistPanel'
import type { NewItemDraft } from './AddItemForm'
import type { PlayerAdapter } from './playerAdapter'
import { moveItem, nextItemId, nextPosition, positionUpdates, previousItemId } from './playlistOps'
import { youtubeIdOf } from './listenModel'
import { usePlaybackSync, type PlaybackSync } from './usePlaybackSync'
import type { SyncState } from './syncCore'

export default function ListenPage() {
  const { coupleId, userId, partnerId, partner } = useActiveCouple()
  const qc = useQueryClient()
  const partnerName = partner?.display_name ?? 'Your partner'
  const adapterRef = useRef<PlayerAdapter | null>(null)
  const [pickedPlaylistId, setPickedPlaylistId] = useState<string | null>(null)

  const playlistsQuery = useQuery({ queryKey: ['playlists', coupleId], queryFn: () => listPlaylists(coupleId) })
  const itemsQuery = useQuery({ queryKey: ['playlist-items', coupleId], queryFn: () => listPlaylistItems(coupleId) })
  const sessionQuery = useQuery({
    queryKey: ['listen-session', coupleId],
    queryFn: () => fetchListenSession(coupleId),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  const playlists = useMemo<Playlist[]>(() => playlistsQuery.data ?? [], [playlistsQuery.data])
  const allItems = useMemo<PlaylistItem[]>(() => itemsQuery.data ?? [], [itemsQuery.data])
  const itemsRef = useRef(allItems)
  useEffect(() => {
    itemsRef.current = allItems
  }, [allItems])

  useEffect(
    () =>
      subscribePlaylistItems(coupleId, () => {
        void qc.invalidateQueries({ queryKey: ['playlist-items', coupleId] })
        void qc.invalidateQueries({ queryKey: ['playlists', coupleId] })
      }),
    [coupleId, qc],
  )

  const initial = useMemo(() => (sessionQuery.data ? listenRowToState(sessionQuery.data) : null), [sessionQuery.data])
  const subscribeRemote = useCallback((onState: (s: SyncState) => void) => subscribeListenSession(coupleId, onState), [coupleId])
  const persist = useCallback(
    async (s: SyncState) => {
      const item = itemsRef.current.find((i) => i.id === s.scope)
      await upsertListenSession(coupleId, userId, item?.playlist_id ?? null, s)
    },
    [coupleId, userId],
  )

  // `onEnded` is needed by the hook but needs the hook's `publish`, so it goes through a ref.
  const publishRef = useRef<PlaybackSync['publish'] | null>(null)
  const playItem = useCallback((item: PlaylistItem) => {
    publishRef.current?.({ scope: item.id, positionMs: 0, isPlaying: youtubeIdOf(item) !== null })
  }, [])

  const handleEnded = useCallback(
    (scope: string | null) => {
      const current = itemsRef.current.find((i) => i.id === scope)
      const queue = itemsRef.current.filter((i) => i.playlist_id === current?.playlist_id)
      const nextId = current ? nextItemId(queue, current.id) : null
      const nextItem = nextId ? itemsRef.current.find((i) => i.id === nextId) : undefined
      if (nextItem) playItem(nextItem)
      else publishRef.current?.({ isPlaying: false, positionMs: 0 })
    },
    [playItem],
  )

  const sync = usePlaybackSync({
    coupleId,
    userId,
    partnerId,
    channelSuffix: 'listen',
    ready: !sessionQuery.isPending,
    initial,
    adapterRef,
    persist,
    subscribeRemote,
    onEnded: handleEnded,
    onPersistError: () => toast.error("Couldn't save the playback position – you're still in sync live.", { id: 'listen-persist' }),
  })
  useEffect(() => {
    publishRef.current = sync.publish
  }, [sync.publish])

  const onAdapter = useCallback((adapter: PlayerAdapter | null) => {
    adapterRef.current = adapter
  }, [])

  const currentItem = allItems.find((i) => i.id === sync.state.scope) ?? null
  const activePlaylistId = playlists.some((p) => p.id === pickedPlaylistId) ? pickedPlaylistId : (currentItem?.playlist_id ?? playlists[0]?.id ?? null)
  const items = useMemo(() => allItems.filter((i) => i.playlist_id === activePlaylistId), [allItems, activePlaylistId])
  const currentQueue = currentItem ? allItems.filter((i) => i.playlist_id === currentItem.playlist_id) : []

  const refresh = useCallback(async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['playlists', coupleId] }), qc.invalidateQueries({ queryKey: ['playlist-items', coupleId] })])
  }, [coupleId, qc])

  const addedByName = (id: string | null) => (id === userId ? 'you' : id === partnerId ? partnerName : 'someone')

  const onAddItem = async (draft: NewItemDraft) => {
    if (!activePlaylistId) throw new Error('Create a playlist first.')
    const item = await addPlaylistItem({
      coupleId,
      playlistId: activePlaylistId,
      userId,
      title: draft.title,
      artist: draft.artist,
      provider: draft.parsed.provider,
      url: draft.parsed.url,
      externalId: draft.parsed.externalId,
      position: nextPosition(items),
    })
    await refresh()
    toast.success(`Added “${item.title}”`)
  }

  const onMove = async (index: number, delta: -1 | 1) => {
    const reordered = moveItem(items, index, index + delta)
    const updates = positionUpdates(items, reordered)
    if (updates.length === 0) return
    const positions = new Map(updates.map((u) => [u.id, u.position]))
    qc.setQueryData<PlaylistItem[]>(['playlist-items', coupleId], (old) =>
      (old ?? []).map((i) => (positions.has(i.id) ? { ...i, position: positions.get(i.id) ?? i.position } : i)).sort((a, b) => a.position - b.position),
    )
    try {
      await updateItemPositions(updates)
    } catch (e) {
      toast.error(errorMessage(e))
    }
    await refresh()
  }

  const onRemove = async (item: PlaylistItem) => {
    try {
      await removePlaylistItem(item.id)
      if (sync.state.scope === item.id) sync.publish({ scope: null, isPlaying: false, positionMs: 0 })
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const onCreatePlaylist = async (name: string) => {
    try {
      const created = await createPlaylist(coupleId, userId, name)
      setPickedPlaylistId(created.id)
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e))
      throw e
    }
  }

  const onDeletePlaylist = async (playlist: Playlist) => {
    try {
      await deletePlaylist(playlist.id)
      if (currentItem?.playlist_id === playlist.id) sync.publish({ scope: null, isPlaying: false, positionMs: 0 })
      setPickedPlaylistId(null)
      await refresh()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const onPlay = (item: PlaylistItem) => {
    if (item.id === sync.state.scope && youtubeIdOf(item)) sync.publish({ isPlaying: !sync.state.isPlaying })
    else playItem(item)
  }

  const onPrev = () => {
    const prevId = currentItem ? previousItemId(currentQueue, currentItem.id) : null
    const prevItem = prevId ? allItems.find((i) => i.id === prevId) : undefined
    if (sync.clock.positionMs > 4000 || !prevItem) sync.publish({ positionMs: 0 })
    else playItem(prevItem)
  }

  const onNext = () => {
    const nextId = currentItem ? nextItemId(currentQueue, currentItem.id) : null
    const nextItem = nextId ? allItems.find((i) => i.id === nextId) : undefined
    if (nextItem) playItem(nextItem)
    else sync.publish({ isPlaying: false, positionMs: 0 })
  }

  const loadError = playlistsQuery.error ?? itemsQuery.error

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        icon={Headphones}
        title="Listen together"
        description="Build a shared playlist and press play – YouTube songs play in sync on both of your screens."
      />
      {(playlistsQuery.isLoading || itemsQuery.isLoading) && <ListSkeleton />}
      {loadError && (
        <ErrorState
          error={loadError}
          title="Couldn't load your playlists"
          onRetry={() => {
            void playlistsQuery.refetch()
            void itemsQuery.refetch()
          }}
        />
      )}
      {!loadError && playlistsQuery.data && itemsQuery.data && (
        <div className="space-y-5">
          <NowPlaying
            item={currentItem}
            sync={sync}
            partnerName={partnerName}
            hasPrev={currentItem !== null && previousItemId(currentQueue, currentItem.id) !== null}
            hasNext={currentItem !== null && nextItemId(currentQueue, currentItem.id) !== null}
            onAdapter={onAdapter}
            onPrev={onPrev}
            onNext={onNext}
          />
          <PlaylistPanel
            playlists={playlists}
            selectedId={activePlaylistId}
            items={items}
            currentItemId={sync.state.scope}
            isPlaying={sync.state.isPlaying}
            addedByName={addedByName}
            onSelect={setPickedPlaylistId}
            onCreatePlaylist={onCreatePlaylist}
            onDeletePlaylist={onDeletePlaylist}
            onAddItem={onAddItem}
            onPlay={onPlay}
            onMove={(i, d) => void onMove(i, d)}
            onRemove={(item) => void onRemove(item)}
          />
          <p className="text-xs text-muted-foreground">
            Spotify, Apple Music and SoundCloud links are kept in your queue and open in their own apps – synced playback is only available for YouTube in this build.
          </p>
        </div>
      )}
    </div>
  )
}
