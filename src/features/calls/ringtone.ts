export interface Ringtone {
  stop: () => void
}

/** Soft repeating two-tone ring generated with WebAudio (no assets). Silent if audio is unavailable or blocked. */
export function startRingtone(): Ringtone {
  const Ctor: typeof AudioContext | undefined =
    typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined
  if (!Ctor) return { stop: () => undefined }
  let ctx: AudioContext
  try {
    ctx = new Ctor()
  } catch {
    return { stop: () => undefined }
  }
  const gain = ctx.createGain()
  gain.gain.value = 0.06
  gain.connect(ctx.destination)

  const beep = (freq: number, at: number, dur: number) => {
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    env.gain.setValueAtTime(0, at)
    env.gain.linearRampToValueAtTime(1, at + 0.02)
    env.gain.linearRampToValueAtTime(0, at + dur)
    osc.connect(env).connect(gain)
    osc.start(at)
    osc.stop(at + dur + 0.02)
  }
  const cycle = () => {
    const t = ctx.currentTime
    beep(659, t, 0.25)
    beep(880, t + 0.3, 0.25)
    beep(659, t + 1, 0.25)
    beep(880, t + 1.3, 0.25)
  }
  void ctx.resume().catch(() => undefined)
  cycle()
  const timer = setInterval(cycle, 3000)
  return {
    stop: () => {
      clearInterval(timer)
      void ctx.close().catch(() => undefined)
    },
  }
}
