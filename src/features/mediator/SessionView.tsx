import { useState } from 'react'
import { CheckCircle2, Hourglass, Sparkles, ThumbsUp, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { ErrorState, IntegrationUnavailable, ListSkeleton } from '@/components/common/common'
import { celebrate } from '@/lib/celebrate'
import { errorMessage } from '@/lib/utils'
import { isAiNotConfigured, isRateLimited, type AiSession } from '@/api/ai'
import { useAgreement, useCloseSession, useGenerateSummary, useStatements, useSubmitStatement, useVote, useVotes } from './hooks'
import { StatementForm, SummaryView } from './parts'
import { countSubmitted, normalizeStatus, parseSolutions, parseSummary, voteState, type Solution } from './summary'

interface Props {
  session: AiSession
  userId: string
  partnerName: string
}

export function SessionView({ session, userId, partnerName }: Props) {
  const status = normalizeStatus(session.status)
  const statementsQ = useStatements(session.id, status === 'collecting')
  const submit = useSubmitStatement(session.id)
  const generate = useGenerateSummary(session.id)
  const close = useCloseSession(session.id)
  const [editing, setEditing] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)

  const summary = parseSummary(session.summary)
  const solutions = parseSolutions(session.solutions)
  const open = status === 'collecting' || status === 'summarized'

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle>{session.topic}</CardTitle>
            <CardDescription>Started {new Date(session.created_at).toLocaleDateString()}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={status} />
            {open && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmClose(true)}>
                <XCircle /> Close
              </Button>
            )}
          </div>
        </CardHeader>
      </Card>

      {status === 'collecting' && (
        <>
          {statementsQ.isLoading && <ListSkeleton rows={2} />}
          {statementsQ.isError && <ErrorState error={statementsQ.error} onRetry={() => void statementsQ.refetch()} />}
          {statementsQ.data && (
            <CollectingStep
              statements={statementsQ.data}
              userId={userId}
              partnerName={partnerName}
              editing={editing}
              setEditing={setEditing}
              submitting={submit.isPending}
              onSubmit={(d) => submit.mutate(d, { onSuccess: () => setEditing(false) })}
              generating={generate.isPending}
              onGenerate={() => generate.mutate()}
              generateError={generate.error}
            />
          )}
        </>
      )}

      {status !== 'collecting' && !summary && (
        <Card>
          <CardContent className="p-5 text-sm text-muted-foreground">This session was closed before a summary was created.</CardContent>
        </Card>
      )}

      {summary && <SummaryView summary={summary} userId={userId} partnerName={partnerName} />}

      {summary && solutions.length > 0 && <SolutionsStep session={session} status={status} solutions={solutions} userId={userId} />}

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Close this session?"
        description="Closing ends the conversation. You can start a new session any time. Nothing is deleted."
        confirmLabel="Close session"
        onConfirm={async () => {
          await close.mutateAsync()
        }}
      />
    </div>
  )
}

function StatusBadge({ status }: { status: ReturnType<typeof normalizeStatus> }) {
  const map = {
    collecting: ['Sharing sides', 'secondary'],
    summarized: ['Choosing next steps', 'default'],
    agreed: ['Agreement reached', 'success'],
    closed: ['Closed', 'muted'],
  } as const
  const [label, variant] = map[status]
  return <Badge variant={variant}>{label}</Badge>
}

interface CollectingProps {
  statements: { user_id: string; what_happened: string; how_felt: string; what_needed: string | null }[]
  userId: string
  partnerName: string
  editing: boolean
  setEditing: (v: boolean) => void
  submitting: boolean
  onSubmit: (d: { what: string; felt: string; needed: string }) => void
  generating: boolean
  onGenerate: () => void
  generateError: Error | null
}

function CollectingStep(p: CollectingProps) {
  const mine = p.statements.find((s) => s.user_id === p.userId)
  const bothIn = countSubmitted(p.statements) >= 2

  if (!mine || p.editing) {
    return (
      <StatementForm
        initial={mine ? { what: mine.what_happened, felt: mine.how_felt, needed: mine.what_needed ?? '' } : undefined}
        busy={p.submitting}
        onSubmit={p.onSubmit}
      />
    )
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        {bothIn ? (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> Both of you have shared your side.
            </p>
            <p className="text-sm text-muted-foreground">
              Create a neutral summary of both perspectives with a few ideas to move forward. Either of you can do this; it only needs to happen once.
            </p>
            <GenerateError error={p.generateError} />
            <div className="flex flex-wrap gap-2">
              <Button variant="gradient" loading={p.generating} onClick={p.onGenerate}>
                <Sparkles /> Generate neutral summary
              </Button>
              <Button variant="outline" onClick={() => p.setEditing(true)} disabled={p.generating}>
                Edit my side
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <Hourglass className="h-4 w-4 text-primary" aria-hidden /> Your side is saved privately.
            </p>
            <p className="text-sm text-muted-foreground">Waiting for {p.partnerName} to share theirs. This page updates by itself.</p>
            <Button variant="outline" onClick={() => p.setEditing(true)}>
              Edit my side
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function GenerateError({ error }: { error: Error | null }) {
  if (!error) return null
  if (isAiNotConfigured(error)) {
    return <IntegrationUnavailable name="The AI mediator" envVars={['AI_API_KEY', 'AI_BASE_URL', 'AI_MODEL']} docs="See docs/FEATURE_NOTES_AI.md." />
  }
  return (
    <p role="alert" className="text-sm text-destructive">
      {isRateLimited(error) ? 'You have reached the AI limit for now. Please try again later.' : errorMessage(error)}
    </p>
  )
}

function SolutionsStep({ session, status, solutions, userId }: { session: AiSession; status: ReturnType<typeof normalizeStatus>; solutions: Solution[]; userId: string }) {
  const votesQ = useVotes(session.id, status === 'summarized')
  const agreementQ = useAgreement(session.id, status === 'agreed')
  const vote = useVote(session.id, () => celebrate('big'))
  const state = voteState(votesQ.data ?? [], userId)

  if (status === 'agreed') {
    const a = agreementQ.data
    const fallback = solutions.find((s) => s.id === (state.phase === 'agreed' ? state.solutionId : ''))
    const title = a?.solution_title ?? fallback?.title
    const text = a?.solution_text ?? fallback?.description
    return (
      <Card className="border-success/40 bg-success/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-success" aria-hidden /> You agreed on a next step
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {title && <p className="font-medium">{title}</p>}
          {text && <p className="text-muted-foreground">{text}</p>}
        </CardContent>
      </Card>
    )
  }

  if (status !== 'summarized') {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ideas that were suggested</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {solutions.map((s) => (
            <div key={s.id} className="text-sm">
              <p className="font-medium">{s.title}</p>
              <p className="text-muted-foreground">{s.description}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    )
  }

  const mine = state.phase === 'waiting-partner' || state.phase === 'mismatch' ? state.mine : null
  const theirs = state.phase === 'mismatch' ? state.theirs : null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Choose a next step</CardTitle>
        <CardDescription>
          Each of you picks the idea you would like to try. When you choose the same one, it becomes your agreement. Your partner&apos;s pick stays hidden until you have both voted.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {state.phase === 'waiting-partner' && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Hourglass className="h-4 w-4" aria-hidden /> Waiting for your partner to choose. You can change your pick until they do.
          </p>
        )}
        {state.phase === 'mismatch' && (
          <p role="status" className="rounded-xl bg-accent/60 p-3 text-sm">
            You picked different ideas. Talk it over, then either of you can change your pick.
          </p>
        )}
        {solutions.map((s) => (
          <div key={s.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3">
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <p className="font-medium">{s.title}</p>
              <p className="text-muted-foreground">{s.description}</p>
              <div className="flex gap-1.5">
                {mine === s.id && <Badge>Your pick</Badge>}
                {theirs === s.id && <Badge variant="secondary">Partner&apos;s pick</Badge>}
              </div>
            </div>
            <Button
              size="sm"
              variant={mine === s.id ? 'secondary' : 'outline'}
              disabled={vote.isPending || mine === s.id}
              loading={vote.isPending && vote.variables === s.id}
              onClick={() => vote.mutate(s.id)}
            >
              <ThumbsUp /> {mine === s.id ? 'Chosen' : 'Choose this'}
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
