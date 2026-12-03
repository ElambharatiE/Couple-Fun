import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Search } from 'lucide-react'
import { ErrorState, IntegrationUnavailable } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { searchGifs, giphyEnabled } from './giphy'
import { validateGifUrl } from './messageLogic'

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}

function PasteGif({ onPick }: { onPick: (url: string) => void }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    const problem = validateGifUrl(url)
    setError(problem)
    if (!problem) {
      onPick(url.trim())
      setUrl('')
    }
  }
  return (
    <form onSubmit={submit} className="space-y-1" noValidate>
      <label htmlFor="gif-url" className="text-xs font-medium text-muted-foreground">
        Or paste a direct GIF link (https, ending in .gif)
      </label>
      <div className="flex gap-2">
        <Input id="gif-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/funny.gif" inputMode="url" aria-invalid={Boolean(error)} aria-describedby={error ? 'gif-url-error' : undefined} className="h-9" />
        <Button type="submit" size="sm" variant="gradient" className="h-9">
          Send GIF
        </Button>
      </div>
      {error && (
        <p id="gif-url-error" role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

export function GifPanel({ onPick }: { onPick: (url: string) => void }) {
  const enabled = giphyEnabled()
  const [term, setTerm] = useState('')
  const q = useDebounced(term, 400)
  const results = useQuery({ queryKey: ['giphy', q], queryFn: ({ signal }) => searchGifs(q, signal), enabled, staleTime: 5 * 60_000 })

  return (
    <div className="max-h-72 animate-fade-in space-y-3 overflow-y-auto border-t bg-card/80 px-3 py-3" role="group" aria-label="GIF picker">
      {enabled ? (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search GIFs" aria-label="Search GIFs" className="h-9 pl-9" />
          </div>
          {results.isLoading && (
            <div className="flex justify-center py-6" role="status" aria-label="Loading GIFs">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            </div>
          )}
          {results.isError && <ErrorState error={results.error} onRetry={() => void results.refetch()} title="Couldn't load GIFs" />}
          {results.data && results.data.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No GIFs found.</p>}
          <ul className="grid grid-cols-3 gap-1.5">
            {results.data?.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => onPick(g.url)} aria-label={g.title || 'GIF'} className="block aspect-square w-full overflow-hidden rounded-lg bg-muted transition hover:scale-[1.03]">
                  <img src={g.previewUrl} alt={g.title} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
          <p className="text-right text-[10px] text-muted-foreground">Powered by GIPHY</p>
        </>
      ) : (
        <IntegrationUnavailable name="GIF search" envVars={['VITE_GIPHY_API_KEY']} />
      )}
      <PasteGif onPick={onPick} />
    </div>
  )
}
