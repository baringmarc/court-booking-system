import { formatHour } from '../../lib/format'
import { hourInZone } from '../../lib/time'
import type { Slot } from '../booking/selection'
import type { Court } from '../catalog/api'
import {
  bookingTimelineState, courtStatusAt, liveSummary, nextCourtBooking, TIMELINE_STATE_LABELS, type CourtNow, type LiveBooking,
} from './dashboard'

type Props = {
  courts: Pick<Court, 'id' | 'name'>[]
  /** The day's slots from get_availability: open play sessions and closures. */
  slots: Slot[]
  /** The day's active bookings, with full names. */
  bookings: LiveBooking[]
  /** The dashboard's useNow, so the cards follow the clock. */
  now: Date
  timeZone: string
  /** Open play session titles by id (T9.11d). */
  sessionTitle?: (id: string) => string | undefined
  /** T42.2: Post open slots sits in the Courts now heading, once the grid it mirrors has loaded. */
  onPostOpenSlots?: () => void
}

const BADGES: Record<CourtNow['kind'], string> = { in_use: 'In use', open_play: 'Open play', closed: 'Closed', free: 'Free now' }

/** "10–11 AM", or "11 AM–1 PM" across noon or midnight. */
function hourRange(fromHour: number, toHour: number) {
  const from = formatHour(fromHour)
  const to = formatHour(toHour)
  const [fromNumber, fromSuffix] = from.split(' ')
  return fromSuffix === to.split(' ')[1] ? `${fromNumber}–${to}` : `${from}–${to}`
}

/**
 * T40.3, T42.2: Courts now. A full card only for a court where something is happening (in use, open play, closed, or
 * free now with a booking still to come); courts free for the rest of the day collapse into one line of chips.
 */
export function CourtCards({ courts, slots, bookings, now, timeZone, sessionTitle, onPostOpenSlots }: Props) {
  const time = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const range = (from: string, to: string) => hourRange(hourInZone(from, timeZone), hourInZone(to, timeZone))
  const rows = courts.map((court) => ({ court, status: courtStatusAt(court, slots, bookings, now) }))
  const summary = liveSummary(rows.map((r) => ({ courtName: r.court.name, status: r.status })))
  const carded = rows.filter((r) => r.status.kind !== 'free' || r.status.until !== null)
  const freeAllDay = rows.filter((r) => r.status.kind === 'free' && r.status.until === null)

  return (
    <section className="card stack courts-now" aria-labelledby="courts-now-heading">
      <div className="page-head">
        <div className="courts-now-title">
          <h2 id="courts-now-heading">Courts now</h2>
          <p className="court-cards-summary">
            {summary.inUse} in use · {summary.free} free{summary.nextFree && ` · next free: ${summary.nextFree.courtName} at ${time(summary.nextFree.at)}`}
          </p>
        </div>
        {onPostOpenSlots && <button type="button" className="btn btn-small" onClick={onPostOpenSlots}>Post open slots</button>}
      </div>
      {carded.length > 0 && (
        // Focusable: a region whose content may overflow (axe scrollable-region-focusable).
        <div className="court-cards" role="region" aria-label="Court status" tabIndex={0}>
          {carded.map(({ court, status }) => {
            const next = nextCourtBooking(court.name, bookings, now)
            return (
              <article key={court.id} className="court-card" data-state={status.kind}>
                <div className="court-card-head">
                  <h3>{court.name}</h3>
                  <span className={`badge court-badge court-badge-${status.kind}`}>{BADGES[status.kind]}</span>
                </div>
                <CardBody status={status} time={time} range={range} sessionTitle={sessionTitle} />
                {next && <p className="court-card-next muted small">{`Next: ${next.guest_name}, ${time(next.slot_start)}`}</p>}
              </article>
            )
          })}
        </div>
      )}
      {freeAllDay.length > 0 && (
        carded.length === 0 ? (
          <p className="courts-free-line">{`All ${courts.length} courts free all day`}</p>
        ) : (
          <div className="courts-free-line">
            <span className="muted small">Free for the rest of the day</span>
            <ul className="court-chips">
              {freeAllDay.map(({ court }) => (
                <li key={court.id} className="court-chip" aria-label={`${court.name}, free for the rest of the day`}>{court.name}</li>
              ))}
            </ul>
          </div>
        )
      )}
    </section>
  )
}

type BodyProps = {
  status: CourtNow
  time: (iso: string) => string
  range: (from: string, to: string) => string
  sessionTitle?: (id: string) => string | undefined
}

function CardBody({ status, time, range, sessionTitle }: BodyProps) {
  switch (status.kind) {
    case 'in_use': {
      const percent = Math.round(status.progress * 100)
      const state = bookingTimelineState(status.booking.status) ?? 'waiting'
      return (
        <div className="court-card-body">
          <p className="court-card-name">
            <span>{status.booking.guest_name}</span>
            <span className={`badge court-pay-${state} ${state === 'paid' ? 'badge-paid' : 'badge-unpaid'}`}>{TIMELINE_STATE_LABELS[state]}</span>
          </p>
          <p className="small">
            {`${range(status.booking.slot_start, status.booking.slot_end)} · ${status.minutesLeft} min left · free at ${time(status.freeAt)}`}
          </p>
          <div className="court-card-progress" role="progressbar" aria-label={`${status.booking.guest_name}'s booking`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
      )
    }
    case 'open_play': {
      const title = (status.sessionId && sessionTitle?.(status.sessionId)) || 'Open play'
      return (
        <div className="court-card-body">
          <p className="court-card-name"><span>{title}</span></p>
          <p className="small">{`Until ${time(status.until)}`}</p>
        </div>
      )
    }
    case 'closed':
      return <div className="court-card-body"><p className="small">{`Until ${time(status.until)}`}</p></div>
    case 'free':
      // Only courts with a booking still to come get a card (T42.2), so `until` is set here.
      return <div className="court-card-body"><p className="small">{status.until && `Free until ${time(status.until)}`}</p></div>
  }
}
