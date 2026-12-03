import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { parseCoupleCode } from './code'

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>
}
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike

function detectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  return ctor ?? null
}

export const canScanQr = (): boolean => detectorCtor() !== null && Boolean(navigator.mediaDevices?.getUserMedia)

/** Camera QR scanner built on the native BarcodeDetector; render only when `canScanQr()` is true. */
export function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const Detector = detectorCtor()
    if (!Detector) return
    const detector = new Detector({ formats: ['qr_code'] })
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        const video = videoRef.current
        if (!video || stopped) return
        video.srcObject = stream
        await video.play()
        const tick = async () => {
          if (stopped) return
          try {
            const found = await detector.detect(video)
            for (const item of found) {
              const code = parseCoupleCode(item.rawValue)
              if (code) {
                onCode(code)
                return
              }
            }
          } catch {
            /* frame not ready */
          }
          raf = requestAnimationFrame(() => void tick())
        }
        void tick()
      } catch {
        setError('Camera access was blocked. Allow camera permission or type the code instead.')
      }
    }
    void start()

    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="aspect-square w-full object-cover" muted playsInline />
        <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/70" aria-hidden />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Camera className="h-4 w-4" /> Point your camera at your partner&apos;s QR code.
        </p>
      )}
      <Button variant="outline" size="sm" onClick={onClose}>
        <X className="h-4 w-4" /> Close scanner
      </Button>
    </div>
  )
}
