import { AppError } from './errors.ts'
import { runAuthedPost, type BaseDeps } from './handler-base.ts'
import { jsonResponse, readJsonBody } from './http.ts'
import { parseDeleteAccountRequest } from './validation.ts'

export interface MembershipInfo {
  coupleId: string
  coupleStatus: string
  /** Other members of the couple that have not left. */
  otherLiveMembers: number
}

export interface StorageEntry {
  name: string
  isFolder: boolean
}

export interface DeleteAccountDeps extends BaseDeps {
  /** Every couple the user was ever a member of (live or not). */
  listMemberships: (userId: string) => Promise<MembershipInfo[]>
  /** One page of a storage "folder" (non-recursive). */
  listStorage: (bucket: string, prefix: string, offset: number, limit: number) => Promise<StorageEntry[]>
  removeStorage: (bucket: string, paths: string[]) => Promise<void>
  /** auth.admin.deleteUser: cascades through profiles and every couple-owned row. */
  deleteUser: (userId: string) => Promise<void>
  /** Marks the remaining members of these couples as having left, so the partner can start a new couple. */
  releaseCouples: (coupleIds: string[]) => Promise<void>
}

export interface StoragePlanItem {
  bucket: 'avatars' | 'couple-media'
  prefix: string
}

/**
 * Which storage prefixes to wipe. The user's avatar folder and own couple-media uploads always go. The whole couple
 * folder goes only when no other live member remains or the couple is no longer active (nobody can open it anymore).
 */
export function planStoragePrefixes(userId: string, memberships: readonly MembershipInfo[]): StoragePlanItem[] {
  const plan = new Map<string, StoragePlanItem>()
  const add = (item: StoragePlanItem) => plan.set(`${item.bucket}/${item.prefix}`, item)
  add({ bucket: 'avatars', prefix: userId })
  for (const m of memberships) {
    const wipeAll = m.coupleStatus !== 'active' || m.otherLiveMembers === 0
    add({ bucket: 'couple-media', prefix: wipeAll ? m.coupleId : `${m.coupleId}/${userId}` })
  }
  // A whole-couple prefix makes narrower prefixes under it redundant.
  const items = [...plan.values()]
  return items.filter(
    (item) => !items.some((o) => o !== item && o.bucket === item.bucket && item.prefix.startsWith(`${o.prefix}/`)),
  )
}

const PAGE_SIZE = 100
const MAX_FILES = 50_000

/** Lists every file under a prefix, paginating each folder and descending into sub-folders. */
export async function listAllFiles(
  list: DeleteAccountDeps['listStorage'],
  bucket: string,
  prefix: string,
  maxFiles = MAX_FILES,
): Promise<string[]> {
  const files: string[] = []
  const pending = [prefix]
  while (pending.length > 0) {
    const folder = pending.pop() as string
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await list(bucket, folder, offset, PAGE_SIZE)
      for (const entry of page) {
        const path = `${folder}/${entry.name}`
        if (entry.isFolder) pending.push(path)
        else files.push(path)
      }
      if (files.length > maxFiles) throw new Error('too many storage objects to delete in one request')
      if (page.length < PAGE_SIZE) break
    }
  }
  return files
}

export async function purgePrefix(deps: Pick<DeleteAccountDeps, 'listStorage' | 'removeStorage'>, bucket: string, prefix: string): Promise<number> {
  const files = await listAllFiles(deps.listStorage, bucket, prefix)
  for (let i = 0; i < files.length; i += PAGE_SIZE) {
    await deps.removeStorage(bucket, files.slice(i, i + PAGE_SIZE))
  }
  return files.length
}

export function handleDeleteAccountRequest(req: Request, deps: DeleteAccountDeps): Promise<Response> {
  return runAuthedPost(req, deps, async ({ req: request, user, cors }) => {
    parseDeleteAccountRequest(await readJsonBody(request, 512))

    const memberships = await deps.listMemberships(user.id)
    // Storage first: if anything fails here nothing was deleted yet, so the user can simply retry.
    for (const item of planStoragePrefixes(user.id, memberships)) {
      await purgePrefix(deps, item.bucket, item.prefix)
    }

    try {
      await deps.deleteUser(user.id)
    } catch {
      throw new AppError('INTERNAL', 'We could not delete your account. Please try again.')
    }

    // The member-loss trigger disconnects the couple but leaves the partner's membership row open, which would
    // block them from creating or joining a new couple; close it explicitly. Best effort: the account is already gone.
    const partnerCouples = memberships.filter((m) => m.otherLiveMembers > 0).map((m) => m.coupleId)
    if (partnerCouples.length > 0) {
      try {
        await deps.releaseCouples(partnerCouples)
      } catch {
        console.error('delete-account: could not release partner membership')
      }
    }
    return jsonResponse(200, { ok: true }, cors)
  })
}
