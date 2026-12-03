/** Common surface of every synchronisable player (YouTube iframe, HTML5 video). */
export type PlayerStatus = 'loading' | 'idle' | 'playing' | 'paused' | 'buffering' | 'ended'

export interface PlayerAdapter {
  /** Identifier of the media currently loaded in the player (matches `SyncState.scope`). */
  key(): string | null
  status(): PlayerStatus
  positionMs(): number
  durationMs(): number | null
  play(): void
  pause(): void
  seekMs(ms: number): void
}

/** Status changes reported by a player component to `usePlaybackSync`. */
export type PlayerEvent = 'playing' | 'paused' | 'buffering' | 'ended' | 'idle'
