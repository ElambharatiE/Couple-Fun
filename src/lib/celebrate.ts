import confetti from 'canvas-confetti'

const PALETTE = ['#e8708f', '#7a1f42', '#c4a7f0', '#fbd5de', '#f6e7d4']

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function celebrate(intensity: 'small' | 'big' = 'small'): void {
  if (reducedMotion()) return
  try {
    confetti({
      particleCount: intensity === 'big' ? 160 : 60,
      spread: intensity === 'big' ? 100 : 60,
      origin: { y: 0.7 },
      colors: PALETTE,
      shapes: ['circle'],
      scalar: 0.9,
    })
  } catch {
    /* canvas unavailable (tests) */
  }
}
