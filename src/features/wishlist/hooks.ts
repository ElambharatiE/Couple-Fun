import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  claimWishlistItem,
  createWishlistItem,
  deleteWishlistItem,
  fetchWishlistClaims,
  fetchWishlistItems,
  setClaimStatus,
  unclaimWishlistItem,
  updateWishlistItem,
  type ClaimStatus,
  type WishlistInput,
} from '@/api/wishlist'
import { useTableChanges } from '@/features/memories/useTableChanges'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { readableItems, visibleClaims, type WishlistClaim, type WishlistItem } from './logic'

export const wishlistKey = (coupleId: string | null) => ['wishlist', coupleId] as const

export function useWishlist() {
  const { coupleId, couple, userId } = useActiveCouple()
  const queryClient = useQueryClient()
  const enabled = Boolean(coupleId)

  const items = useQuery({
    queryKey: [...wishlistKey(coupleId), 'items'],
    queryFn: () => fetchWishlistItems(coupleId),
    enabled,
    refetchInterval: 60_000,
  })
  const claims = useQuery({
    queryKey: [...wishlistKey(coupleId), 'claims'],
    queryFn: () => fetchWishlistClaims(coupleId),
    enabled,
    refetchInterval: 60_000,
  })
  useTableChanges(coupleId, ['wishlist_items', 'wishlist_item_claims'], () => {
    void queryClient.invalidateQueries({ queryKey: wishlistKey(coupleId) })
  })

  const readable = useMemo<WishlistItem[]>(() => readableItems(items.data ?? [], userId), [items.data, userId])
  const claimMap = useMemo<Map<string, WishlistClaim>>(
    () => visibleClaims(claims.data ?? [], readable, userId, couple.surprise_gifts),
    [claims.data, readable, userId, couple.surprise_gifts],
  )
  return { items: readable, claims: claimMap, query: items, claimsQuery: claims }
}

export function useWishlistMutations() {
  const { coupleId, userId } = useActiveCouple()
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: wishlistKey(coupleId) })

  const create = useMutation({ mutationFn: (input: WishlistInput) => createWishlistItem(coupleId, userId, input), onSettled: refresh })
  const update = useMutation({ mutationFn: (v: { id: string; input: WishlistInput }) => updateWishlistItem(v.id, v.input), onSettled: refresh })
  const remove = useMutation({ mutationFn: (id: string) => deleteWishlistItem(id), onSettled: refresh })
  const claim = useMutation({ mutationFn: (itemId: string) => claimWishlistItem(coupleId, itemId, userId), onSettled: refresh })
  const setStatus = useMutation({ mutationFn: (v: { itemId: string; status: ClaimStatus }) => setClaimStatus(v.itemId, v.status), onSettled: refresh })
  const unclaim = useMutation({ mutationFn: (itemId: string) => unclaimWishlistItem(itemId), onSettled: refresh })
  return { create, update, remove, claim, setStatus, unclaim }
}
