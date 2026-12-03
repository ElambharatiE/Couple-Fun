import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { kindMeta } from '@/features/memories/kinds'
import { addDays, addMonths, buildMonthGrid, formatYmd, parseYmd, toYmd, weekdayOf, type Ymd } from './dates'
import type { CalendarEvent } from './hooks'
import type { Occurrence } from './recurrence'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

interface Props {
  /** First day of the visible month (yyyy-MM-01). */
  month: Ymd
  selected: Ymd
  today: Ymd
  occurrences: ReadonlyMap<Ymd, Occurrence<CalendarEvent>[]>
  onSelect: (date: Ymd) => void
  onMonthChange: (month: Ymd) => void
}

/**
 * Accessible month grid: one tab stop (the selected day), arrow keys move by day/week,
 * Home/End jump to the week's edges, PageUp/PageDown change month (Shift = year).
 */
export function MonthGrid({ month, selected, today, occurrences, onSelect, onMonthChange }: Props) {
  const grid = useMemo(() => {
    const p = parseYmd(month)
    return p ? buildMonthGrid(p.year, p.month, 0) : []
  }, [month])
  const focusAfterRender = useRef(false)
  const gridRef = useRef<HTMLTableElement>(null)
  const inVisibleMonth = selected.startsWith(month.slice(0, 7))
  const tabStop = inVisibleMonth ? selected : month

  useEffect(() => {
    if (!focusAfterRender.current) return
    focusAfterRender.current = false
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${selected}"]`)?.focus()
  }, [selected, month])

  function move(date: Ymd) {
    focusAfterRender.current = true
    onSelect(date)
    if (!date.startsWith(month.slice(0, 7))) onMonthChange(`${date.slice(0, 7)}-01`)
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, date: Ymd) {
    const key = e.key
    let next: Ymd | null = null
    if (key === 'ArrowLeft') next = addDays(date, -1)
    else if (key === 'ArrowRight') next = addDays(date, 1)
    else if (key === 'ArrowUp') next = addDays(date, -7)
    else if (key === 'ArrowDown') next = addDays(date, 7)
    else if (key === 'Home') next = addDays(date, -weekdayOf(date))
    else if (key === 'End') next = addDays(date, 6 - weekdayOf(date))
    else if (key === 'PageUp') next = addMonths(date, e.shiftKey ? -12 : -1)
    else if (key === 'PageDown') next = addMonths(date, e.shiftKey ? 12 : 1)
    if (next) {
      e.preventDefault()
      move(next)
    }
  }

  const title = formatYmd(month, 'MMMM yyyy')

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold" aria-live="polite">
          {title}
        </h2>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => move(today)}>
            Today
          </Button>
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => onMonthChange(addMonths(month, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => onMonthChange(addMonths(month, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      <table ref={gridRef} role="grid" aria-label={title} className="w-full table-fixed border-separate border-spacing-0.5 sm:border-spacing-1">
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
              <th key={d} scope="col" className="pb-1 text-center text-xs font-medium text-muted-foreground">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((week) => (
            <tr key={week[0].date}>
              {week.map((cell) => {
                const list = occurrences.get(cell.date) ?? []
                const isToday = cell.date === today
                const isSelected = cell.date === selected
                const label = `${formatYmd(cell.date, 'EEEE, MMMM d, yyyy')}${isToday ? ', today' : ''}${
                  list.length ? `, ${list.length} event${list.length > 1 ? 's' : ''}: ${list.map((o) => o.event.title).join(', ')}` : ''
                }`
                return (
                  <td key={cell.date} role="gridcell" aria-selected={isSelected} className="p-0">
                    <button
                      type="button"
                      data-date={cell.date}
                      tabIndex={cell.date === tabStop ? 0 : -1}
                      aria-label={label}
                      aria-current={isToday ? 'date' : undefined}
                      onClick={() => {
                        onSelect(cell.date)
                        if (!cell.inMonth) onMonthChange(`${cell.date.slice(0, 7)}-01`)
                      }}
                      onKeyDown={(e) => onKeyDown(e, cell.date)}
                      className={cn(
                        'flex h-14 w-full flex-col items-stretch rounded-xl border p-1 text-left transition sm:h-24 sm:p-1.5',
                        cell.inMonth ? 'bg-card' : 'bg-muted/40 text-muted-foreground',
                        isSelected ? 'border-primary ring-2 ring-primary/40' : 'border-transparent hover:border-border',
                      )}
                    >
                      <span className={cn('flex h-6 w-6 items-center justify-center self-start rounded-full text-xs font-medium sm:text-sm', isToday && 'bg-primary text-primary-foreground')}>
                        {Number(cell.date.slice(8))}
                      </span>
                      <span className="mt-auto flex flex-wrap gap-0.5 sm:hidden" aria-hidden>
                        {list.slice(0, 3).map((o, i) => (
                          <span key={`${o.event.id}-${i}`} className="h-1.5 w-1.5 rounded-full bg-primary" />
                        ))}
                      </span>
                      <span className="mt-1 hidden min-w-0 flex-col gap-0.5 sm:flex" aria-hidden>
                        {list.slice(0, 2).map((o, i) => (
                          <span key={`${o.event.id}-${i}`} className="truncate rounded bg-accent px-1 text-[11px] leading-4 text-accent-foreground">
                            {kindMeta(o.event.kind).emoji} {o.event.title}
                          </span>
                        ))}
                        {list.length > 2 && <span className="px-1 text-[11px] text-muted-foreground">+{list.length - 2} more</span>}
                      </span>
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function firstOfMonth(date: Ymd): Ymd {
  const p = parseYmd(date)
  return p ? toYmd(p.year, p.month, 1) : date
}
