export interface StoredBlob {
  blob: Blob
  contentType: string
  size: number
  updatedAt: string
}

export interface BlobStore {
  get(key: string): Promise<StoredBlob | null>
  put(key: string, value: StoredBlob): Promise<void>
  delete(key: string): Promise<void>
  clear(): Promise<void>
}

export function createMemoryBlobStore(): BlobStore {
  const map = new Map<string, StoredBlob>()
  return {
    get: (key) => Promise.resolve(map.get(key) ?? null),
    put: (key, value) => {
      map.set(key, value)
      return Promise.resolve()
    },
    delete: (key) => {
      map.delete(key)
      return Promise.resolve()
    },
    clear: () => {
      map.clear()
      return Promise.resolve()
    },
  }
}

const DB_NAME = 'true-lover-demo-blobs'
const STORE = 'blobs'

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'))
  })
}

/** Blobs persisted in IndexedDB (structured clone keeps them as real Blobs). Falls back to memory if unavailable. */
export async function createIndexedDbBlobStore(): Promise<BlobStore> {
  if (typeof indexedDB === 'undefined') return createMemoryBlobStore()
  let db: IDBDatabase
  try {
    db = await openDb()
  } catch {
    return createMemoryBlobStore()
  }
  const store = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE)
  return {
    get: async (key) => ((await request(store('readonly').get(key))) as StoredBlob | undefined) ?? null,
    put: async (key, value) => {
      await request(store('readwrite').put(value, key))
    },
    delete: async (key) => {
      await request(store('readwrite').delete(key))
    },
    clear: async () => {
      await request(store('readwrite').clear())
    },
  }
}
