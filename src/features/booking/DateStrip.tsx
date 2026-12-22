import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { CalendarDialog } from '../../components/DatePicker'
import { addDays } from '../../lib/time'
import { dayWord, fullDate, monthLabel, slotCountText, tileParts, weekdayOf } from './stripWindow'

type Props = {
  /** The chosen day, "YYYY-MM-DD" in the venue's calendar. */
  value: string
  onChange: (date: string) => void
  /** The venue's operating today; the first bookable day. */
  today: string
  /** The last bookable day (the booking window). */
  lastDay: string
  /** Days of the week (0 = Sunday) the venue is closed. */
  closedDays: number[]
  /** The days shown, from useStripDays. */
  days: string[]
  /** Free slots by day for the chosen sport (T57.4). A day without an entry shows no count. */
  freeSlots?: Map<string, number>
  /** Today's last slot has started: with none free, today reads "Closed" instead of "Full" (T57.4a). */
  todayOver?: boolean
}

/**
 * The /book day picker (T11.4a): a heading with the day, previous/next chevrons one day at a time (T23.1), "Jump to date" (the calendar), and a
 * strip of up to 10 days that slides to keep the chosen day in view, each with its free slots under it (T57.4).
 */
export function DateStrip({ value, onChange, today, lastDay, closedDays, days, freeSlots, todayOver = false }: Props) {
  const [jumping, setJumping] = useState(false)
  const stripRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const firstDay = days[0]

  // On a phone the strip scrolls sideways: keep the chosen tile in view (inside the strip only).
  useEffect(() => {
    const strip = stripRef.current
    const tile = strip?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!strip || !tile) return
    const left = tile.offsetLeft - strip.offsetLeft
    if (left < strip.scrollLeft || left + tile.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo?.({ left: left - (strip.clientWidth - tile.offsetWidth) / 2 })
    }
  }, [value, firstDay])

  return (
    <div className="date-strip card" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="sr-only">Date</span>
      <div className="date-strip-head">
        <button type="button" className="btn btn-outline icon-btn" aria-label="Previous day"
          disabled={value <= today} onClick={() => onChange(addDays(value, -1))}>
          <ChevronLeft aria-hidden="true" className="chevron-icon" />
        </button>
        <h2 className="date-strip-day" aria-live="polite">
          <span className="date-strip-word">{dayWord(value, today)}</span>{' '}
          <span className="date-strip-full">{fullDate(value)}</span>
        </h2>
        <button type="button" className="btn btn-outline date-strip-jump" aria-haspopup="dialog" onClick={() => setJumping(true)}>
          <CalendarDays aria-hidden="true" className="social-icon" /><span className="date-strip-jump-label">Jump to date</span>
        </button>
        <button type="button" className="btn btn-outline icon-btn" aria-label="Next day"
          disabled={value >= lastDay} onClick={() => onChange(addDays(value, 1))}>
          <ChevronRight aria-hidden="true" className="chevron-icon" />
        </button>
      </div>
      <p className="date-strip-month">{monthLabel(days[0], days[days.length - 1])}</p>
      <div className="date-strip-days" ref={stripRef}>
        {days.map((d) => {
          const { weekday, day, name } = tileParts(d)
          const closed = closedDays.includes(weekdayOf(d))
          const free = closed ? undefined : freeSlots?.get(d)
          const count = free === undefined ? '' : slotCountText(free, d === today && todayOver)
          return (
            <button key={d} type="button" className={`date-tile${d === today ? ' is-today' : ''}`} aria-pressed={d === value}
              disabled={closed} onClick={() => onChange(d)}>
              <span className="date-tile-weekday" aria-hidden="true">{weekday}</span>
              <span className="date-tile-day" aria-hidden="true">{day}</span>
              {/* Always there, so the tiles keep their height when the counts arrive. */}
              <span className="date-tile-count" aria-hidden="true">{count}</span>
              <span className="sr-only">{name}{d === today ? ', today' : ''}{closed ? ', closed' : ''}{count && `, ${count.toLowerCase()}`}</span>
            </button>
          )
        })}
      </div>
      {jumping && (
        <CalendarDialog title="Choose a date" selected={value} today={today} min={today} max={lastDay} closedDays={closedDays}
          onSelect={onChange} onClose={() => setJumping(false)} />
      )}
    </div>
  )
}
