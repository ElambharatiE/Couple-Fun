import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Check, Copy, Lightbulb, Lock, Sparkles, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge, Card, CardContent } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { Field, IntegrationUnavailable, PageHeader } from '@/components/common/common'
import { askAssistant, isAiNotConfigured, isRateLimited, type AiError, type AssistantKind, type AssistantResponse } from '@/api/ai'
import { errorMessage } from '@/lib/utils'
import { ASSISTANT_TABS, buildInputs, kindFromMode, tabFor, toCards, validateForm, type FormField, type ResultCard } from './config'

type Values = Record<string, string>

const selectClass =
  'flex h-11 w-full rounded-xl border border-input bg-card/70 px-3 text-sm shadow-sm focus-visible:border-ring disabled:opacity-50'

export default function AssistantPage() {
  const [params, setParams] = useSearchParams()
  const active = kindFromMode(params.get('mode'))
  const [forms, setForms] = useState<Partial<Record<AssistantKind, Values>>>({})
  const [results, setResults] = useState<Partial<Record<AssistantKind, AssistantResponse>>>({})

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Romantic Assistant" description="Words, dates and gifts, with a little help from AI." icon={Wand2} />
      <p className="flex items-start gap-2 rounded-xl bg-accent/40 p-3 text-xs text-muted-foreground">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        Only what you type on this page is sent to the AI provider. Your chat, journal, wishlist and your partner&apos;s private details are never included. Suggestions are ideas, so review them before using them.
      </p>

      <Tabs value={active} onValueChange={(v) => setParams({ mode: v }, { replace: true })}>
        <TabsList aria-label="Assistant tools">
          {ASSISTANT_TABS.map((t) => (
            <TabsTrigger key={t.kind} value={t.kind}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {ASSISTANT_TABS.map((t) => (
          <TabsContent key={t.kind} value={t.kind}>
            <Panel
              kind={t.kind}
              values={forms[t.kind] ?? {}}
              onValues={(v) => setForms((f) => ({ ...f, [t.kind]: v }))}
              result={results[t.kind] ?? null}
              onResult={(r) => setResults((s) => ({ ...s, [t.kind]: r }))}
            />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}

interface PanelProps {
  kind: AssistantKind
  values: Values
  onValues: (v: Values) => void
  result: AssistantResponse | null
  onResult: (r: AssistantResponse) => void
}

function Panel({ kind, values, onValues, result, onResult }: PanelProps) {
  const tab = tabFor(kind)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mutation = useMutation<AssistantResponse, AiError, Values>({
    mutationFn: (inputs) => askAssistant(kind, inputs),
    onSuccess: onResult,
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const found = validateForm(kind, values)
    setErrors(found)
    if (Object.keys(found).length === 0) mutation.mutate(buildInputs(kind, values))
  }

  const cards = result ? toCards(result) : []

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-4 p-5">
          <p className="text-sm text-muted-foreground">{tab.blurb}</p>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {tab.fields.map((f) => (
              <FieldInput key={f.name} kind={kind} field={f} value={values[f.name] ?? ''} error={errors[f.name]} onChange={(v) => onValues({ ...values, [f.name]: v })} />
            ))}
            <Button type="submit" variant="gradient" loading={mutation.isPending}>
              <Sparkles /> {tab.submitLabel}
            </Button>
          </form>
        </CardContent>
      </Card>

      {mutation.error && <PanelError error={mutation.error} />}

      {cards.length > 0 && (
        <section aria-label="Suggestions" className="space-y-3">
          {cards.map((c) => (
            <ResultCardView key={c.key} card={c} />
          ))}
          {result && result.tips.length > 0 && (
            <Card>
              <CardContent className="space-y-1 p-4 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <Lightbulb className="h-4 w-4 text-primary" aria-hidden /> Tips
                </p>
                <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  {result.tips.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          {result?.disclaimer && <p className="text-xs text-muted-foreground">{result.disclaimer}</p>}
        </section>
      )}
      {result && cards.length === 0 && !mutation.isPending && (
        <p className="text-sm text-muted-foreground">No suggestions came back this time. Try adding more detail.</p>
      )}
    </div>
  )
}

function FieldInput({ kind, field, value, error, onChange }: { kind: AssistantKind; field: FormField; value: string; error?: string; onChange: (v: string) => void }) {
  const id = `assistant-${kind}-${field.name}`
  return (
    <Field label={field.label + (field.required ? '' : ' (optional)')} htmlFor={id} error={error}>
      {field.type === 'select' ? (
        <select id={id} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : field.type === 'textarea' ? (
        <Textarea id={id} value={value} maxLength={field.max} placeholder={field.placeholder} aria-invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input id={id} value={value} maxLength={field.max} placeholder={field.placeholder} aria-invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  )
}

function PanelError({ error }: { error: AiError }) {
  if (isAiNotConfigured(error)) {
    return <IntegrationUnavailable name="The AI assistant" envVars={['AI_API_KEY', 'AI_BASE_URL', 'AI_MODEL']} docs="See docs/FEATURE_NOTES_AI.md." />
  }
  if (error.code === 'SAFETY_CONCERN') {
    return (
      <Card className="border-destructive/40 bg-destructive/5" role="alert">
        <CardContent className="p-4 text-sm">{error.message}</CardContent>
      </Card>
    )
  }
  return (
    <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
      {isRateLimited(error) ? 'You have reached the AI limit for now. Please try again later.' : errorMessage(error)}
    </p>
  )
}

function ResultCardView({ card }: { card: ResultCard }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(card.copyText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error('Could not copy. Select the text and copy it manually.')
    }
  }
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            {card.title && <p className="font-medium">{card.title}</p>}
            {card.body && <p className="whitespace-pre-wrap text-sm">{card.body}</p>}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void copy()} aria-label="Copy suggestion">
            {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        {card.meta.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {card.meta.map((m) => (
              <Badge key={m.label} variant="secondary">
                {m.label}: {m.value}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
