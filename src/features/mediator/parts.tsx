import { useState } from 'react'
import { LifeBuoy, Lock, Sparkles, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Field } from '@/components/common/common'
import { CRISIS_TEXT, STATEMENT_LIMITS, validateStatement, type MediatorSummaryView, type StatementDraft } from './summary'

export function MediatorDisclaimer() {
  return (
    <Card className="border-primary/20 bg-accent/40">
      <CardContent className="space-y-2 p-5 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <LifeBuoy className="h-4 w-4 text-primary" aria-hidden /> A neutral AI facilitator, not a therapist
        </p>
        <p className="text-muted-foreground">
          Love Mediator helps you both put your side into words and find a few practical next steps. It does not take sides,
          diagnose, or replace therapy, counselling or other professional help. It can make mistakes, so use your own judgement.
          Your statements stay private until both of you have submitted, and are then processed by the AI provider configured for this app.
        </p>
        <p className="text-muted-foreground">{CRISIS_TEXT}</p>
      </CardContent>
    </Card>
  )
}

export function NewSessionForm({ busy, onCreate }: { busy: boolean; onCreate: (topic: string) => void }) {
  const [topic, setTopic] = useState('')
  const [touched, setTouched] = useState(false)
  const error = touched && !topic.trim() ? 'Give the conversation a short topic.' : undefined
  return (
    <Card>
      <CardHeader>
        <CardTitle>Talk something through</CardTitle>
        <CardDescription>Name the topic neutrally, like &ldquo;Planning our weekends&rdquo;. Your partner is notified.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            setTouched(true)
            if (topic.trim()) onCreate(topic.trim())
          }}
        >
          <Field label="Topic" htmlFor="mediator-topic" error={error}>
            <Input
              id="mediator-topic"
              value={topic}
              maxLength={STATEMENT_LIMITS.topic}
              onChange={(e) => setTopic(e.target.value)}
              aria-invalid={Boolean(error)}
              placeholder="What would you like to talk through?"
            />
          </Field>
          <Button type="submit" variant="gradient" loading={busy}>
            <Users /> Start session
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

export function StatementForm({
  initial,
  busy,
  onSubmit,
}: {
  initial?: Partial<StatementDraft>
  busy: boolean
  onSubmit: (d: StatementDraft) => void
}) {
  const [draft, setDraft] = useState<StatementDraft>({ what: initial?.what ?? '', felt: initial?.felt ?? '', needed: initial?.needed ?? '' })
  const [touched, setTouched] = useState(false)
  const errors = touched ? validateStatement(draft) : {}
  const set = (k: keyof StatementDraft) => (e: React.ChangeEvent<HTMLTextAreaElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="h-4 w-4" aria-hidden /> Your side, in private
        </CardTitle>
        <CardDescription>Your partner can&apos;t read this until you have both shared. Speak for yourself using &ldquo;I&rdquo; statements.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            setTouched(true)
            if (Object.keys(validateStatement(draft)).length === 0) onSubmit(draft)
          }}
        >
          <Field label="What happened, from your point of view?" htmlFor="stmt-what" error={errors.what}>
            <Textarea id="stmt-what" value={draft.what} maxLength={STATEMENT_LIMITS.what} onChange={set('what')} aria-invalid={Boolean(errors.what)} />
          </Field>
          <Field label="How did you feel?" htmlFor="stmt-felt" error={errors.felt}>
            <Textarea id="stmt-felt" value={draft.felt} maxLength={STATEMENT_LIMITS.felt} onChange={set('felt')} aria-invalid={Boolean(errors.felt)} />
          </Field>
          <Field label="What do you need going forward? (optional)" htmlFor="stmt-needed" error={errors.needed}>
            <Textarea id="stmt-needed" value={draft.needed} maxLength={STATEMENT_LIMITS.needed} onChange={set('needed')} aria-invalid={Boolean(errors.needed)} />
          </Field>
          <Button type="submit" variant="gradient" loading={busy}>
            Share my side privately
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function Bullets({ items }: { items: string[] }) {
  if (items.length === 0) return null
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  )
}

export function SafetyNotice({ summary }: { summary: MediatorSummaryView }) {
  return (
    <Card className="border-destructive/40 bg-destructive/5" role="alert">
      <CardContent className="space-y-2 p-5 text-sm">
        <p className="font-medium">This conversation sounds like it needs more than an app can offer.</p>
        <p>{summary.safety.message ?? 'Please consider reaching out to someone you trust or a professional.'}</p>
        {summary.safety.resources.length > 0 ? <Bullets items={summary.safety.resources} /> : <p>{CRISIS_TEXT}</p>}
      </CardContent>
    </Card>
  )
}

export function SummaryView({ summary, userId, partnerName }: { summary: MediatorSummaryView; userId: string; partnerName: string }) {
  return (
    <div className="space-y-4">
      {summary.safety.flagged && <SafetyNotice summary={summary} />}
      {summary.overview && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden /> Neutral summary
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">{summary.overview}</CardContent>
        </Card>
      )}
      {summary.perspectives.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {summary.perspectives.map((p, i) => (
            <Card key={`${p.userId}-${i}`}>
              <CardHeader>
                <CardTitle className="text-base">{p.userId === userId ? 'Your perspective' : `${partnerName}'s perspective`}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm">{p.summary}</p>
                {p.feelings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {p.feelings.map((f, j) => (
                      <Badge key={j} variant="secondary">
                        {f}
                      </Badge>
                    ))}
                  </div>
                )}
                {p.needs.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Needs</p>
                    <Bullets items={p.needs} />
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {summary.sharedGround.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Shared ground</CardTitle>
          </CardHeader>
          <CardContent>
            <Bullets items={summary.sharedGround} />
          </CardContent>
        </Card>
      )}
      {summary.conversationPrompts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Questions to talk through together</CardTitle>
          </CardHeader>
          <CardContent>
            <Bullets items={summary.conversationPrompts} />
          </CardContent>
        </Card>
      )}
      {summary.disclaimer && <p className="text-xs text-muted-foreground">{summary.disclaimer}</p>}
    </div>
  )
}
