/**
 * Pure synchronisation logic shared by Listen Together and Watch Together.
 *
 * Model: one shared "desired" state {scope, isPlaying, positionMs, updatedAtMs, updatedBy}. The newest write wins
 * (last-writer-wins on `updatedAtMs`, ties broken by user id). Clients never compare absolute clocks to correct drift:
 * while playing, the leader periodically broadcasts its real position and followers compare it to their own player.
 */

export const DRIFT_PLAYING_MS = 2000
export const DRIFT_PAUSED_MS = 750
export const HEARTBEAT_MS = 5000
/** Latency allowance added to a received heartbeat position (typical realtime hop). */
export const HEARTBEAT_LATENCY_MS = 150
/** A "playing" row older than this with no heartbeat from the partner is not trusted on page load. */
export const STALE_PLAYING_MS = 20_000
export const SEEK_TOLERANCE_MS = 1500
export const ECHO_WINDOW_MS = 1200

export interface SyncState {
  /** What is playing: a playlist item id (listen) or a watch session id (watch). */
  scope: string | null
  isPlaying: boolean
  positionMs: number
  updatedAtMs: number
  updatedBy: string | null
}

export interface Heartbeat {
  scope: string | null
  isPlaying: boolean
  positionMs: number
  sentAtMs: number
  by: string
}

export function clampPosition(positionMs: number, durationMs?: number | null): number {
  const lower = Math.max(0, positionMs)
  return durationMs && durationMs > 0 ? Math.min(lower, durationMs) : lower
}

/** Where the shared playhead should be right now. */
export function targetPositionMs(state: Pick<SyncState, 'isPlaying' | 'positionMs' | 'updatedAtMs'>, nowMs: number, durationMs?: number | null): number {
  const elapsed = state.isPlaying ? Math.max(0, nowMs - state.updatedAtMs) : 0
  return clampPosition(state.positionMs + elapsed, durationMs)
}

/** Last-writer-wins. Equal timestamps are ordered by user id so both clients converge on the same winner. */
export function isNewer(incoming: Pick<SyncState, 'updatedAtMs' | 'updatedBy'>, current: Pick<SyncState, 'updatedAtMs' | 'updatedBy'> | null): boolean {
  if (!current) return true
  if (incoming.updatedAtMs !== current.updatedAtMs) return incoming.updatedAtMs > current.updatedAtMs
  return (incoming.updatedBy ?? '') > (current.updatedBy ?? '')
}

/** Timestamp for a new local write: never goes backwards relative to the state we already hold. */
export function nextTimestamp(nowMs: number, current: Pick<SyncState, 'updatedAtMs'> | null): number {
  return current ? Math.max(nowMs, current.updatedAtMs + 1) : nowMs
}

export function normalizeInitialState(state: SyncState, nowMs: number): SyncState {
  if (state.isPlaying && nowMs - state.updatedAtMs > STALE_PLAYING_MS) {
    // One millisecond older, so a live partner whose state carries the same stamp but is really playing wins.
    return { ...state, isPlaying: false, updatedAtMs: state.updatedAtMs - 1 }
  }
  return state
}

export type SyncAction = { type: 'play' } | { type: 'pause' } | { type: 'seek'; toMs: number }

export interface PlanInput {
  desired: Pick<SyncState, 'isPlaying' | 'positionMs' | 'updatedAtMs'>
  nowMs: number
  local: { positionMs: number; isPlaying: boolean }
  durationMs?: number | null
  driftPlayingMs?: number
  driftPausedMs?: number
}

/** Decides what a follower must do to match the desired state. Seeks come before play so playback starts in place. */
export function planSync(input: PlanInput): SyncAction[] {
  const { desired, nowMs, local } = input
  const target = targetPositionMs(desired, nowMs, input.durationMs)
  const threshold = desired.isPlaying ? (input.driftPlayingMs ?? DRIFT_PLAYING_MS) : (input.driftPausedMs ?? DRIFT_PAUSED_MS)
  const actions: SyncAction[] = []
  if (Math.abs(local.positionMs - target) > threshold) actions.push({ type: 'seek', toMs: target })
  if (desired.isPlaying && !local.isPlaying) actions.push({ type: 'play' })
  if (!desired.isPlaying && local.isPlaying) actions.push({ type: 'pause' })
  return actions
}

/** Follower correction against a leader heartbeat (clock independent). */
export function planHeartbeat(hb: Heartbeat, local: { positionMs: number; isPlaying: boolean }, driftMs = DRIFT_PLAYING_MS): SyncAction[] {
  const target = hb.positionMs + (hb.isPlaying ? HEARTBEAT_LATENCY_MS : 0)
  const actions: SyncAction[] = []
  if (Math.abs(local.positionMs - target) > (hb.isPlaying ? driftMs : DRIFT_PAUSED_MS)) actions.push({ type: 'seek', toMs: target })
  if (hb.isPlaying && !local.isPlaying) actions.push({ type: 'play' })
  if (!hb.isPlaying && local.isPlaying) actions.push({ type: 'pause' })
  return actions
}

/** Detects a user-initiated seek (native player controls have no seek event for the YouTube iframe). */
export function detectSeek(
  prev: { positionMs: number; atMs: number } | null,
  cur: { positionMs: number; atMs: number },
  playing: boolean,
  toleranceMs = SEEK_TOLERANCE_MS,
): boolean {
  if (!prev) return false
  const expected = prev.positionMs + (playing ? cur.atMs - prev.atMs : 0)
  return Math.abs(cur.positionMs - expected) > toleranceMs
}

/** Suppresses player events caused by our own commands so they are not re-broadcast as user actions. */
export class EchoGuard {
  private until = 0
  arm(nowMs: number, windowMs = ECHO_WINDOW_MS): void {
    this.until = nowMs + windowMs
  }
  isActive(nowMs: number): boolean {
    return nowMs < this.until
  }
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Validates an untrusted broadcast `state` payload. */
export function parseSyncState(v: unknown): SyncState | null {
  if (!isRecord(v)) return null
  const { scope, isPlaying, positionMs, updatedAtMs, updatedBy } = v
  if (scope !== null && typeof scope !== 'string') return null
  if (typeof isPlaying !== 'boolean') return null
  if (typeof positionMs !== 'number' || !Number.isFinite(positionMs) || positionMs < 0) return null
  if (typeof updatedAtMs !== 'number' || !Number.isFinite(updatedAtMs)) return null
  if (typeof updatedBy !== 'string') return null
  return { scope, isPlaying, positionMs, updatedAtMs, updatedBy }
}

export function parseHeartbeat(v: unknown): Heartbeat | null {
  if (!isRecord(v)) return null
  const { scope, isPlaying, positionMs, sentAtMs, by } = v
  if (scope !== null && typeof scope !== 'string') return null
  if (typeof isPlaying !== 'boolean' || typeof by !== 'string') return null
  if (typeof positionMs !== 'number' || !Number.isFinite(positionMs) || positionMs < 0) return null
  if (typeof sentAtMs !== 'number' || !Number.isFinite(sentAtMs)) return null
  return { scope, isPlaying, positionMs, sentAtMs, by }
}
