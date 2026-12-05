import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatHour } from '../../lib/format'
import { hourInZone } from '../../lib/time'
import type { Slot } from '../booking/selection'
import type { Court } from '../catalog/api'
import type { AdminBooking } from './api'
import { bookingHref, bookingTimelineState, TIMELINE_STATE_LABELS } from './dashboard'

type NowBooking = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'source'
  | 'extras' | 'booking_group_id' | 'group_lead_id'>

type Props = {
  courts: Pick<Court, 'id' | 'name'>[]
  /** The day's slots from get_availability: open play sessions and closures become rows. */
  slots: Slot[]
  /** The day's active bookings. */
  bookings: NowBooking[]
  now: Date
  timeZone: string
  sessionTitle?: (id: string) => string | undefined
}

type Row = { key: string; start: number; end: number; body: ReactNode; link?: { to: string; reference: string } }

/**
 * T42.5: the phone's Today list across all courts. Playing now (what covers now, by end) and Later today (what is still
 * to come, by start); bookings, open play and closures are rows, and each booking row links to its booking. Bookings
 * already over fold into one "Earlier today" line.
 */
export function NowAndNext({ courts, slots, bookings, now, timeZone, sessionTitle }: Props) {
  const t = now.getTime()
  const hour = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const range = (start: string, end: string) => <span className="nn-range">{hour(start)} – {hour(end)}</span>
  const rows: Row[] = []
  let earlier = 0

  for (const b of bookings) {
    const state = bookingTimelineState(b.status)
    if (!state) continue
    const start = Date.parse(b.slot_start)
    const end = Date.parse(b.slot_end)
    if (end <= t) { earlier++; continue }
    rows.push({
      key: `booking:${b.id}`, start, end, link: { to: bookingHref(b.id, b.slot_start, timeZone), reference: b.reference_code },
      body: (
        <>
          <span className="nn-court">{b.court_name}</span>
          <span className="nn-name">{b.guest_name}</span>
          {range(b.slot_start, b.slot_end)}
          <span className="nn-state">{TIMELINE_STATE_LABELS[state]}{b.source === 'walk_in' ? ' · Walk-in' : ''}</span>
          {start <= t && <span className="nn-left">{Math.ceil((end - t) / 60_000)} min left</span>}
        </>
      ),
    })
  }

  // Open play sessions and closures: consecutive slots of one block on a court merge into one row (as on the timeline).
  for (const court of courts) {
    const own = slots.filter((s) => s.court_id === court.id && (s.status === 'open_play' || s.status === 'blackout'))
      .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
    const runs: { key: string; slots: Slot[] }[] = []
    for (const s of own) {
      const key = `${s.status}:${s.block_key ?? s.open_play_session_id ?? s.slot_start}`
      const last = runs.at(-1)
      if (last && last.key === key && Date.parse(last.slots.at(-1)!.slot_end) === Date.parse(s.slot_start)) last.slots.push(s)
      else runs.push({ key, slots: [s] })
    }
    for (const run of runs) {
      const first = run.slots[0]
      const startIso = first.slot_start
      const endIso = run.slots.at(-1)!.slot_end
      const end = Date.parse(endIso)
      if (end <= t) continue
      const title = first.status === 'open_play' && first.open_play_session_id ? sessionTitle?.(first.open_play_session_id) : undefined
      rows.push({
        key: `${court.id}:${run.key}:${startIso}`, start: Date.parse(startIso), end,
        body: (
          <>
            <span className="nn-court">{court.name}</span>
            {title && <span className="nn-name">{title}</span>}
            {range(startIso, endIso)}
            <span className="nn-state">{TIMELINE_STATE_LABELS[first.status === 'open_play' ? 'open_play' : 'closed']}</span>
          </>
        ),
      })
    }
  }

  const playing = rows.filter((r) => r.start <= t).sort((a, b) => a.end - b.end)
  const later = rows.filter((r) => r.start > t).sort((a, b) => a.start - b.start)
  const list = (items: Row[]) => (
    <ul className="now-next-list">
      {items.map((r) => (
        <li key={r.key}>
          {r.link ? (
            <Link className="now-next-row" to={r.link.to}>
              {r.body}
              <span className="sr-only">Booking {r.link.reference}</span>
            </Link>
          ) : (
            <div className="now-next-row">{r.body}</div>
          )}
        </li>
      ))}
    </ul>
  )

  return (
    <div className="stack now-next">
      {playing.length === 0 && later.length === 0 && <p className="muted">Nothing playing now or later today.</p>}
      {playing.length > 0 && <><h3>Playing now</h3>{list(playing)}</>}
      {later.length > 0 && <><h3>Later today</h3>{list(later)}</>}
      {earlier > 0 && <p className="muted">Earlier today: {earlier} {earlier === 1 ? 'booking' : 'bookings'}</p>}
    </div>
  )
}
