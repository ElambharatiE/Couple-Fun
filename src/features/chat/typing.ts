export interface TypingOptions {
  idleMs?: number
  /** Minimum gap between repeated `true` broadcasts while the user keeps typing. */
  throttleMs?: number
}

/**
 * Debounced typing indicator: sends `true` (throttled) while the user types and `false`
 * after `idleMs` of silence, on stop() (blur/send) or dispose().
 */
export function createTypingNotifier(send: (typing: boolean) => void, { idleMs = 2500, throttleMs = 2000 }: TypingOptions = {}) {
  let typing = false
  let lastSent = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  function clear() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function stop() {
    clear()
    if (typing) {
      typing = false
      send(false)
    }
  }

  function input(hasText: boolean) {
    if (!hasText) {
      stop()
      return
    }
    const now = Date.now()
    if (!typing || now - lastSent >= throttleMs) {
      typing = true
      lastSent = now
      send(true)
    }
    clear()
    timer = setTimeout(stop, idleMs)
  }

  return { input, stop }
}
