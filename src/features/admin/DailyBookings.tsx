import { Link, useSearchParams } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { Toggletip } from '../../components/Toggletip'
import { formatMoneyExact } from '../../lib/format'
import { addDays, formatDateLabel, todayInZone, zonedLocalToISO } from '../../lib/time'
import { buildDailyBookings, summaryLine, type DailyBookingsResult, type DailyRow } from './dailyBookingRows'
import { useDailyBookings } from './hooks'

/** The `date` param as a real calendar date no later than today; anything else (blank, invalid, future) is today. */
function dayFrom(value: string | null, today: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || addDays(value, 0) !== value || value > today) return today
  return value
}

/**
 * Reports > Daily bookings (T48.1): the confirmed bookings played on one venue day (the day their slot starts on, never
 * when they were booked or paid), with that day's receipt. The day is URL state, `date` (blank = today).
 */
export function DailyBookings({ currency, timeZone }: { currency: string; timeZone: string }) {
  const [params, setParams] = useSearchParams()
  const today = todayInZone(timeZone)
  const date = dayFrom(params.get('date'), today)
  const label = formatDateLabel(date, timeZone)
  const startIso = zonedLocalToISO(`${date}T00:00`, timeZone)
  const endIso = zonedLocalToISO(`${addDays(date, 1)}T00:00`, timeZone)
  const day = useDailyBookings(startIso, endIso)
  const result = day.data ? buildDailyBookings(day.data, timeZone) : null

  /** Today stays out of the URL, so a saved link to the tab always opens on the current day. */
  function go(next: string) {
    setParams((prev) => {
      const copy = new URLSearchParams(prev)
      if (next === today) copy.delete('date')
      else copy.set('date', next)
      return copy
    })
  }

  return (
    <div className="daily-bookings">
      <div className="daily-picker">
        <button type="button" className="btn btn-outline daily-step" onClick={() => go(addDays(date, -1))}>
          <span aria-hidden="true">‹</span><span className="daily-step-word"> Previous day</span>
        </button>
        <div className="field daily-day">
          {/* Named for assistive tech only: the picker reads as one row without a visible label (the user's call). */}
          <label htmlFor="daily-day" className="sr-only">Day</label>
          <input id="daily-day" type="date" value={date} max={today}
            onChange={(e) => go(dayFrom(e.target.value, today))} />
        </div>
        <button type="button" className="btn btn-outline daily-step" disabled={date >= today}
          onClick={() => go(addDays(date, 1))}>
          <span className="daily-step-word">Next day </span><span aria-hidden="true">›</span>
        </button>
        {date < today && <button type="button" className="daily-today" onClick={() => go(today)}>Today</button>}
      </div>

      <div className="daily-head">
        <h2>{label}</h2>
        {result && result.bookingCount > 0 && <span className="muted">{summaryLine(result.bookingCount, result.courtHours)}</span>}
      </div>

      {day.isPending ? (
        <PageLoader />
      ) : day.isError ? (
        <ErrorMessage error={day.error} onRetry={() => day.refetch()} />
      ) : !result || result.rows.length === 0 ? (
        <p className="muted">No bookings played on {label}.</p>
      ) : (
        <>
          <ul className="list card flush" aria-label="Daily bookings">
            {result.rows.map((r) => <DailyBookingItem key={r.key} row={r} currency={currency} />)}
          </ul>
          <DailyReceipt result={result} currency={currency} />
          <p className="muted small">
            Counted by play date, so these can differ from Insights, which counts payments by the day they were made.
          </p>
        </>
      )}
    </div>
  )
}

/** A booking or group checkout: reference (linking to it, like a Charges row), player, each court and slot, and the payment. */
function DailyBookingItem({ row, currency }: { row: DailyRow; currency: string }) {
  const to = `/admin/bookings?${new URLSearchParams({ q: row.reference_code, booking: row.booking_id })}`
  return (
    <li className="list-row daily-row">
      <span className="daily-row-main">
        <span>
          <Link to={to}>{row.reference_code}</Link> · <span>{row.guest_name ?? 'No name'}</span>
          {row.isGroup && <> <span className="badge badge-group">Group</span></>}
          {row.isWalkIn && <> <span className="badge badge-walk-in">Walk-in</span></>}
        </span>
        {row.slotLines.map((line, i) => <span key={i} className="muted small block">{line}</span>)}
      </span>
      <span className="list-row-end daily-row-end">
        <span className="split-amount">{formatMoneyExact(row.amount, currency)}</span>
        <span className="muted small">{row.paidWith}</span>
      </span>
    </li>
  )
}

/** The day's receipt, as Insights' (T42.6): Collected − Refunded − Plotline fees = Your earnings. */
function DailyReceipt({ result, currency }: { result: DailyBookingsResult; currency: string }) {
  const money = (n: number) => formatMoneyExact(n, currency)
  const negative = (n: number) => money(n > 0 ? -n : n)
  return (
    <ul className="list receipt daily-receipt" aria-label="Daily bookings receipt">
      <li className="list-row receipt-collected">
        <span>Collected</span>
        <span className="split-amount">{money(result.collected)}</span>
      </li>
      <li className="list-row split-fees">
        <span><span className="split-sign" aria-hidden="true">− </span>Refunded</span>
        <span className="split-amount">{negative(result.refunded)}</span>
      </li>
      <li className="list-row split-fees toggletip-host">
        <span>
          <span className="split-sign" aria-hidden="true">− </span>Plotline fees
          {/* Insights' wording without the amount: a past day's bookings may have carried an earlier fee. */}
          <Toggletip label="About Plotline fees">
            Plotline fees are Plotline's booking fee on each confirmed online booking, which the player pays on top of the
            court price. Walk-ins carry no fee.
          </Toggletip>
        </span>
        <span className="split-amount">{negative(result.fees)}</span>
      </li>
      <li className="list-row split-total">
        <span><span className="split-sign" aria-hidden="true">= </span>Your earnings</span>
        <span className="split-amount">{money(result.earnings)}</span>
      </li>
    </ul>
  )
}
