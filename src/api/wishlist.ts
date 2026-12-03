import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { Row } from '@/types/database'

export interface WishlistInput {
  name: string
  image_url: string | null
  link_url: string | null
  price: number | null
  currency: string
  priority: number
  notes: string | null
  occasion: string
  visibility: 'shared' | 'private'
}

export type ClaimStatus = 'planning' | 'purchased'

export async function fetchWishlistItems(coupleId: string): Promise<Row<'wishlist_items'>[]> {
  return (unwrap(
    await getSupabase().from('wishlist_items').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(1000),
  ) ?? []) as Row<'wishlist_items'>[]
}

/**
 * Claims the database lets this user see. RLS hides claims on your own items while the couple has
 * surprise gifts enabled, so the owner never receives them at all.
 */
export async function fetchWishlistClaims(coupleId: string): Promise<Row<'wishlist_item_claims'>[]> {
  return (unwrap(await getSupabase().from('wishlist_item_claims').select('*').eq('couple_id', coupleId).limit(1000)) ?? []) as Row<'wishlist_item_claims'>[]
}

export async function createWishlistItem(coupleId: string, ownerId: string, input: WishlistInput): Promise<Row<'wishlist_items'>> {
  const res = await getSupabase()
    .from('wishlist_items')
    .insert({ ...input, couple_id: coupleId, owner_id: ownerId })
    .select('*')
    .single()
  if (res.error) throw new Error(res.error.message)
  return res.data as Row<'wishlist_items'>
}

export async function updateWishlistItem(itemId: string, input: WishlistInput): Promise<void> {
  const res = await getSupabase().from('wishlist_items').update(input).eq('id', itemId)
  if (res.error) throw new Error(res.error.message)
}

export async function deleteWishlistItem(itemId: string): Promise<void> {
  const res = await getSupabase().from('wishlist_items').delete().eq('id', itemId)
  if (res.error) throw new Error(res.error.message)
}

export async function claimWishlistItem(coupleId: string, itemId: string, userId: string): Promise<void> {
  const res = await getSupabase()
    .from('wishlist_item_claims')
    .insert({ item_id: itemId, couple_id: coupleId, claimed_by: userId, status: 'planning' })
  if (res.error) throw new Error(res.error.message)
}

export async function setClaimStatus(itemId: string, status: ClaimStatus): Promise<void> {
  const res = await getSupabase().from('wishlist_item_claims').update({ status }).eq('item_id', itemId)
  if (res.error) throw new Error(res.error.message)
}

export async function unclaimWishlistItem(itemId: string): Promise<void> {
  const res = await getSupabase().from('wishlist_item_claims').delete().eq('item_id', itemId)
  if (res.error) throw new Error(res.error.message)
}
