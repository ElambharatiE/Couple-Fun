// CORS origin allow-listing. The default allows local dev origins plus the configured APP_URL
// and never reflects an arbitrary Origin header.

export const DEFAULT_DEV_ORIGINS: readonly string[] = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]

export const ALLOWED_HEADERS = 'authorization, x-client-info, apikey, content-type'

/** Reduces a URL-ish value to its origin ("https://app.example.com/path" -> "https://app.example.com"). */
export function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

/**
 * ALLOWED_ORIGINS is a comma-separated list. When it is unset, only the local dev origins and APP_URL are allowed.
 * When it is set, it replaces the dev defaults (APP_URL is still honoured).
 */
export function parseAllowedOrigins(allowedOrigins: string | undefined, appUrl?: string): string[] {
  const configured = (allowedOrigins ?? '')
    .split(',')
    .map(normalizeOrigin)
    .filter((o): o is string => o !== null)
  const app = appUrl ? normalizeOrigin(appUrl) : null
  const base = configured.length > 0 ? configured : [...DEFAULT_DEV_ORIGINS]
  return [...new Set(app ? [...base, app] : base)]
}

/** Returns the origin to echo back, or null when it is not allowed (or absent). */
export function resolveOrigin(origin: string | null | undefined, allowed: readonly string[]): string | null {
  if (!origin) return null
  const normalized = normalizeOrigin(origin)
  if (!normalized || normalized !== origin) return null
  return allowed.includes(normalized) ? normalized : null
}

export function corsHeaders(origin: string | null | undefined, allowed: readonly string[]): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Max-Age': '600',
  }
  const resolved = resolveOrigin(origin, allowed)
  if (resolved) headers['Access-Control-Allow-Origin'] = resolved
  return headers
}
