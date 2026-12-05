import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatMoney } from '../../lib/format'
import { addDays, zonedLocalToISO } from '../../lib/time'
import type { DisplayStatus } from '../booking/status'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { formatHours, occupancy, type Earnings, type HourTotals } from './earnings'
import { bookingsPerDay, clockLabel, collectedBetween, compareValues, playedAndToCome, sameTimeWindows, stillToCollect } from './headline'
import { ChangeLine } from './ChangeLine'
import { useBookingsInRange, useEarnings, usePaymentsInRange } from './hooks'

/** What the headline numbers read of today's active bookings (the operating day's, as Today's courts shows them). */
export type HeadlineBooking = { status: DisplayStatus; slot_end: string; amount_due: number }

type Props = {
  today: string
  now: Date
  timeZone: string
  currency: string
  /** Today's active bookings; null while they load. */
  todays: HeadlineBooking[] | null
  todaysError: Error | null
  onRetry: () => void
}

/** T42.4: the earnings link opens Insights on the Today period (T42.6's `?period=`). */
const INSIGHTS_TODAY = '/admin?view=insights&period=today'

type Query<T> = { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }

/** The first of these reads that failed, with a retry for every failed one; null when none did. */
function failure(...queries: Query<unknown>[]) {
  const failed = queries.filter((q) => q.isError)
  return failed.length ? { error: failed[0].error, retry: () => failed.forEach((q) => q.refetch()) } : null
}

function sumHours(courts: Earnings['courts']): HourTotals {
  return courts.reduce(
    (t, c) => ({ openHours: t.openHours + c.openHours, blackoutHours: t.blackoutHours + c.blackoutHours, soldHours: t.soldHours + c.soldHours, openPlayHours: t.openPlayHours + c.openPlayHours }),
    { openHours: 0, blackoutHours: 0, soldHours: 0, openPlayHours: 0 },
  )
}

/**
 * T42.4: Today at a glance, one card last on Today with three figures (payments received today against yesterday by the
 * same time, bookings today, occupancy today), each with its change line and a line of detail, loading and failing on
 * its own. It replaced T40.4's four headline cards: no trend lines and no month figure (the month is in Insights).
 */
export function HeadlineNumbers({ today, now, timeZone, currency, todays, todaysError, onRetry }: Props) {
  const money = (n: number) => formatMoney(n, currency)
  // The cut moves once a minute, not with every tick of the clock.
  const cutAt = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  const windows = sameTimeWindows(today, cutAt, timeZone)
  const yesterday = addDays(today, -1)

  const payments = usePaymentsInRange(windows.yesterdayStart, windows.todayCut)
  // Only yesterday's count is read here (for the change line); today's bookings come from the schedule.
  const bookings = useBookingsInRange(zonedLocalToISO(`${yesterday}T00:00`, timeZone), zonedLocalToISO(`${addDays(today, 1)}T00:00`, timeZone))
  const earningsToday = useEarnings(today, today)
  const earningsYesterday = useEarnings(yesterday, yesterday)

  const todayLink = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', date: today })}`
  const at = clockLabel(cutAt, timeZone)
  const unpaid = todays?.filter((b) => b.status === 'pending_payment' || b.status === 'payment_submitted') ?? []

  return (
    <section className="card stack glance-card" aria-labelledby="glance-heading">
      <div className="page-head">
        <h2 id="glance-heading">Today at a glance</h2>
        <Link to={INSIGHTS_TODAY}>See earnings in Insights</Link>
      </div>
      <div className="glance-figures">
        <Figure title="Payments received today">
          {(() => {
            const failed = failure(payments)
            if (failed) return <ErrorMessage error={failed.error} onRetry={failed.retry} />
            if (!payments.data) return <PageLoader />
            const sofar = collectedBetween(payments.data, windows.todayStart, windows.todayCut)
            const before = collectedBetween(payments.data, windows.yesterdayStart, windows.yesterdayCut)
            return (
              <>
                <p className="big-number">{money(sofar)}</p>
                <ChangeLine c={compareValues(sofar, before)} format={money} against={`yesterday by ${at}`} shown="yesterday" />
                {todays && (
                  <p className="small muted">{money(stillToCollect(todays))} still to collect · {unpaid.length} {unpaid.length === 1 ? 'booking' : 'bookings'}</p>
                )}
              </>
            )
          })()}
        </Figure>

        <Figure title="Bookings today">
          {(() => {
            if (todaysError) return <ErrorMessage error={todaysError} onRetry={onRetry} />
            const failed = failure(bookings)
            if (failed) return <ErrorMessage error={failed.error} onRetry={failed.retry} />
            if (!todays || !bookings.data) return <PageLoader />
            const [before] = bookingsPerDay(bookings.data, [yesterday], timeZone)
            const { played, toCome } = playedAndToCome(todays, now)
            return (
              <>
                <p className="big-number">
                  <Link to={todayLink} aria-label={`Open bookings: ${todays.length} today`}>{todays.length}</Link>
                </p>
                <ChangeLine c={compareValues(todays.length, before)} format={String} against="yesterday" />
                <p className="small muted">{played} played · {toCome} to come</p>
              </>
            )
          })()}
        </Figure>

        <Figure title="Occupancy today">
          {(() => {
            const failed = failure(earningsToday, earningsYesterday)
            if (failed) return <ErrorMessage error={failed.error} onRetry={failed.retry} />
            if (!earningsToday.data || !earningsYesterday.data) return <PageLoader />
            const hours = sumHours(earningsToday.data.courts)
            const share = occupancy(hours)
            const before = occupancy(sumHours(earningsYesterday.data.courts))
            const points = (s: number) => Math.round(s * 100)
            return (
              <>
                <p className="big-number">{share === null ? '—' : `${points(share)}%`}</p>
                {/* Points, not a percent of a percentage (T40.8). */}
                <ChangeLine c={share === null || before === null ? compareValues(0, null) : compareValues(points(share), points(before))}
                  format={(n) => `${n} pts`} unit="amount" against="yesterday" />
                <p className="small muted">{formatHours(hours.soldHours)} of {formatHours(Math.max(0, hours.openHours - hours.blackoutHours))} court-hours booked</p>
              </>
            )
          })()}
        </Figure>
      </div>
    </section>
  )
}

function Figure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="stack glance-figure">
      <h3>{title}</h3>
      {children}
    </div>
  )
}
