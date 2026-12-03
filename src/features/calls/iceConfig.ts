export const DEFAULT_STUN_URL = 'stun:stun.l.google.com:19302'

export interface TurnConfig {
  turnUrl?: string
  turnUsername?: string
  turnCredential?: string
}

const SCHEME = /^(stuns?|turns?):/i

/** Accepts one URL or a comma/space-separated list; bare hosts are treated as `turn:` URLs. */
export function parseTurnUrls(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[\s,]+/)
    .map((u) => u.trim())
    .filter(Boolean)
    .map((u) => (SCHEME.test(u) ? u : `turn:${u}`))
}

/**
 * ICE servers for RTCPeerConnection: Google STUN by default, plus TURN when a URL *and* both
 * credentials are configured (a TURN entry without credentials can never authenticate).
 */
export function buildIceServers(cfg: TurnConfig = {}): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: DEFAULT_STUN_URL }]
  const urls = parseTurnUrls(cfg.turnUrl)
  if (urls.length > 0 && cfg.turnUsername && cfg.turnCredential) {
    servers.push({ urls, username: cfg.turnUsername, credential: cfg.turnCredential })
  }
  return servers
}

export function hasTurnServer(servers: readonly RTCIceServer[]): boolean {
  return servers.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(u)))
}
