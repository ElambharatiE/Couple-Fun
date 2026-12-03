const PREFIX = 'true-lover-demo:'

export interface KeyValueStore {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
  /** Removes every key written by the demo backend. */
  clear(): void
}

function usableLocalStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const probe = `${PREFIX}probe`
    localStorage.setItem(probe, '1')
    localStorage.removeItem(probe)
    return localStorage
  } catch {
    return null
  }
}

/** localStorage-backed key/value store that falls back to memory (node, private browsing). */
export function createKeyValueStore(): KeyValueStore {
  const backing = usableLocalStorage()
  const memory = new Map<string, string>()
  if (backing) {
    return {
      get: (key) => backing.getItem(PREFIX + key),
      set: (key, value) => backing.setItem(PREFIX + key, value),
      remove: (key) => backing.removeItem(PREFIX + key),
      clear: () => {
        for (const key of Object.keys(backing)) if (key.startsWith(PREFIX)) backing.removeItem(key)
      },
    }
  }
  return {
    get: (key) => memory.get(key) ?? null,
    set: (key, value) => void memory.set(key, value),
    remove: (key) => void memory.delete(key),
    clear: () => memory.clear(),
  }
}
