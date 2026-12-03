import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CalendarHeart, Edit3, Hourglass, MapPin, Plus, Repeat, Settings as SettingsIcon, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { refreshReminders } from '@/api/calendar'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { Badge, Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { kindMeta } from '@/features/memories/kinds'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { addDays, diffDays, formatYmd, type Ymd } from './dates'
import { EventFormDialog } from './EventFormDialog'
import { useCalendarEvents, useCalendarMutations, useCoupleToday, useUpcomingEvents, type CalendarEvent } from './hooks'
import { MonthGrid, firstOfMonth } from './MonthGrid'
import {
  countdownLabel,
  daysTogether,
  expandOccurrences,
  nextDayMilestone,
  nextOccurrence,
  ordinal,
  relationshipDuration,
  type Occurrence,
} from './recurrence'

export default function CalendarPage() {
  const { coupleId, couple, userId } = useActiveCouple()
  const events = useCalendarEvents()
  const upcoming = useUpcomingEvents(8)
  const today = useCoupleToday()
  const { remove } = useCalendarMutations(userId)

  const [selected, setSelected] = useState<Ymd>(today)
  const [month, setMonth] = useState<Ymd>(firstOfMonth(today))
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CalendarEvent | null>(null)
  const [deleting, setDeleting] = useState<CalendarEvent | null>(null)

  // Idempotent server-side reminder generation (notifications are de-duplicated by key).
  useEffect(() => {
    refreshReminders().catch(() => undefined)
  }, [coupleId])

  const byDate = useMemo(() => {
    const map = new Map<Ymd, Occurrence<CalendarEvent>[]>()
    const list = expandOccurrences(events.data ?? [], addDays(month, -7), addDays(month, 42), today)
    for (const o of list) map.set(o.date, [...(map.get(o.date) ?? []), o])
    return map
  }, [events.data, month, today])

  const dayList = byDate.get(selected) ?? []
  const together = daysTogether(couple.relationship_start_date, today)
  const duration = couple.relationship_start_date ? relationshipDuration(couple.relationship_start_date, today) : null
  const milestone = couple.relationship_start_date && together !== null ? nextDayMilestone(couple.relationship_start_date, together) : null
  const nextAnniversary = couple.anniversary_date ? nextOccurrence({ event_date: couple.anniversary_date, recurs_yearly: true }, today) : null
  const nextEvent = upcoming.data[0]

  function openForm(event: CalendarEvent | null) {
    setEditing(event)
    setFormOpen(true)
  }

  async function confirmDelete() {
    if (!deleting) return
    try {
      await remove.mutateAsync(deleting.id)
      toast.success('Event deleted')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Calendar"
        icon={CalendarDays}
        description="Anniversaries, birthdays, trips and every date worth remembering."
        actions={
          <Button variant="gradient" onClick={() => openForm(null)}>
            <Plus /> Add event
          </Button>
        }
      />

      <div className="mb-6 grid gap-3 md:grid-cols-3">
        <Card className="bg-gradient-to-br from-accent to-secondary p-5">
          <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <CalendarHeart className="h-4 w-4" aria-hidden /> Days together
          </p>
          {together !== null ? (
            <>
              <p className="mt-1 font-display text-4xl font-semibold text-gradient">{together.toLocaleString('en')}</p>
              {duration && (
                <p className="text-sm text-muted-foreground">
                  {duration.years} yr · {duration.months} mo · {duration.days} d
                </p>
              )}
              {milestone && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Day {milestone.days.toLocaleString('en')} is on {formatYmd(milestone.date)} ({milestone.remaining} to go)
                </p>
              )}
            </>
          ) : (
            <SettingsHint text="Add your relationship start date to count your days together." />
          )}
        </Card>

        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Hourglass className="h-4 w-4" aria-hidden /> Next special date
          </p>
          {nextEvent ? (
            <>
              <p className="mt-1 font-display text-2xl font-semibold">{countdownLabel(nextEvent.daysUntil)}</p>
              <p className="text-sm">
                {kindMeta(nextEvent.event.kind).emoji} {nextEvent.event.title}
              </p>
              <p className="text-xs text-muted-foreground">{formatYmd(nextEvent.date, 'EEEE, MMM d')}</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Nothing planned yet. Add an event to start a countdown.</p>
          )}
        </Card>

        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">💍 Anniversary</p>
          {nextAnniversary ? (
            <>
              <p className="mt-1 font-display text-2xl font-semibold">{countdownLabel(diffDays(today, nextAnniversary))}</p>
              <p className="text-xs text-muted-foreground">{formatYmd(nextAnniversary, 'EEEE, MMM d, yyyy')}</p>
            </>
          ) : (
            <SettingsHint text="Set your anniversary date to see a countdown." />
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="p-3 sm:p-5">
          {events.isError ? (
            <ErrorState error={events.error} onRetry={() => void events.refetch()} title="We couldn't load your calendar" />
          ) : (
            <MonthGrid month={month} selected={selected} today={today} occurrences={byDate} onSelect={setSelected} onMonthChange={setMonth} />
          )}
        </Card>

        <div className="space-y-6">
          <section aria-labelledby="day-heading">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="day-heading" className="text-base font-semibold">
                {formatYmd(selected, 'EEEE, MMM d')}
              </h2>
              <Button variant="outline" size="sm" onClick={() => openForm(null)}>
                <Plus /> Add
              </Button>
            </div>
            {events.isLoading ? (
              <ListSkeleton rows={1} />
            ) : dayList.length === 0 ? (
              <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Nothing on this day.</p>
            ) : (
              <ul className="space-y-2">
                {dayList.map((o) => (
                  <AgendaRow key={`${o.event.id}-${o.date}`} occurrence={o} showCountdown={false} onEdit={openForm} onDelete={setDeleting} />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="upcoming-heading">
            <h2 id="upcoming-heading" className="mb-2 text-base font-semibold">
              Coming up
            </h2>
            {events.isLoading ? (
              <ListSkeleton rows={3} />
            ) : upcoming.data.length === 0 ? (
              <EmptyState icon={CalendarDays} title="No upcoming events" description="Add something to look forward to." className="py-8" />
            ) : (
              <ul className="space-y-2">
                {upcoming.data.map((o) => (
                  <AgendaRow key={`${o.event.id}-${o.date}`} occurrence={o} showCountdown onEdit={openForm} onDelete={setDeleting} />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {formOpen && <EventFormDialog key={editing?.id ?? 'new'} open={formOpen} onOpenChange={setFormOpen} event={editing} defaultDate={editing ? undefined : selected} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this event?"
        description={<>“{deleting?.title}” will be removed for both of you{deleting?.recurs_yearly ? ', including every future year' : ''}.</>}
        confirmLabel="Delete event"
        destructive
        onConfirm={confirmDelete}
      />
    </div>
  )
}

function SettingsHint({ text }: { text: string }) {
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      {text}{' '}
      <Link to="/app/settings" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
        <SettingsIcon className="h-3.5 w-3.5" aria-hidden /> Open settings
      </Link>
    </p>
  )
}

interface RowProps {
  occurrence: Occurrence<CalendarEvent>
  showCountdown: boolean
  onEdit: (event: CalendarEvent) => void
  onDelete: (event: CalendarEvent) => void
}

function AgendaRow({ occurrence, showCountdown, onEdit, onDelete }: RowProps) {
  const { event, date, daysUntil, years } = occurrence
  const meta = kindMeta(event.kind)
  const isSystem = event.system_key !== null
  return (
    <li className="flex gap-3 rounded-2xl border bg-card p-3 shadow-soft">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-xl" aria-hidden>
        {meta.emoji}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium">{event.title}</p>
        <p className="text-xs text-muted-foreground">
          {formatYmd(date, 'EEE, MMM d, yyyy')}
          {showCountdown && ` · ${countdownLabel(daysUntil)}`}
        </p>
        {event.location && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" aria-hidden /> {event.location}
          </p>
        )}
        {event.description && <p className="mt-1 text-sm">{event.description}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{meta.label}</Badge>
          {event.recurs_yearly && (
            <Badge variant="muted">
              <Repeat className="h-3 w-3" aria-hidden /> Yearly{years > 0 ? ` · ${ordinal(years)}` : ''}
            </Badge>
          )}
          {isSystem && (
            <Link to="/app/settings" className="text-xs text-primary underline-offset-4 hover:underline">
              Managed in Settings
            </Link>
          )}
        </div>
      </div>
      {!isSystem && (
        <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
          <Button variant="ghost" size="icon" aria-label={`Edit ${event.title}`} onClick={() => onEdit(event)}>
            <Edit3 />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Delete ${event.title}`} onClick={() => onDelete(event)}>
            <Trash2 />
          </Button>
        </div>
      )}
    </li>
  )
}
