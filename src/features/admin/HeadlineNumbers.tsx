import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatMoney } from '../../lib/format'
import { addDays, zonedLocalToISO } from '../../lib/time'
import type { DisplayStatus } from '../booking/status'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { formatHours, occupancy, rangeDays, type Earnings, type HourTotals } from './earnings'
import {
  bookingsPerDay, clockLabel, collectedBetween, compareValues, comparisonText, dailyTrend, lastDays, monthToDate,
  playedAndToCome, sameTimeWindows, stillToCollect, type Comparison,
} from './headline'
import { useBookingsInRange, useEarnings, usePaymentsInRange } from './hooks'
import { TrendLine } from './TrendLine'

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

const INSIGHTS = '/admin?view=insights'
const TREND_DAYS = 14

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
 * T40.4: four headline numbers for today, each with its change, a line of detail, a 14-day trend and a link:
 * collected so far today (against yesterday by the same time), bookings today, occupancy today and collected this month.
 */
export function HeadlineNumbers({ today, now, timeZone, currency, todays, todaysError, onRetry }: Props) {
  const money = (n: number) => formatMoney(n, currency)
  // The cut moves once a minute, not with every tick of the clock.
  const cutAt = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  const windows = sameTimeWindows(today, cutAt, timeZone)
  const yesterday = addDays(today, -1)
  const dates = lastDays(today, TREND_DAYS)
  const month = monthToDate(today)

  const payments = usePaymentsInRange(windows.yesterdayStart, windows.todayCut)
  const bookings = useBookingsInRange(zonedLocalToISO(`${dates[0]}T00:00`, timeZone), zonedLocalToISO(`${addDays(today, 1)}T00:00`, timeZone))
  const earningsToday = useEarnings(today, today)
  const earningsYesterday = useEarnings(yesterday, yesterday)
  const trend = useEarnings(dates[0], today)
  const thisMonth = useEarnings(month.current.from, month.current.to)
  const lastMonth = useEarnings(month.previous.from, month.previous.to)

  const trendFailed = failure(trend)
  const trendLine = (label: string, key: 'collected' | 'soldHours', format: (n: number) => string) =>
    trendFailed ? <ErrorMessage error={trendFailed.error} onRetry={trendFailed.retry} />
      : trend.data ? <TrendLine label={label} values={dailyTrend(trend.data.daily, dates, key)} format={format} /> : null
  const collectedTrend = trendLine('Collected per day, last 14 days', 'collected', money)

  const todayLink = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', date: today })}`
  const at = clockLabel(cutAt, timeZone)
  const unpaid = todays?.filter((b) => b.status === 'pending_payment' || b.status === 'payment_submitted') ?? []

  return (
    <div className="dash-cards headline-cards">
      <Card title="Collected so far today">
        {(() => {
          const failed = failure(payments)
          if (failed) return <ErrorMessage error={failed.error} onRetry={failed.retry} />
          if (!payments.data) return <PageLoader />
          const sofar = collectedBetween(payments.data, windows.todayStart, windows.todayCut)
          const before = collectedBetween(payments.data, windows.yesterdayStart, windows.yesterdayCut)
          return (
            <>
              <p className="big-number">{money(sofar)}</p>
              <Change c={compareValues(sofar, before)} format={money} against={`yesterday by ${at}`} />
              {todays && (
                <p className="small muted">{money(stillToCollect(todays))} still to collect · {unpaid.length} {unpaid.length === 1 ? 'booking' : 'bookings'}</p>
              )}
              {collectedTrend}
              <Link to={INSIGHTS}>See earnings</Link>
            </>
          )
        })()}
      </Card>

      <Card title="Bookings today">
        {(() => {
          if (todaysError) return <ErrorMessage error={todaysError} onRetry={onRetry} />
          const failed = failure(bookings)
          if (failed) return <ErrorMessage error={failed.error} onRetry={failed.retry} />
          if (!todays || !bookings.data) return <PageLoader />
          const perDay = bookingsPerDay(bookings.data, dates, timeZone)
          const { played, toCome } = playedAndToCome(todays, now)
          return (
            <>
              <p className="big-number">{todays.length}</p>
              <Change c={compareValues(todays.length, perDay[dates.indexOf(yesterday)])} format={String} against="yesterday" />
              <p className="small muted">{played} played · {toCome} to come</p>
              <TrendLine label="Bookings per day, last 14 days" values={perDay} format={String} />
              <Link to={todayLink}>Open bookings</Link>
            </>
          )
        })()}
      </Card>

      <Card title="Occupancy today">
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
              <Change c={share === null || before === null ? compareValues(0, null) : compareValues(points(share), points(before))}
                format={(n) => `${n} ${n === 1 ? 'point' : 'points'}`} against="yesterday" />
              <p className="small muted">{formatHours(hours.soldHours)} of {formatHours(Math.max(0, hours.openHours - hours.blackoutHours))} booked</p>
              {trendLine('Booked hours per day, last 14 days', 'soldHours', formatHours)}
              <Link to={INSIGHTS}>See booked hours</Link>
            </>
          )
        })()}
      </Card>

      <Card title="Collected this month">
        {(() => {
          const failed = failure(thisMonth, lastMonth)
          if (failed) return <ErrorMessage error={failed.error} onRetry={failed.retry} />
          if (!thisMonth.data || !lastMonth.data) return <PageLoader />
          const total = thisMonth.data.collected.total
          return (
            <>
              <p className="big-number">{money(total)}</p>
              <Change c={compareValues(total, lastMonth.data.collected.total)} format={money} against="the same days last month" />
              <p className="small muted">{money(Math.round((total / rangeDays(month.current)) * 100) / 100)} a day on average</p>
              {collectedTrend}
              <Link to={INSIGHTS}>See earnings</Link>
            </>
          )
        })()}
      </Card>
    </div>
  )
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card stack headline-card">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** The change as shown (arrow and amount) and in words for a screen reader. */
function Change({ c, format, against }: { c: Comparison; format: (n: number) => string; against: string }) {
  const { visual, text } = comparisonText(c, format, against)
  return (
    <p className="small headline-change" data-direction={c.direction}>
      <span aria-hidden="true">{visual}</span>
      <span className="sr-only">{text}</span>
    </p>
  )
}

