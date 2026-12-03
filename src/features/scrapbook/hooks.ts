import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createScrapbookItem,
  createScrapbookPage,
  deleteScrapbookItem,
  deleteScrapbookPage,
  fetchDrawings,
  fetchPhotoLibrary,
  fetchScrapbook,
  updateScrapbookItem,
  updateScrapbookPage,
  type NewScrapbookItem,
  type ScrapbookData,
  type ScrapbookItemPatch,
} from '@/api/scrapbook'
import { useTableChanges } from '@/features/memories/useTableChanges'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'

export const scrapbookKey = (coupleId: string | null) => ['scrapbook', coupleId] as const

/** Pages and items. Realtime when the tables are published, plus a short poll so partners stay in sync regardless. */
export function useScrapbook() {
  const { coupleId } = useCouple()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: scrapbookKey(coupleId),
    queryFn: () => fetchScrapbook(coupleId as string),
    enabled: Boolean(coupleId),
    refetchInterval: 6_000,
  })
  useTableChanges(coupleId, ['scrapbook_pages', 'scrapbook_items'], () => {
    void queryClient.invalidateQueries({ queryKey: scrapbookKey(coupleId) })
  })
  return query
}

export function usePhotoLibrary(enabled: boolean) {
  const { coupleId } = useCouple()
  return useQuery({ queryKey: ['scrapbook-library', coupleId], queryFn: () => fetchPhotoLibrary(coupleId as string), enabled: enabled && Boolean(coupleId) })
}

export function useDrawings(enabled: boolean) {
  const { coupleId } = useCouple()
  return useQuery({ queryKey: ['scrapbook-drawings', coupleId], queryFn: () => fetchDrawings(coupleId as string), enabled: enabled && Boolean(coupleId) })
}

export function useScrapbookMutations() {
  const { coupleId, userId } = useActiveCouple()
  const queryClient = useQueryClient()
  const key = scrapbookKey(coupleId)
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })

  const createPage = useMutation({
    mutationFn: (v: { title: string; theme: string; position: number }) => createScrapbookPage(coupleId, userId, v),
    onSettled: refresh,
  })
  const updatePage = useMutation({
    mutationFn: (v: { id: string; title?: string; theme?: string }) => updateScrapbookPage(v.id, { title: v.title, theme: v.theme }),
    onSettled: refresh,
  })
  const deletePage = useMutation({ mutationFn: (id: string) => deleteScrapbookPage(id), onSettled: refresh })
  const addItem = useMutation({ mutationFn: (input: NewScrapbookItem) => createScrapbookItem(coupleId, userId, input), onSettled: refresh })

  // Optimistic: the canvas must feel instant while dragging; the server value wins on the next refetch.
  const patchItem = useMutation({
    mutationFn: (v: { id: string; patch: ScrapbookItemPatch }) => updateScrapbookItem(v.id, v.patch),
    onMutate: async (v) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<ScrapbookData>(key)
      if (previous) {
        queryClient.setQueryData<ScrapbookData>(key, { ...previous, items: previous.items.map((i) => (i.id === v.id ? { ...i, ...v.patch } : i)) })
      }
      return { previous }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
    },
    onSettled: refresh,
  })
  const removeItem = useMutation({
    mutationFn: (id: string) => deleteScrapbookItem(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<ScrapbookData>(key)
      if (previous) queryClient.setQueryData<ScrapbookData>(key, { ...previous, items: previous.items.filter((i) => i.id !== id) })
      return { previous }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
    },
    onSettled: refresh,
  })
  return { createPage, updatePage, deletePage, addItem, patchItem, removeItem }
}

/** Items of one page, memoised. */
export function usePageItems(data: ScrapbookData | undefined, pageId: string | null) {
  return useMemo(() => (data && pageId ? data.items.filter((i) => i.page_id === pageId) : []), [data, pageId])
}
