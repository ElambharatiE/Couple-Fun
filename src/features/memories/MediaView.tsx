import { useState } from 'react'
import { ImageOff, Play } from 'lucide-react'
import { Skeleton } from '@/components/ui/card'
import { useSignedUrl } from '@/hooks/useSignedUrl'
import { cn } from '@/lib/utils'
import type { Row } from '@/types/database'

type MediaRef = Pick<Row<'media'>, 'path' | 'kind'>

interface SignedMediaProps {
  media: MediaRef
  alt?: string
  className?: string
  /** Thumbnail mode: videos render a muted first frame with a play badge instead of controls. */
  thumbnail?: boolean
  fit?: 'cover' | 'contain'
}

/** Renders a private couple-media image/video through a signed URL, with loading and error states. */
export function SignedMedia({ media, alt = '', className, thumbnail = false, fit = 'cover' }: SignedMediaProps) {
  const { data: url, isLoading, isError } = useSignedUrl('couple-media', media.path)
  const [broken, setBroken] = useState(false)
  const fitClass = fit === 'cover' ? 'object-cover' : 'object-contain'

  if (isLoading) return <Skeleton className={cn('h-full w-full', className)} />
  if (isError || !url || broken) {
    return (
      <div className={cn('flex h-full w-full items-center justify-center bg-muted text-muted-foreground', className)} role="img" aria-label={alt || 'Media unavailable'}>
        <ImageOff className="h-6 w-6" aria-hidden />
      </div>
    )
  }
  if (media.kind === 'video') {
    return thumbnail ? (
      <div className={cn('relative h-full w-full', className)}>
        <video src={`${url}#t=0.1`} muted playsInline preload="metadata" className={cn('h-full w-full', fitClass)} aria-label={alt || 'Video'} onError={() => setBroken(true)} />
        <span className="absolute inset-0 flex items-center justify-center bg-black/20 text-white" aria-hidden>
          <Play className="h-7 w-7" fill="currentColor" />
        </span>
      </div>
    ) : (
      <video src={url} controls playsInline preload="metadata" className={cn('h-full w-full', fitClass, className)} aria-label={alt || 'Video'} onError={() => setBroken(true)} />
    )
  }
  return <img src={url} alt={alt} loading="lazy" draggable={false} className={cn('h-full w-full', fitClass, className)} onError={() => setBroken(true)} />
}
