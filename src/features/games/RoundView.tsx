import { useState, type ReactNode } from 'react'
import { Check, Heart, HeartCrack, Hourglass, Send, X } from 'lucide-react'
import { Badge, Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { GameQuestionRow } from '@/api/games'
import { MAX_ANSWER_LENGTH, validateAnswer, type AnswerRole, type GameMode, type RoundState } from './gameLogic'

interface RoundViewProps {
  state: RoundState
  question: GameQuestionRow
  options: string[] | null
  mode: GameMode
  partnerName: string
  /** Predict: my partner's broadcast said their answer is in. */
  answerSignalled: boolean
  /** The last submit failed because the partner had not answered yet. */
  notReady: boolean
  busy: boolean
  hasNext: boolean
  onSubmit: (role: AnswerRole, value: string) => void
  onNext: () => void
}

export function RoundView({ state, question, options, mode, partnerName, answerSignalled, notReady, busy, hasNext, onSubmit, onNext }: RoundViewProps) {
  const youAnswerer = state.iAmAnswerer
  const answererName = youAnswerer ? 'You' : partnerName

  return (
    <Card className="animate-pop-in overflow-hidden">
      <div className="bg-gradient-to-br from-brand-blush/70 to-brand-lavender/60 px-5 py-6 text-center dark:from-brand-burgundy/40 dark:to-brand-lavender/20 sm:px-8">
        {question.category && <Badge variant="outline" className="mb-3 bg-card/60 capitalize">{question.category}</Badge>}
        <p className="font-display text-xl font-semibold leading-snug sm:text-2xl">{question.prompt}</p>
        {mode === 'predict' && (
          <p className="mt-3 text-sm text-foreground/70">
            {youAnswerer ? 'You answer this one — ' : `${partnerName} answers this one — `}
            {youAnswerer ? `${partnerName} will try to guess.` : 'you try to guess.'}
          </p>
        )}
      </div>

      <CardContent className="space-y-4 p-5 pt-5 sm:p-6">
        <PhaseBody
          state={state}
          options={options}
          partnerName={partnerName}
          answererName={answererName}
          answerSignalled={answerSignalled}
          notReady={notReady}
          busy={busy}
          onSubmit={onSubmit}
        />
        {state.phase === 'done' && (
          <Button variant="gradient" size="lg" className="w-full" onClick={onNext}>
            {hasNext ? 'Next round' : mode === 'prompt' ? 'Finish' : 'See results'}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function PhaseBody({
  state,
  options,
  partnerName,
  answererName,
  answerSignalled,
  notReady,
  busy,
  onSubmit,
}: {
  state: RoundState
  options: string[] | null
  partnerName: string
  answererName: string
  answerSignalled: boolean
  notReady: boolean
  busy: boolean
  onSubmit: (role: AnswerRole, value: string) => void
}) {
  switch (state.phase) {
    case 'answer':
      return <AnswerInput role="answer" label="Your answer" cta="Lock in my answer" options={options} busy={busy} onSubmit={onSubmit} hint="Be honest — your partner can't see it until they've guessed." />
    case 'guess':
      return (
        <div className="space-y-3">
          {notReady && !answerSignalled && (
            <Notice icon={<Hourglass className="h-4 w-4" aria-hidden />}>
              {partnerName} hasn&apos;t answered yet. Your guess will go through as soon as they do.
            </Notice>
          )}
          {answerSignalled && <Notice icon={<Heart className="h-4 w-4" aria-hidden />}>{partnerName} has answered — your turn to guess!</Notice>}
          <AnswerInput role="guess" label={`Your guess for ${partnerName}`} cta="Submit my guess" options={options} busy={busy} onSubmit={onSubmit} />
        </div>
      )
    case 'await_guess':
      return (
        <Waiting title={`Waiting for ${partnerName} to guess…`}>
          {state.answer && <Pill label="Your answer" value={state.answer.value} />}
        </Waiting>
      )
    case 'judge':
      return (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <Pill label="Your answer" value={state.answer?.value ?? ''} />
            <Pill label={`${partnerName}'s guess`} value={state.guess?.value ?? ''} />
          </div>
          <p className="text-center font-medium">Did {partnerName} get it right?</p>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" size="lg" loading={busy} onClick={() => onSubmit('judge', 'no')} aria-label="No, not quite">
              <X aria-hidden /> Not quite
            </Button>
            <Button variant="gradient" size="lg" loading={busy} onClick={() => onSubmit('judge', 'yes')} aria-label="Yes, they got it right">
              <Check aria-hidden /> Yes!
            </Button>
          </div>
        </div>
      )
    case 'await_judge':
      return (
        <Waiting title={`Waiting for ${partnerName} to say if you got it…`}>
          {state.guess && <Pill label="Your guess" value={state.guess.value} />}
          {state.answer && <Pill label={`${partnerName}'s answer`} value={state.answer.value} />}
        </Waiting>
      )
    case 'choose':
      return <AnswerInput role="choice" label="Your pick" cta="Lock in my pick" options={options} busy={busy} onSubmit={onSubmit} hint="Answers are revealed once you've both picked." />
    case 'await_partner':
      return (
        <Waiting title={`Waiting for ${partnerName} to pick…`}>
          {state.myChoice && <Pill label="You picked" value={state.myChoice.value} />}
        </Waiting>
      )
    case 'perform':
      return (
        <div className="space-y-3">
          <PerformInput busy={busy} onSubmit={onSubmit} />
        </div>
      )
    case 'partner_turn':
      return (
        <Notice icon={<Heart className="h-4 w-4" aria-hidden />}>
          This one is {answererName}&apos;s. Cheer them on — their response stays with them, so ask out loud! 💬
        </Notice>
      )
    case 'done':
      return <Reveal state={state} partnerName={partnerName} />
  }
}

function Reveal({ state, partnerName }: { state: RoundState; partnerName: string }) {
  if (state.myChoice && state.partnerChoice) {
    return (
      <div className="space-y-3">
        <Banner ok={state.isMatch === true} okText="It's a match! 💞" noText="Different picks — fun conversation ahead 💬" />
        <div className="grid gap-2 sm:grid-cols-2">
          <Pill label="You" value={state.myChoice.value} />
          <Pill label={partnerName} value={state.partnerChoice.value} />
        </div>
      </div>
    )
  }
  if (state.answer && state.guess) {
    const answererLabel = state.iAmAnswerer ? 'Your answer' : `${partnerName}'s answer`
    const guesserLabel = state.iAmAnswerer ? `${partnerName}'s guess` : 'Your guess'
    return (
      <div className="space-y-3">
        <Banner ok={state.isCorrect === true} okText="Nailed it! 🎯" noText="Not this time — now you know! 💡" />
        <div className="grid gap-2 sm:grid-cols-2">
          <Pill label={answererLabel} value={state.answer.value} />
          <Pill label={guesserLabel} value={state.guess.value} />
        </div>
      </div>
    )
  }
  return (
    <Notice icon={<Check className="h-4 w-4" aria-hidden />}>
      {state.answer ? `You shared: “${state.answer.value}”` : 'Response sent.'} Your partner will see it in person — tell them all about it! 💬
    </Notice>
  )
}

function AnswerInput({
  role,
  label,
  cta,
  options,
  busy,
  hint,
  onSubmit,
}: {
  role: AnswerRole
  label: string
  cta: string
  options: string[] | null
  busy: boolean
  hint?: string
  onSubmit: (role: AnswerRole, value: string) => void
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  function submit() {
    const result = validateAnswer(role, value, options)
    if (!result.ok) {
      setError(result.reason)
      return
    }
    setError(null)
    onSubmit(role, result.value)
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {options ? (
        <div role="radiogroup" aria-label={label} className="space-y-2">
          <div className={cn('grid gap-2', options.length === 2 ? 'sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2')}>
            {options.map((opt) => {
              const selected = value === opt
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setValue(opt)
                    setError(null)
                  }}
                  className={cn(
                    'flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left text-sm font-medium transition-all active:scale-[0.98]',
                    selected ? 'border-primary bg-primary/10 text-primary shadow-glow' : 'bg-card/60 hover:border-primary/40 hover:bg-accent/50',
                  )}
                >
                  <span>{opt}</span>
                  {selected && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor={`answer-${role}`} className="text-sm font-medium">
            {label}
          </label>
          <Textarea
            id={`answer-${role}`}
            value={value}
            maxLength={MAX_ANSWER_LENGTH}
            onChange={(e) => {
              setValue(e.target.value)
              setError(null)
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `answer-${role}-error` : undefined}
            placeholder="Type your answer…"
          />
          <p className="text-right text-xs text-muted-foreground">
            {value.length}/{MAX_ANSWER_LENGTH}
          </p>
        </div>
      )}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`answer-${role}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" variant="gradient" size="lg" className="w-full" loading={busy}>
        <Send aria-hidden /> {cta}
      </Button>
    </form>
  )
}

function PerformInput({ busy, onSubmit }: { busy: boolean; onSubmit: (role: AnswerRole, value: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) onSubmit('answer', value.trim())
      }}
    >
      <label htmlFor="prompt-response" className="text-sm font-medium">
        Your response (optional details — only you see this)
      </label>
      <Textarea id="prompt-response" value={value} maxLength={MAX_ANSWER_LENGTH} onChange={(e) => setValue(e.target.value)} placeholder="Answer here, or just tap “Done” after you’ve shared it out loud…" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Button type="button" variant="outline" size="lg" loading={busy} onClick={() => onSubmit('answer', 'Done ✅')}>
          <Check aria-hidden /> Done ✅
        </Button>
        <Button type="submit" variant="gradient" size="lg" loading={busy} disabled={!value.trim()}>
          <Send aria-hidden /> Save my response
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Skip anything that doesn&apos;t feel right — just tap “Done” and move on.</p>
    </form>
  )
}

function Waiting({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="space-y-3 text-center" role="status" aria-live="polite">
      <Heart className="mx-auto h-8 w-8 animate-heartbeat text-primary" fill="currentColor" aria-hidden />
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto grid max-w-sm gap-2 text-left">{children}</div>}
    </div>
  )
}

function Pill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border bg-secondary/50 px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words font-medium">{value}</p>
    </div>
  )
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-2xl bg-accent/60 px-4 py-3 text-sm text-accent-foreground">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{children}</span>
    </div>
  )
}

function Banner({ ok, okText, noText }: { ok: boolean; okText: string; noText: string }) {
  const Icon = ok ? Heart : HeartCrack
  return (
    <div
      className={cn(
        'flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-center font-semibold animate-pop-in',
        ok ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground',
      )}
    >
      <Icon className="h-5 w-5" aria-hidden />
      {ok ? okText : noText}
    </div>
  )
}
