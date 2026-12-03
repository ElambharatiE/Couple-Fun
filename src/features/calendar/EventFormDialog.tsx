import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import type { CalendarEventInput } from '@/api/calendar'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/controls'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { KIND_META, isMemoryKind } from '@/features/memories/kinds'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { errorMessage } from '@/lib/utils'
import { useCalendarMutations, useCoupleToday, type CalendarEvent } from './hooks'
import { EVENT_KINDS, eventSchema, type EventFormValues } from './schema'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  event?: CalendarEvent | null
  defaultDate?: string
}

export function EventFormDialog({ open, onOpenChange, event, defaultDate }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{event ? 'Edit event' : 'New event'}</DialogTitle>
          <DialogDescription>Both of you will see it, and we&apos;ll remind you ahead of time.</DialogDescription>
        </DialogHeader>
        <EventForm event={event ?? null} defaultDate={defaultDate} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function EventForm({ event, defaultDate, onDone }: { event: CalendarEvent | null; defaultDate?: string; onDone: () => void }) {
  const { userId } = useActiveCouple()
  const today = useCoupleToday()
  const { create, update } = useCalendarMutations(userId)
  const { register, handleSubmit, watch, setValue, formState } = useForm<EventFormValues>({
    resolver: zodResolver(eventSchema),
    defaultValues: {
      title: event?.title ?? '',
      event_date: event?.event_date ?? defaultDate ?? today,
      kind: event && isMemoryKind(event.kind) ? event.kind : 'special',
      location: event?.location ?? '',
      description: event?.description ?? '',
      recurs_yearly: event?.recurs_yearly ?? false,
      remind_days_before: String(event?.remind_days_before ?? 3),
    },
  })
  const kind = watch('kind')
  const yearly = watch('recurs_yearly')

  const onSubmit = handleSubmit(async (v) => {
    const input: CalendarEventInput = {
      title: v.title,
      event_date: v.event_date,
      kind: v.kind,
      location: v.location || null,
      description: v.description || null,
      recurs_yearly: v.recurs_yearly,
      remind_days_before: Number(v.remind_days_before),
    }
    try {
      if (event) await update.mutateAsync({ id: event.id, input })
      else await create.mutateAsync(input)
      toast.success(event ? 'Event updated' : 'Event added')
      onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="Title" htmlFor="event-title" error={formState.errors.title?.message}>
        <Input id="event-title" maxLength={120} placeholder="Anniversary dinner" aria-invalid={Boolean(formState.errors.title)} {...register('title')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date" htmlFor="event-date" error={formState.errors.event_date?.message}>
          <Input id="event-date" type="date" aria-invalid={Boolean(formState.errors.event_date)} {...register('event_date')} />
        </Field>
        <Field label="Kind" htmlFor="event-kind">
          <Select value={kind} onValueChange={(k) => isMemoryKind(k) && setValue('kind', k, { shouldDirty: true })}>
            <SelectTrigger id="event-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EVENT_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {KIND_META[k].emoji} {KIND_META[k].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="Location (optional)" htmlFor="event-location" error={formState.errors.location?.message}>
        <Input id="event-location" maxLength={120} {...register('location')} />
      </Field>
      <Field label="Notes (optional)" htmlFor="event-description" error={formState.errors.description?.message}>
        <Textarea id="event-description" maxLength={1000} className="min-h-[72px]" {...register('description')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
          <div>
            <Label htmlFor="event-yearly">Repeats every year</Label>
            <p className="text-xs text-muted-foreground">Birthdays, anniversaries…</p>
          </div>
          <Switch id="event-yearly" checked={yearly} onCheckedChange={(c) => setValue('recurs_yearly', c, { shouldDirty: true })} />
        </div>
        <Field label="Remind me (days before)" htmlFor="event-remind" error={formState.errors.remind_days_before?.message}>
          <Input id="event-remind" type="number" inputMode="numeric" min={0} max={60} aria-invalid={Boolean(formState.errors.remind_days_before)} {...register('remind_days_before')} />
        </Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="gradient" loading={create.isPending || update.isPending}>
          {event ? 'Save changes' : 'Add event'}
        </Button>
      </DialogFooter>
    </form>
  )
}
