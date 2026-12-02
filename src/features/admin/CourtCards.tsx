import { formatHour } from '../../lib/format'
import { hourInZone } from '../../lib/time'
import type { Slot } from '../booking/selection'
import type { Court } from '../catalog/api'
import { courtStatusAt, liveSummary, nextCourtBooking, type CourtNow, type LiveBooking } from './dashboard'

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
}

const BADGES: Record<CourtNow['kind'], string> = { in_use: 'In use', open_play: 'Open play', closed: 'Closed', free: 'Free now' }

/**
 * T40.3: a live card per court above the timeline (in use, open play, closed or free now, then the court's next
 * booking), with a summary line. On a phone the cards scroll sideways inside their own region.
 */
export function CourtCards({ courts, slots, bookings, now, timeZone, sessionTitle }: Props) {
  const time = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const rows = courts.map((court) => ({ court, status: courtStatusAt(court, slots, bookings, now) }))
  const summary = liveSummary(rows.map((r) => ({ courtName: r.court.name, status: r.status })))

  return (
    <div className="stack">
      <p className="court-cards-summary">
        {summary.inUse} in use · {summary.free} free{summary.nextFree && ` · next free: ${summary.nextFree.courtName} at ${time(summary.nextFree.at)}`}
      </p>
      {/* Focusable: on a phone it scrolls sideways (axe scrollable-region-focusable). */}
      <div className="court-cards" role="region" aria-label="Court status" tabIndex={0}>
        {rows.map(({ court, status }) => {
          const next = nextCourtBooking(court.name, bookings, now)
          return (
            <article key={court.id} className="court-card" data-state={status.kind}>
              <div className="court-card-head">
                <h3>{court.name}</h3>
                <span className={`badge court-badge court-badge-${status.kind}`}>{BADGES[status.kind]}</span>
              </div>
              <CardBody status={status} time={time} sessionTitle={sessionTitle} />
              <p className="court-card-next muted small">{next ? `Next: ${next.guest_name}, ${time(next.slot_start)}` : 'Nothing else today'}</p>
            </article>
          )
        })}
      </div>
    </div>
  )
}

function CardBody({ status, time, sessionTitle }: { status: CourtNow; time: (iso: string) => string; sessionTitle?: (id: string) => string | undefined }) {
  switch (status.kind) {
    case 'in_use': {
      const percent = Math.round(status.progress * 100)
      return (
        <div className="court-card-body">
          <p className="court-card-name">
            <span>{status.booking.guest_name}</span>
            <span className={`badge ${status.paid ? 'badge-paid' : 'badge-unpaid'}`}>{status.paid ? 'Paid' : 'Unpaid'}</span>
          </p>
          <p className="small">{`Free at ${time(status.freeAt)}`}</p>
          <div className="court-card-progress" role="progressbar" aria-label={`${status.booking.guest_name}'s booking`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <p className="muted small">{`${status.minutesLeft} min left`}</p>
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
      return <div className="court-card-body"><p className="small">{status.until ? `Free until ${time(status.until)}` : 'Free for the rest of the day'}</p></div>
  }
}
