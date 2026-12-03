import { useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { Loader2, Search, X } from 'lucide-react'
import { searchMessages } from '@/api/chat'
import { Input } from '@/components/ui/input'
import type { ChatMessage } from './messageLogic'
import { mergeSearchResults, messagePreview, searchLoaded } from './messageLogic'

interface Props {
  coupleId: string
  messages: readonly ChatMessage[]
  meId: string
  partnerName: string
  onPick: (m: ChatMessage) => void
  onClose: () => void
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/** Search bar + results. Loaded messages match instantly; the server (ilike) fills in older history. */
export function ChatSearch({ coupleId, messages, meId, partnerName, onPick, onClose }: Props) {
  const [term, setTerm] = useState('')
  const debounced = useDebounced(term.trim(), 300)
  const [server, setServer] = useState<{ term: string; rows: ChatMessage[] } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (debounced.length < 2) return
    let cancelled = false
    searchMessages(coupleId, debounced)
      .then((rows) => {
        if (cancelled) return
        setServer({ term: debounced, rows })
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [coupleId, debounced])

  const results = useMemo(() => {
    const t = term.trim()
    if (t.length < 2) return []
    const remote = server?.term === debounced ? server.rows : []
    return mergeSearchResults(searchLoaded(messages, t), remote).slice().reverse()
  }, [messages, term, server, debounced])

  const searching = term.trim().length >= 2 && server?.term !== debounced && !failed

  return (
    <div className="border-b bg-card/80 p-2 backdrop-blur">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search this conversation" aria-label="Search messages" className="h-10 pl-9" onKeyDown={(e) => e.key === 'Escape' && onClose()} />
        </div>
        <button type="button" onClick={onClose} aria-label="Close search" className="rounded-full p-2 hover:bg-accent">
          <X className="h-5 w-5" />
        </button>
      </div>
      {term.trim().length >= 2 && (
        <div className="mt-2 max-h-56 overflow-y-auto" role="region" aria-label="Search results" aria-live="polite">
          {searching && results.length === 0 && (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Searching…
            </p>
          )}
          {failed && results.length === 0 && <p className="p-3 text-sm text-destructive">Search failed. Check your connection and try again.</p>}
          {!searching && !failed && results.length === 0 && <p className="p-3 text-sm text-muted-foreground">No messages found.</p>}
          <ul>
            {results.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => onPick(m)} className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                  <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{m.sender_id === meId ? 'You' : partnerName}</span>
                    <time dateTime={m.created_at}>{format(new Date(m.created_at), 'd MMM yyyy, HH:mm')}</time>
                  </span>
                  <span className="line-clamp-2 text-sm">{messagePreview(m)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
