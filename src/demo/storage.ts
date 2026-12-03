import type { BlobStore } from './blobStore'
import type { DbRole, DemoDatabase } from './database'
import { guardUnsupported, DemoUnsupportedError } from './errors'

/** Error shape of supabase-js `StorageApiError`. */
export class DemoStorageError extends Error {
  readonly __isStorageError = true
  readonly status: number
  readonly statusCode: string
  readonly error: string

  constructor(message: string, status: number, error: string) {
    super(message)
    this.name = 'StorageApiError'
    this.status = status
    this.statusCode = String(status)
    this.error = error
  }
}

interface StorageDeps {
  db: () => Promise<DemoDatabase>
  blobs: () => Promise<BlobStore>
  role: () => DbRole
}

interface BucketRow {
  id: string
  file_size_limit: number | null
  allowed_mime_types: string[] | null
}

interface UploadOptions {
  contentType?: string
  upsert?: boolean
  cacheControl?: string
}

interface ListOptions {
  limit?: number
  offset?: number
  search?: string
  sortBy?: { column: string; order: 'asc' | 'desc' }
}

export interface FileObjectLike {
  name: string
  id: string | null
  bucket_id?: string
  updated_at: string | null
  created_at: string | null
  last_accessed_at: string | null
  metadata: { size: number; mimetype: string } | null
}

function baseMime(type: string): string {
  return type.split(';')[0].trim().toLowerCase()
}

function normalizePath(path: string): string {
  return path.replace(/^\/+/, '')
}

function toBlob(body: unknown, contentType: string): Blob {
  if (body instanceof Blob) return body.type === contentType ? body : new Blob([body], { type: contentType })
  if (body instanceof ArrayBuffer) return new Blob([body], { type: contentType })
  if (ArrayBuffer.isView(body)) {
    const copy = new Uint8Array(body.byteLength)
    copy.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength))
    return new Blob([copy], { type: contentType })
  }
  if (typeof body === 'string') return new Blob([body], { type: contentType })
  throw new DemoUnsupportedError('storage uploads of FormData or streams')
}

function pgErrorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined
}

function mapDbError(error: unknown): DemoStorageError {
  const code = pgErrorCode(error)
  if (code === '42501') return new DemoStorageError('new row violates row-level security policy', 403, 'Unauthorized')
  if (code === '23505') return new DemoStorageError('The resource already exists', 409, 'Duplicate')
  const message = error instanceof Error ? error.message : String(error)
  return new DemoStorageError(message, 400, 'Bad Request')
}

function pgTextArray(items: string[]): string {
  return `{${items.map((s) => `"${s.replace(/["\\]/g, '\\$&')}"`).join(',')}}`
}

/** Storage backed by `storage.objects` (policies enforced as the user) plus blobs in IndexedDB/memory. */
export class DemoStorage {
  private readonly urls = new Map<string, string>()

  constructor(private readonly deps: StorageDeps) {}

  /** Revokes cached blob: URLs (used before a data reset). */
  dispose(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
  }

  from(bucket: string): object {
    return guardUnsupported(
      {
        upload: (path: string, body: unknown, options?: UploadOptions) => this.upload(bucket, path, body, options),
        download: (path: string) => this.download(bucket, path),
        createSignedUrl: (path: string, expiresIn: number) => this.createSignedUrl(bucket, path, expiresIn),
        createSignedUrls: (paths: string[], expiresIn: number) => this.createSignedUrls(bucket, paths, expiresIn),
        remove: (paths: string[]) => this.remove(bucket, paths),
        list: (path?: string, options?: ListOptions) => this.list(bucket, path ?? '', options),
        exists: (path: string) => this.exists(bucket, path),
        getPublicUrl: (path: string) => ({ data: { publicUrl: this.publicUrl(bucket, path) } }),
      },
      `storage.from("${bucket}")`,
    )
  }

  private key(bucket: string, path: string): string {
    return `${bucket}/${normalizePath(path)}`
  }

  private publicUrl(bucket: string, path: string): string {
    // Buckets are private, so (as with real Supabase) there is no usable public URL.
    return this.urls.get(this.key(bucket, path)) ?? `demo-storage://${this.key(bucket, path)}`
  }

  private async upload(bucket: string, rawPath: string, body: unknown, options: UploadOptions = {}) {
    const path = normalizePath(rawPath)
    const db = await this.deps.db()
    try {
      const bucketRow = (
        await db.run({ kind: 'service' }, (tx) =>
          tx.query<BucketRow>(`select id, file_size_limit, allowed_mime_types from storage.buckets where id = $1`, [bucket]),
        )
      )[0]
      if (!bucketRow) return { data: null, error: new DemoStorageError('Bucket not found', 404, 'Bucket not found') }
      const declared = options.contentType ?? (body instanceof Blob && body.type ? body.type : 'application/octet-stream')
      const blob = toBlob(body, declared)
      const mime = baseMime(declared)
      if (bucketRow.allowed_mime_types && !bucketRow.allowed_mime_types.includes(mime)) {
        return { data: null, error: new DemoStorageError(`mime type ${mime} is not supported`, 415, 'invalid_mime_type') }
      }
      if (bucketRow.file_size_limit !== null && blob.size > Number(bucketRow.file_size_limit)) {
        return { data: null, error: new DemoStorageError('The object exceeded the maximum allowed size', 413, 'Payload too large') }
      }
      const rows = await db.run(this.deps.role(), (tx) =>
        tx.query<{ id: string }>(
          `insert into storage.objects (bucket_id, name, owner) values ($1, $2, auth.uid())
           ${options.upsert ? 'on conflict (bucket_id, name) do update set owner = excluded.owner' : ''}
           returning id`,
          [bucket, path],
        ),
      )
      const blobs = await this.deps.blobs()
      await blobs.put(this.key(bucket, path), { blob, contentType: mime, size: blob.size, updatedAt: new Date().toISOString() })
      this.revoke(this.key(bucket, path))
      return { data: { id: rows[0].id, path, fullPath: `${bucket}/${path}` }, error: null }
    } catch (error) {
      if (error instanceof DemoUnsupportedError) throw error
      return { data: null, error: mapDbError(error) }
    }
  }

  private async visibleObject(bucket: string, rawPath: string): Promise<boolean> {
    const db = await this.deps.db()
    const rows = await db.run(this.deps.role(), (tx) =>
      tx.query(`select 1 from storage.objects where bucket_id = $1 and name = $2`, [bucket, normalizePath(rawPath)]),
    )
    return rows.length > 0
  }

  private async download(bucket: string, path: string) {
    try {
      if (!(await this.visibleObject(bucket, path))) return { data: null, error: new DemoStorageError('Object not found', 400, 'not_found') }
      const stored = await (await this.deps.blobs()).get(this.key(bucket, path))
      if (!stored) return { data: null, error: new DemoStorageError('Object not found', 400, 'not_found') }
      return { data: stored.blob, error: null }
    } catch (error) {
      return { data: null, error: mapDbError(error) }
    }
  }

  private async createSignedUrl(bucket: string, path: string, _expiresIn?: number) {
    void _expiresIn
    try {
      if (!(await this.visibleObject(bucket, path))) return { data: null, error: new DemoStorageError('Object not found', 400, 'not_found') }
      const key = this.key(bucket, path)
      let url = this.urls.get(key)
      if (!url) {
        const stored = await (await this.deps.blobs()).get(key)
        if (!stored) return { data: null, error: new DemoStorageError('Object not found', 400, 'not_found') }
        url = URL.createObjectURL(stored.blob)
        this.urls.set(key, url)
      }
      return { data: { signedUrl: url }, error: null }
    } catch (error) {
      return { data: null, error: mapDbError(error) }
    }
  }

  private async createSignedUrls(bucket: string, paths: string[], expiresIn?: number) {
    const data = await Promise.all(
      paths.map(async (path) => {
        const res = await this.createSignedUrl(bucket, path, expiresIn)
        return { path, signedUrl: res.data?.signedUrl ?? null, error: res.error ? res.error.message : null }
      }),
    )
    return { data, error: null }
  }

  private async remove(bucket: string, paths: string[]) {
    try {
      const names = paths.map(normalizePath)
      const db = await this.deps.db()
      const removed = await db.run(this.deps.role(), (tx) =>
        tx.query<{ id: string; name: string }>(
          `delete from storage.objects where bucket_id = $1 and name = any ($2::text[]) returning id, name`,
          [bucket, pgTextArray(names)],
        ),
      )
      const blobs = await this.deps.blobs()
      for (const row of removed) {
        await blobs.delete(this.key(bucket, row.name))
        this.revoke(this.key(bucket, row.name))
      }
      const data: FileObjectLike[] = removed.map((r) => ({
        name: r.name,
        id: r.id,
        bucket_id: bucket,
        updated_at: null,
        created_at: null,
        last_accessed_at: null,
        metadata: null,
      }))
      return { data, error: null }
    } catch (error) {
      return { data: null, error: mapDbError(error) }
    }
  }

  private async exists(bucket: string, path: string) {
    try {
      return { data: await this.visibleObject(bucket, path), error: null }
    } catch (error) {
      return { data: false, error: mapDbError(error) }
    }
  }

  private async list(bucket: string, rawPrefix: string, options: ListOptions = {}) {
    try {
      const prefix = normalizePath(rawPrefix).replace(/\/+$/, '')
      const like = `${prefix ? `${prefix}/` : ''}`.replace(/[\\%_]/g, (c) => `\\${c}`) + '%'
      const db = await this.deps.db()
      const rows = await db.run(this.deps.role(), (tx) =>
        tx.query<{ id: string; name: string }>(`select id, name from storage.objects where bucket_id = $1 and name like $2 order by name`, [bucket, like]),
      )
      const blobs = await this.deps.blobs()
      const items = new Map<string, FileObjectLike>()
      for (const row of rows) {
        const rest = row.name.slice(prefix ? prefix.length + 1 : 0)
        const slash = rest.indexOf('/')
        if (slash >= 0) {
          const folder = rest.slice(0, slash)
          if (!items.has(`${folder}/`)) {
            items.set(`${folder}/`, { name: folder, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null })
          }
          continue
        }
        const stored = await blobs.get(this.key(bucket, row.name))
        items.set(rest, {
          name: rest,
          id: row.id,
          bucket_id: bucket,
          updated_at: stored?.updatedAt ?? null,
          created_at: stored?.updatedAt ?? null,
          last_accessed_at: stored?.updatedAt ?? null,
          metadata: stored ? { size: stored.size, mimetype: stored.contentType } : null,
        })
      }
      let list = [...items.values()]
      if (options.search) list = list.filter((i) => i.name.toLowerCase().includes((options.search ?? '').toLowerCase()))
      const order = options.sortBy?.order === 'desc' ? -1 : 1
      list.sort((a, b) => a.name.localeCompare(b.name) * order)
      const offset = options.offset ?? 0
      return { data: list.slice(offset, offset + (options.limit ?? 100)), error: null }
    } catch (error) {
      return { data: null, error: mapDbError(error) }
    }
  }

  /** Removes every object (row and blob) uploaded by a user; used when an account is deleted. */
  async purgeOwnedBy(userId: string): Promise<void> {
    const db = await this.deps.db()
    const rows = await db.run({ kind: 'service' }, (tx) =>
      tx.query<{ bucket_id: string; name: string }>(`delete from storage.objects where owner = $1 returning bucket_id, name`, [userId]),
    )
    const blobs = await this.deps.blobs()
    for (const row of rows) {
      await blobs.delete(this.key(row.bucket_id, row.name))
      this.revoke(this.key(row.bucket_id, row.name))
    }
  }

  private revoke(key: string): void {
    const url = this.urls.get(key)
    if (url) {
      URL.revokeObjectURL(url)
      this.urls.delete(key)
    }
  }
}
