const CODE_RE = /TL-[A-HJ-NP-Z2-9]{6}/i

/** Pulls a couple code out of raw input: a bare code, a pasted link, or QR text. */
export function parseCoupleCode(input: string): string | null {
  const match = CODE_RE.exec(input.trim())
  return match ? match[0].toUpperCase() : null
}

/** Link encoded in the QR code so a camera scan lands on onboarding with the code prefilled. */
export function coupleInviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/onboarding?code=${encodeURIComponent(code)}`
}

/** Formats user typing toward the canonical `TL-XXXXXX` shape. */
export function formatCodeInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const body = cleaned.startsWith('TL') ? cleaned.slice(2) : cleaned
  return body ? `TL-${body.slice(0, 6)}` : ''
}
