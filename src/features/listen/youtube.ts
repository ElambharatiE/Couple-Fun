/** Minimal typings for the parts of the YouTube IFrame Player API this app uses. */
export interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  loadVideoById(args: { videoId: string; startSeconds?: number }): void
  cueVideoById(args: { videoId: string; startSeconds?: number }): void
  getCurrentTime(): number
  getDuration(): number
  getPlayerState(): number
  destroy(): void
}

export interface YTPlayerEvent {
  target: YTPlayer
  data: number
}

export interface YTPlayerOptions {
  videoId?: string
  host?: string
  playerVars?: Record<string, string | number>
  events?: {
    onReady?: (e: YTPlayerEvent) => void
    onStateChange?: (e: YTPlayerEvent) => void
    onError?: (e: YTPlayerEvent) => void
  }
}

export interface YTNamespace {
  Player: new (element: HTMLElement, options: YTPlayerOptions) => YTPlayer
}

declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

export const YT_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api'
export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const

let pending: Promise<YTNamespace> | null = null

function isReady(yt: YTNamespace | undefined): yt is YTNamespace {
  return !!yt && typeof yt.Player === 'function'
}

/**
 * Loads the YouTube IFrame API once. Rejects (and allows a later retry) when the script is blocked, the user is
 * offline, or the API does not initialise within `timeoutMs`.
 */
export function loadYouTubeApi(timeoutMs = 12_000): Promise<YTNamespace> {
  if (isReady(window.YT)) return Promise.resolve(window.YT)
  if (pending) return pending
  pending = new Promise<YTNamespace>((resolve, reject) => {
    const script = document.createElement('script')
    let settled = false
    const finish = (error: Error | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      if (error) {
        pending = null
        script.remove()
        reject(error)
      } else if (isReady(window.YT)) {
        resolve(window.YT)
      } else {
        pending = null
        reject(new Error('The YouTube player failed to initialise.'))
      }
    }
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      finish(null)
    }
    const timer = window.setTimeout(() => finish(new Error('Timed out loading the YouTube player. Check your connection.')), timeoutMs)
    script.src = YT_IFRAME_API_SRC
    script.async = true
    script.onerror = () => finish(new Error(navigator.onLine ? 'The YouTube player could not be loaded (it may be blocked on this network).' : 'You appear to be offline, so the YouTube player cannot load.'))
    document.head.appendChild(script)
  })
  return pending
}

/** Human readable reason for a YouTube player error code. */
export function youtubeErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'YouTube rejected that video link.'
    case 5:
      return 'This video cannot be played in the YouTube embedded player.'
    case 100:
      return 'This video was removed or is private.'
    case 101:
    case 150:
      return 'The video owner does not allow it to be played outside YouTube.'
    default:
      return 'YouTube could not play this video.'
  }
}
