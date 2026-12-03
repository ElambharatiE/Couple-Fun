import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/overlays'
import type { Row } from '@/types/database'
import { SignedMedia } from './MediaView'

export interface LightboxItem {
  media: Row<'media'>
  caption: string
  detail?: string
}

interface Props {
  items: LightboxItem[]
  index: number | null
  onIndexChange: (index: number) => void
  onClose: () => void
}

export function Lightbox({ items, index, onIndexChange, onClose }: Props) {
  const current = index !== null ? items[index] : undefined
  const total = items.length

  function go(delta: number) {
    if (index === null || total === 0) return
    onIndexChange((index + delta + total) % total)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') go(1)
    else if (e.key === 'ArrowLeft') go(-1)
  }

  return (
    <Dialog open={Boolean(current)} onOpenChange={(o) => !o && onClose()}>
      {current && (
        <DialogContent className="max-w-4xl gap-3 p-3 sm:p-4" onKeyDown={onKeyDown}>
          <DialogTitle className="sr-only">{current.caption}</DialogTitle>
          <DialogDescription className="sr-only">
            Photo {(index ?? 0) + 1} of {total}. Use the arrow keys to move between photos.
          </DialogDescription>
          <div className="relative flex h-[60dvh] items-center justify-center overflow-hidden rounded-xl bg-black">
            <SignedMedia key={current.media.id} media={current.media} alt={current.caption} fit="contain" />
            {total > 1 && (
              <>
                <Button variant="secondary" size="icon" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full opacity-90" aria-label="Previous photo" onClick={() => go(-1)}>
                  <ChevronLeft />
                </Button>
                <Button variant="secondary" size="icon" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full opacity-90" aria-label="Next photo" onClick={() => go(1)}>
                  <ChevronRight />
                </Button>
              </>
            )}
          </div>
          <div className="px-1 pb-1">
            <p className="font-medium">{current.caption}</p>
            {current.detail && <p className="text-sm text-muted-foreground">{current.detail}</p>}
            {total > 1 && (
              <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
                {(index ?? 0) + 1} / {total}
              </p>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
