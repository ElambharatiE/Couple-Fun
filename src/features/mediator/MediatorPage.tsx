import { useState } from 'react'
import { Plus, Scale } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { cn } from '@/lib/utils'
import { useCreateSession, useMediatorRealtime, useMediatorSessions } from './hooks'
import { MediatorDisclaimer, NewSessionForm } from './parts'
import { SessionView } from './SessionView'
import { normalizeStatus } from './summary'

const STATUS_LABEL = { collecting: 'Sharing sides', summarized: 'Choosing', agreed: 'Agreed', closed: 'Closed' } as const

export default function MediatorPage() {
  const { coupleId, userId, partner } = useActiveCouple()
  const partnerName = partner?.display_name || 'Your partner'
  useMediatorRealtime(coupleId)
  const sessionsQ = useMediatorSessions(coupleId)
  // undefined = follow the open session (if any); 'new' = show the start form; otherwise a chosen session id.
  const [choice, setChoice] = useState<string | undefined>(undefined)
  const create = useCreateSession((id) => setChoice(id))

  const sessions = sessionsQ.data ?? []
  const openSession = sessions.find((s) => ['collecting', 'summarized'].includes(normalizeStatus(s.status)))
  const selected = choice === 'new' ? undefined : choice ? sessions.find((s) => s.id === choice) : openSession
  const showNew = choice === 'new' || (!selected && !sessionsQ.isLoading)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        title="Love Mediator"
        description="A calm, neutral space to talk things through together."
        icon={Scale}
        actions={
          !showNew && (
            <Button variant="outline" size="sm" onClick={() => setChoice('new')}>
              <Plus /> New session
            </Button>
          )
        }
      />
      <MediatorDisclaimer />

      {sessionsQ.isLoading && <ListSkeleton rows={2} />}
      {sessionsQ.isError && <ErrorState error={sessionsQ.error} onRetry={() => void sessionsQ.refetch()} />}

      {showNew && !sessionsQ.isLoading && (
        <>
          {openSession && choice === 'new' && (
            <p className="text-sm text-muted-foreground">
              You already have a session in progress. Starting another leaves it open, so you may want to{' '}
              <button type="button" className="text-primary underline" onClick={() => setChoice(openSession.id)}>
                continue it
              </button>{' '}
              first.
            </p>
          )}
          <NewSessionForm busy={create.isPending} onCreate={(t) => create.mutate(t)} />
        </>
      )}

      {selected && <SessionView key={selected.id} session={selected} userId={userId} partnerName={partnerName} />}

      {sessionsQ.data && sessions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Past sessions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setChoice(s.id)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm transition-colors hover:bg-accent/50',
                  selected?.id === s.id && 'border-primary/50 bg-accent/40',
                )}
              >
                <span className="min-w-0 truncate font-medium">{s.topic}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleDateString()}</span>
                  <Badge variant={normalizeStatus(s.status) === 'agreed' ? 'success' : 'muted'}>{STATUS_LABEL[normalizeStatus(s.status)]}</Badge>
                </span>
              </button>
            ))}
          </CardContent>
        </Card>
      )}

    </div>
  )
}
