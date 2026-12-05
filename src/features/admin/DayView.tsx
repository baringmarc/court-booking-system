import { useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatHour } from '../../lib/format'
import { hourInZone, localHoursInZone } from '../../lib/time'
import { isAfterMidnight } from '../catalog/hours'
import { extrasSummary } from '../booking/extras'
import type { Slot } from '../booking/selection'
import type { Court } from '../catalog/api'
import type { AdminBooking } from './api'
import {
  blockPosition, bookingHref, bookingTimelineState, hourRange, nowLinePosition, timelineDay, timelineHourStarts, timelineWindow,
  TIMELINE_HOUR_PX, TIMELINE_STATE_LABELS,
  type TimelineSpan, type TimelineState,
} from './dashboard'

type DayBooking = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'source'
  | 'extras' | 'booking_group_id' | 'group_lead_id'>

type Props = {
  date: string
  courts: Pick<Court, 'id' | 'name'>[]
  /** The day's slots from get_availability: they give the timeline its hours, open play sessions and closures. */
  slots: Slot[]
  /** The day's active bookings, with full names (admins only, through RLS). */
  bookings: DayBooking[]
  timeZone: string
  /** Open play session titles by id (T9.11d); a block without one still says "Open play". */
  sessionTitle?: (id: string) => string | undefined
  /** For the now line and faded ended blocks (the dashboard's useNow). */
  now?: Date
  /** T42.3: today's open hours ("Open 6 AM – 10 PM"), shown with the empty day's message. */
  hoursLabel?: string
}

/** A booking's block is a link to that booking (T40.4b); open play and closures are plain blocks. */
type Block = { key: string; state: TimelineState; span: TimelineSpan; body: ReactNode; link?: { to: string; reference: string } }

/**
 * Today's courts as a timeline (T40.2, replacing T9.8's courts × hours table): courts as columns, hours down, each
 * booking, open play session and closure one block placed by time, and a now line while the day runs. On a phone
 * only the court picked in the switcher shows (CSS, `data-selected`).
 *
 * T42.3: it opens on about 5 hours around now, in a fixed-height box scrolled there (every hour stays rendered), with
 * Jump to now and Show full day; bookings earlier than the window are named in one line under it. An empty day says
 * so first and keeps its grid behind Show full day.
 */
export function DayView({ date, courts, slots, bookings, timeZone, sessionTitle, now = new Date(), hoursLabel }: Props) {
  const [selected, setSelected] = useState(courts[0]?.id)
  const [full, setFull] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const regionId = useId()
  const day = timelineDay(slots, bookings)
  const noBookings = bookings.length === 0
  // The grid collapses only when nothing is on it: open play and closures still show on a day with no bookings.
  const empty = noBookings && !slots.some((s) => s.status === 'open_play' || s.status === 'blackout')
  const windowed = !!day && !empty && !full
  const win = day ? timelineWindow(day, now) : null
  const offset = day && win ? ((Date.parse(win.start) - Date.parse(day.start)) / 3_600_000) * TIMELINE_HOUR_PX : 0
  // Scrolls the box to the window: on opening and on going back from the full day, not on every clock tick.
  const scrollToWindow = useEffectEvent(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = offset
  })
  useLayoutEffect(() => {
    if (windowed) scrollToWindow()
  }, [windowed])
  if (!day || !win) return <p className="muted">The venue is closed on this day.</p>

  const hour = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const range = (span: TimelineSpan) => <span className="tl-range">{hour(span.start)} – {hour(span.end)}</span>
  // Each booking block opens that booking on /admin/bookings (its own calendar date's list, preselected).
  const linkTo = (id: string, start: string) => bookingHref(id, start, timeZone)
  // "(next day)" goes on its own line: "12 AM (next day)" is wider than the hours column and was clipped to
  // "M (next day)" (T40.8 follow-up). The text stays "12 AM (next day)" for a screen reader.
  const hourLabel = (iso: string) => isAfterMidnight(iso, date, timeZone)
    ? <>{hour(iso)}{' '}<br />(next day)</>
    : hour(iso)
  const nowAt = nowLinePosition(now, day)
  const hours = timelineHourStarts(day)
  const showGrid = !empty || full
  // T42.3: bookings over before the window starts, which the box has scrolled past.
  const earlier = windowed
    ? bookings
      .filter((b) => bookingTimelineState(b.status) && Date.parse(b.slot_end) <= Date.parse(win.start))
      .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
      .map((b) => {
        const state = bookingTimelineState(b.status)!
        const range = hourRange(hourInZone(b.slot_start, timeZone), hourInZone(b.slot_end, timeZone))
        return `${b.court_name}, ${range} (${state === 'paid' ? 'played' : TIMELINE_STATE_LABELS[state].toLowerCase()})`
      })
    : []
  const toggle = (
    <button type="button" className="btn btn-small btn-outline" aria-expanded={full} aria-controls={showGrid ? regionId : undefined}
      onClick={() => setFull((f) => !f)}>
      {full ? 'Show around now' : 'Show full day'}
    </button>
  )

  const blocksFor = (court: Pick<Court, 'id' | 'name'>): Block[] => {
    const blocks: Block[] = []
    for (const b of bookings.filter((b) => b.court_name === court.name)) {
      // The status as stored (the dashboard passes only active bookings): a confirmed booking is paid whether or not it ended.
      const state = bookingTimelineState(b.status)
      if (!state) continue
      const extras = b.extras && b.extras.length > 0
        ? `${b.booking_group_id && b.group_lead_id === b.id ? 'For the checkout' : 'Extras'}: ${extrasSummary(b.extras)}` : null
      const span = { start: b.slot_start, end: b.slot_end }
      blocks.push({
        key: `booking:${b.id}`, state, span, link: { to: linkTo(b.id, b.slot_start), reference: b.reference_code },
        body: (
          <>
            <span className="tl-name">{b.guest_name}</span>
            <span className="tl-state">{TIMELINE_STATE_LABELS[state]}{b.source === 'walk_in' ? ' · Walk-in' : ''}</span>
            {range(span)}
            {/* T37.5: so staff can get the paddles ready; a group's extras show once, on its lead. */}
            {extras && <span className="tl-extras">{extras}</span>}
          </>
        ),
      })
    }
    // Open play sessions and closures: consecutive slots of one block merge (a blackout without a key stays per hour).
    const own = slots.filter((s) => s.court_id === court.id && (s.status === 'open_play' || s.status === 'blackout'))
      .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
    const runs: { slots: Slot[]; key: string }[] = []
    for (const s of own) {
      const key = `${s.status}:${s.block_key ?? s.open_play_session_id ?? s.slot_start}`
      const last = runs.at(-1)
      if (last && last.key === key && Date.parse(last.slots.at(-1)!.slot_end) === Date.parse(s.slot_start)) last.slots.push(s)
      else runs.push({ slots: [s], key })
    }
    for (const run of runs) {
      const first = run.slots[0]
      const span = { start: first.slot_start, end: run.slots.at(-1)!.slot_end }
      if (first.status === 'open_play') {
        const title = first.open_play_session_id ? sessionTitle?.(first.open_play_session_id) : undefined
        blocks.push({
          key: `${run.key}:${span.start}`, state: 'open_play', span,
          body: <><span className="tl-state">{TIMELINE_STATE_LABELS.open_play}</span>{title && <span className="tl-name">{title}</span>}{range(span)}</>,
        })
      } else {
        blocks.push({ key: `${run.key}:${span.start}`, state: 'closed', span, body: <><span className="tl-state">{TIMELINE_STATE_LABELS.closed}</span>{range(span)}</> })
      }
    }
    return blocks
  }

  return (
    <div className="stack">
      {noBookings && <p className="muted">No bookings today yet.{hoursLabel ? ` ${hoursLabel}` : ''}</p>}
      <div className="tl-controls">
        {windowed && nowAt !== null && (
          <button type="button" className="btn btn-small btn-outline" onClick={() => { if (scrollRef.current) scrollRef.current.scrollTop = offset }}>Jump to now</button>
        )}
        {toggle}
      </div>
      {courts.length > 1 && (
        <div className="tl-switcher" role="group" aria-label="Court">
          {courts.map((c) => (
            <button key={c.id} type="button" className="btn btn-small btn-outline" aria-pressed={c.id === selected} onClick={() => setSelected(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      {/* Focusable: on a narrow screen the timeline can scroll sideways and may hold no links (axe scrollable-region-focusable). */}
      {showGrid && (
      <div ref={scrollRef} id={regionId} className={`timeline-scroll${windowed ? ' timeline-windowed' : ''}`} tabIndex={0} role="region"
        aria-label="Courts by hour">
        <div className="timeline" style={{ ['--tl-hours' as string]: hours.length, ['--tl-courts' as string]: courts.length }}>
          <div className="tl-hours">
            <div className="tl-head" />
            <div className="tl-body">
              {hours.map((h) => (
                <span key={h} className="tl-hour" style={{ top: `${blockPosition({ start: h, end: h }, day).top}%` }}>
                  {hourLabel(h)}
                </span>
              ))}
              {/* T40.8: the closing time on the last row's bottom line (the labels above mark each row's start). */}
              <span className="tl-hour tl-hour-end" style={{ top: '100%' }}>
                {hourLabel(day.end)}
              </span>
            </div>
          </div>
          {courts.map((court) => (
            <div key={court.id} className="tl-col" role="group" aria-label={court.name} data-selected={court.id === selected ? 'true' : 'false'}>
              <div className="tl-head" aria-hidden="true">{court.name}</div>
              <div className="tl-body">
                {blocksFor(court).map((block) => {
                  const { top, height } = blockPosition(block.span, day)
                  const ended = Date.parse(block.span.end) <= now.getTime()
                  const props = {
                    'data-state': block.state, style: { top: `${top}%`, height: `${height}%` },
                    className: `tl-block tl-${block.state === 'open_play' ? 'open-play' : block.state}${ended ? ' tl-ended' : ''}`,
                  }
                  // T40.4b: the whole booking block is the link (was its reference); the reference stays for screen readers.
                  return block.link ? (
                    <Link key={block.key} {...props} to={block.link.to} title={block.link.reference}>
                      {block.body}
                      <span className="sr-only">Booking {block.link.reference}</span>
                    </Link>
                  ) : (
                    <div key={block.key} {...props}>{block.body}</div>
                  )
                })}
              </div>
            </div>
          ))}
          {nowAt !== null && (
            <div className="tl-now" role="separator" aria-label={`Now, ${clockLabel(now, timeZone)}`} style={{ ['--tl-now' as string]: nowAt / 100 }}>
              <span aria-hidden="true">{clockLabel(now, timeZone)}</span>
            </div>
          )}
        </div>
      </div>
      )}
      {earlier.length > 0 && <p className="tl-earlier muted">Earlier today: {earlier.join('; ')}</p>}
    </div>
  )
}

/** "6:20 PM" in the venue's time zone. */
function clockLabel(now: Date, timeZone: string) {
  const hours = localHoursInZone(now, timeZone)
  const h = Math.floor(hours)
  const m = Math.round((hours - h) * 60)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
