import { useState } from 'react'
import { ImageOff, Play } from 'lucide-react'
import { Skeleton } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/overlays'
import { useSignedUrl } from '@/hooks/useSignedUrl'
import { cn } from '@/lib/utils'
import { AudioPlayer } from './AudioPlayer'
import { useMediaRow } from './hooks'
import { formatDuration, type ChatMessage } from './messageLogic'

function Unavailable({ label }: { label: string }) {
  return (
    <div className="flex h-24 w-48 items-center justify-center gap-2 rounded-xl bg-black/10 text-xs opacity-80">
      <ImageOff className="h-4 w-4" aria-hidden /> {label}
    </div>
  )
}

function useMessageMedia(mediaId: string | null) {
  const media = useMediaRow(mediaId)
  const url = useSignedUrl('couple-media', media.data?.path)
  return {
    media: media.data ?? null,
    url: url.data,
    loading: Boolean(mediaId) && (media.isLoading || (Boolean(media.data) && url.isLoading)),
    missing: !mediaId || (media.isSuccess && !media.data) || media.isError || url.isError,
  }
}

function ImageMedia({ message, onOpen }: { message: ChatMessage; onOpen: (url: string) => void }) {
  const { media, url, loading, missing } = useMessageMedia(message.media_id)
  const [broken, setBroken] = useState(false)
  if (missing || broken) return <Unavailable label="Photo unavailable" />
  const ratio = media?.width && media.height ? media.width / media.height : undefined
  if (loading || !url)
    return <Skeleton className="h-48 w-56 rounded-xl" style={ratio ? { aspectRatio: String(ratio), height: 'auto' } : undefined} />
  return (
    <button type="button" onClick={() => onOpen(url)} className="block overflow-hidden rounded-xl" aria-label="Open photo">
      <img src={url} alt="Photo shared in chat" loading="lazy" onError={() => setBroken(true)} className="max-h-80 w-full max-w-[16rem] object-cover sm:max-w-xs" />
    </button>
  )
}

function VideoMedia({ message }: { message: ChatMessage }) {
  const { url, loading, missing } = useMessageMedia(message.media_id)
  if (missing) return <Unavailable label="Video unavailable" />
  if (loading || !url) return <Skeleton className="h-44 w-60 rounded-xl" />
  return <video src={url} controls playsInline preload="metadata" aria-label="Video shared in chat" className="max-h-80 w-full max-w-[16rem] rounded-xl bg-black sm:max-w-xs" />
}

function VideoNote({ message }: { message: ChatMessage }) {
  const { media, url, loading, missing } = useMessageMedia(message.media_id)
  const [playing, setPlaying] = useState(false)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  if (missing) return <Unavailable label="Video message unavailable" />
  if (loading || !url) return <Skeleton className="h-48 w-48 rounded-full" />
  return (
    <button
      type="button"
      aria-label={playing ? 'Pause video message' : 'Play video message'}
      onClick={() => {
        if (!video) return
        if (video.paused) void video.play()
        else video.pause()
      }}
      className="group relative block h-48 w-48 overflow-hidden rounded-full bg-black ring-2 ring-white/40"
    >
      <video
        ref={setVideo}
        src={url}
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        className="h-full w-full -scale-x-100 object-cover"
      />
      {!playing && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/25">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-brand-burgundy">
            <Play className="h-5 w-5" fill="currentColor" aria-hidden />
          </span>
        </span>
      )}
      {media?.duration_ms ? (
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] tabular-nums text-white">{formatDuration(media.duration_ms)}</span>
      ) : null}
    </button>
  )
}

function Voice({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const { media, url, loading, missing } = useMessageMedia(message.media_id)
  if (missing) return <Unavailable label="Voice message unavailable" />
  return <AudioPlayer src={url} loading={loading} durationMs={media?.duration_ms} inverted={mine} />
}

function Gif({ message }: { message: ChatMessage }) {
  const [broken, setBroken] = useState(false)
  if (!message.gif_url || broken) return <Unavailable label="GIF unavailable" />
  return (
    <img
      src={message.gif_url}
      alt="GIF"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="max-h-64 w-full max-w-[16rem] rounded-xl object-cover sm:max-w-xs"
    />
  )
}

export function MessageMedia({ message, mine, onOpenImage }: { message: ChatMessage; mine: boolean; onOpenImage: (url: string) => void }) {
  switch (message.kind) {
    case 'image':
      return <ImageMedia message={message} onOpen={onOpenImage} />
    case 'video':
      return <VideoMedia message={message} />
    case 'video_note':
      return <VideoNote message={message} />
    case 'voice':
      return <Voice message={message} mine={mine} />
    case 'gif':
      return <Gif message={message} />
    default:
      return null
  }
}

export function ImageLightbox({ url, onClose }: { url: string | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(url)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn('max-w-3xl border-0 bg-black/90 p-2 text-white sm:p-3')}>
        <DialogTitle className="sr-only">Photo</DialogTitle>
        <DialogDescription className="sr-only">Full-size photo from your chat</DialogDescription>
        {url && <img src={url} alt="Full-size photo" className="mx-auto max-h-[80dvh] w-auto max-w-full rounded-xl object-contain" />}
      </DialogContent>
    </Dialog>
  )
}
