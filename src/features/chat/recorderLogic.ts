export type RecorderKind = 'audio' | 'video'

export const VOICE_MAX_MS = 5 * 60 * 1000
export const VIDEO_NOTE_MAX_MS = 60 * 1000

const CANDIDATES: Record<RecorderKind, string[]> = {
  audio: ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'],
  video: ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'],
}

/** First MIME type the browser can record that the media bucket also accepts. */
export function pickRecorderMime(kind: RecorderKind, isSupported: (mime: string) => boolean): string | null {
  return CANDIDATES[kind].find((m) => isSupported(m)) ?? null
}

export type RecorderUnsupportedReason = 'no_media_devices' | 'no_media_recorder' | 'no_mime'

/** Feature detection kept separate from the hook so it can be tested with fake globals. */
export function detectRecorderSupport(
  kind: RecorderKind,
  env: { hasMediaDevices: boolean; recorder?: { isTypeSupported: (m: string) => boolean } | null },
): { ok: true; mime: string } | { ok: false; reason: RecorderUnsupportedReason } {
  if (!env.hasMediaDevices) return { ok: false, reason: 'no_media_devices' }
  if (!env.recorder) return { ok: false, reason: 'no_media_recorder' }
  const mime = pickRecorderMime(kind, (m) => env.recorder?.isTypeSupported(m) ?? false)
  return mime ? { ok: true, mime } : { ok: false, reason: 'no_mime' }
}

export function unsupportedMessage(reason: RecorderUnsupportedReason, kind: RecorderKind): string {
  const what = kind === 'audio' ? 'voice messages' : 'video messages'
  if (reason === 'no_media_devices') return `Recording ${what} needs a secure (https) connection and a browser with camera/microphone access.`
  if (reason === 'no_media_recorder') return `This browser can't record ${what}. Try a recent Chrome, Edge, Firefox or Safari.`
  return `This browser can't record ${what} in a format we can store.`
}

function errorName(error: unknown): string {
  return typeof error === 'object' && error && 'name' in error ? String((error as { name: unknown }).name) : ''
}

export function permissionMessage(error: unknown, kind: RecorderKind): string {
  const name = errorName(error)
  const device = kind === 'audio' ? 'microphone' : 'camera and microphone'
  if (name === 'NotAllowedError' || name === 'SecurityError') return `Access to your ${device} was blocked. Allow it in your browser's site settings and try again.`
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${device} was found on this device.`
  if (name === 'NotReadableError') return `Your ${device} is in use by another app.`
  return `Couldn't start recording. Please try again.`
}

export function isPermissionDenied(error: unknown): boolean {
  const name = errorName(error)
  return name === 'NotAllowedError' || name === 'SecurityError'
}
