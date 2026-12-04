import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DatePicker } from '../../components/DatePicker'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { Toggletip } from '../../components/Toggletip'
import { formatMoney } from '../../lib/format'
import { errorMessage } from '../../lib/errors'
import { addDays, formatDateLabel, zonedLocalToISO } from '../../lib/time'
import { METHOD_LABELS } from '../booking/proofInput'
import {
  averagePerDay, barShares, bookedHourBuckets, comparisonRange, formatHours, openHourCells, periodEnd, periodFromParam,
  periodRange, previousLabel, rangeDays, rangeProblem, rankCourts, revenueChartPoints, unsoldHours, withComparison,
  yourEarnings, type DateRange, type Earnings, type Period,
} from './earnings'
import { RevenueChart } from './RevenueChart'
import { ChangeLine } from './ChangeLine'
import { compareValues } from './headline'
import { BookedHoursHeatmap } from './BookedHoursHeatmap'
import { CourtsRanked } from './CourtsRanked'
import { bookingsCsv, downloadCsv, paymentsCsv } from './csv'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { useBookingsInRange, useEarnings, useExportRows, useSchedule } from './hooks'
import { usePlatformFee } from '../booking/hooks'

const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'custom', label: 'Custom range' },
]

type Props = {
  /** The venue's operating "today" (as on the rest of the dashboard). */
  today: string
  timeZone: string
  currency: string
}

/**
 * The chosen period (T42.6): a preset is URL state (`?period=`, none or unknown = This month), so a link or reload
 * keeps it; a custom range stays local and takes `period` out of the URL.
 */
function usePeriod(): [Period, (next: Period) => void] {
  const [params, setParams] = useSearchParams()
  const [custom, setCustom] = useState(false)
  const period: Period = custom ? 'custom' : periodFromParam(params.get('period'))
  const choose = (next: Period) => {
    const copy = new URLSearchParams(params)
    if (next === 'custom') copy.delete('period')
    else copy.set('period', next)
    setCustom(next === 'custom')
    setParams(copy)
  }
  return [period, choose]
}

/**
 * Earnings for a period (T10.7, from get_earnings): one receipt of what came in, went back out and Plotline's fees
 * took, against the same days of the period before (T42.6), with a chart per day, booked hours and occupancy per
 * court, and bookings still to come. Money is counted by the date it came in; hours by operating day (SPEC §10).
 */
export function EarningsSection({ today, timeZone, currency }: Props) {
  const headingId = useId()
  const [period, setPeriod] = usePeriod()
  const [custom, setCustom] = useState<DateRange>({ from: addDays(today, -29), to: today })
  const range = periodRange(period, today, custom)
  const problem = period === 'custom' ? rangeProblem(range) : null
  const compare = comparisonRange(period, today, custom)
  const earnings = useEarnings(range.from, range.to, !problem)
  // Read with the figures, so the fee note is ready when the receipt shows.
  const fee = usePlatformFee()
  // T42.6: get_earnings compares with the days just before; for a week, a month or last month, the same days of the
  // period before come from a second call. Until it loads (or if it fails), the figures show without a change line.
  const comparison = useEarnings(compare?.from ?? '', compare?.to ?? '', !!compare && !problem)
  const label = (d: string) => formatDateLabel(d, timeZone)
  const span = (r: DateRange) => (r.from === r.to ? label(r.from) : `${label(r.from)} – ${label(r.to)}`)
  const toDate = period === 'week' ? ', week to date' : period === 'month' ? ', month to date' : ''

  return (
    <section className="card stack" aria-labelledby={headingId}>
      <h2 id={headingId}>Earnings</h2>
      <div className="day-picker" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button key={p.value} type="button" className={`day${period === p.value ? ' on' : ''}`} aria-pressed={period === p.value}
            onClick={() => setPeriod(p.value)}>
            {p.label}
          </button>
        ))}
      </div>
      {period === 'custom' && (
        <div className="form-grid">
          <DatePicker label="From" value={custom.from} today={today} timeZone={timeZone}
            onChange={(from) => setCustom((c) => ({ ...c, from }))} />
          <DatePicker label="To" value={custom.to} today={today} timeZone={timeZone}
            onChange={(to) => setCustom((c) => ({ ...c, to }))} />
        </div>
      )}
      <p className="muted small">
        {span(range)}{toDate}{compare && ` · compared with ${span(compare)}`}
      </p>

      {problem ? (
        <p className="form-error" role="alert">{problem}</p>
      ) : earnings.isPending ? (
        <PageLoader />
      ) : earnings.isError ? (
        <ErrorMessage error={earnings.error} onRetry={() => earnings.refetch()} />
      ) : (
        <EarningsBody
          earnings={compare && comparison.isSuccess ? withComparison(earnings.data, comparison.data) : earnings.data}
          compared={!compare || comparison.isSuccess}
          previousRange={compare ?? { from: earnings.data.previous.from, to: earnings.data.previous.to }}
          axisEnd={periodEnd(period, today, custom)}
          fee={fee.isSuccess ? fee.data : null}
          period={period} range={range} currency={currency} timeZone={timeZone} />
      )}
      {!problem && <CsvExport range={range} timeZone={timeZone} currency={currency} />}
    </section>
  )
}

/** The bookings that owe a refund (T30.6), as Needs attention links them (T40.3). */
const REFUNDS_OWED_LINK = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', refund: 'owed' })}`

type BodyProps = {
  earnings: Earnings
  /** False while the comparison range loads or after it failed: no change line then. */
  compared: boolean
  /** The days the chart's dashed line shows. */
  previousRange: DateRange
  /** The last day on the chart's axis (after today for This week and This month). */
  axisEnd: string
  /** Plotline's booking fee for the fee note, null while it loads or if it failed. */
  fee: number | null
  period: Period
  range: DateRange
  currency: string
  timeZone: string
}

function EarningsBody({ earnings, compared, previousRange, axisEnd, fee, period, range, currency, timeZone }: BodyProps) {
  const days = rangeDays(range)
  const { collected, refundsDue, refunded, comingUp } = earnings
  const before = previousLabel(period, days)
  const money = (n: number) => formatMoney(n, currency)
  const methodShares = barShares(collected.byMethod.map((m) => m.amount))
  const chart = days > 1

  const refundsOwed = refundsDue.count > 0 && (
    <p className="form-warning" role="status">
      Refunds owed: {money(refundsDue.total)} ({refundsDue.count} {refundsDue.count === 1 ? 'refund' : 'refunds'}).{' '}
      <Link to={REFUNDS_OWED_LINK}>Settle them</Link>
    </p>
  )
  const receipt = (
    <section className="stack-tight">
      <Receipt earnings={earnings} fee={fee} money={money} />
      {compared && (
        <ChangeLine c={compareValues(yourEarnings(earnings.split.current, refunded.total), yourEarnings(earnings.split.previous, refunded.previous.total))}
          format={money} against={before} />
      )}
      {refundsOwed}
    </section>
  )
  const comingUpFigure = (
    <section>
      <h3>Coming up</h3>
      <p className="big-number">{comingUp.count}</p>
      <p className="small muted">
        {comingUp.count === 1 ? 'confirmed booking' : 'confirmed bookings'} not played yet, worth {money(comingUp.value)}.
      </p>
    </section>
  )
  const rebookedFigure = (
    <section className="toggletip-host">
      <div className="figure-head">
        <h3>Rebooked weekly</h3>
        <Toggletip label="About Rebooked weekly">
          Confirmed bookings in this period made from a Same time next week link, counted by play date.
        </Toggletip>
      </div>
      <p className="big-number">{earnings.rebooked.count}</p>
    </section>
  )
  // T40.9 (4A): where the money came from and what went back out, side by side on a wide screen.
  const breakdown = (
    <div className="earnings-breakdown">
      <section>
        <h3>Paid with</h3>
        {collected.byMethod.length > 0 ? (
          <ul className="list" aria-label="Collected by method">
            {collected.byMethod.map((m, i) => (
              <li key={`${m.method}:${m.paidWith ?? ''}`} className="list-row method-row">
                <span>{m.paidWith ?? METHOD_LABELS[m.method] ?? m.method} <span className="muted small">({m.count})</span></span>
                <span>{money(m.amount)}</span>
                <span className="method-bar" aria-hidden="true"><span className="bar" style={{ width: `${methodShares[i] * 100}%` }} /></span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing collected in this period.</p>
        )}
      </section>
      {refunded.byMethod.length > 0 && (
        <section>
          <h3>Refunded by method</h3>
          <ul className="list" aria-label="Refunded by method">
            {refunded.byMethod.map((m) => (
              <li key={m.method} className="list-row">
                <span>{METHOD_LABELS[m.method] ?? m.method} <span className="muted small">({m.count})</span></span>
                <span>{money(m.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )

  return (
    <>
      {chart ? (
        <div className="revenue-layout">
          <div className="revenue-main stack">
            {receipt}
            <DailyChart earnings={earnings} previousRange={previousRange} axisEnd={axisEnd} money={money} timeZone={timeZone} />
            {breakdown}
          </div>
          <div className="revenue-side">
            <section>
              <h3>Average per day</h3>
              <p className="big-number">{money(averagePerDay(collected.total, days))}</p>
              <p className="small muted">Collected over {days === rangeDays({ from: range.from, to: axisEnd }) ? `the period's ${days} days` : `the ${days} days so far`}.</p>
            </section>
            {comingUpFigure}
            {rebookedFigure}
          </div>
        </div>
      ) : (
        <>
          {receipt}
          <div className="earnings-figures">
            {comingUpFigure}
            {rebookedFigure}
          </div>
          {breakdown}
        </>
      )}

      <BookedHours earnings={earnings} range={range} chart={chart} money={money} timeZone={timeZone} />
    </>
  )
}

/**
 * T42.6 (F7): the period as one receipt, Collected − Refunded − Plotline fees = Your earnings. `split.total_revenue` is
 * the period's collected payments (migration 20261120080043), so Your earnings = owner_earnings − refunded adds up.
 */
function Receipt({ earnings, fee, money }: { earnings: Earnings; fee: number | null; money: (n: number) => string }) {
  const { collected, refunded, split } = earnings
  const negative = (n: number) => money(n > 0 ? -n : n)
  return (
    <ul className="list receipt" aria-label="Earnings receipt">
      <li className="list-row receipt-collected">
        <span>Collected</span>
        <span className="split-amount">{money(collected.total)}</span>
      </li>
      <li className="list-row split-fees">
        <span><span className="split-sign" aria-hidden="true">− </span>Refunded</span>
        <span className="split-amount">{negative(refunded.total)}</span>
      </li>
      <li className="list-row split-fees toggletip-host">
        <span>
          <span className="split-sign" aria-hidden="true">− </span>Plotline fees
          <Toggletip label="About Plotline fees">
            {fee !== null ? (
              <>Plotline fees are Plotline's booking fee: {money(fee)} per confirmed online booking, paid by the player
                on top of the court price. Walk-ins carry no fee.</>
            ) : (
              // Until the current fee loads (or if it can't), the note says what the fee is without the amount.
              <>Plotline fees are Plotline's booking fee on each confirmed online booking, which the player pays on top of
                the court price. Walk-ins carry no fee.</>
            )}
          </Toggletip>
        </span>
        <span className="split-amount">{negative(split.current.plotlineFees)}</span>
      </li>
      <li className="list-row split-total">
        <span><span className="split-sign" aria-hidden="true">= </span>Your earnings</span>
        <span className="split-amount">{money(yourEarnings(split.current, refunded.total))}</span>
      </li>
    </ul>
  )
}

/** The period's bounds as instants: venue midnight of `from` to venue midnight after `to` (as the CSV export reads). */
function rangeBounds(range: DateRange, timeZone: string) {
  return {
    startIso: zonedLocalToISO(`${range.from}T00:00`, timeZone),
    endIso: zonedLocalToISO(`${addDays(range.to, 1)}T00:00`, timeZone),
  }
}

type BookedHoursProps = { earnings: Earnings; range: DateRange; chart: boolean; money: (n: number) => string; timeZone: string }

/**
 * T40.6: booked hours by day and time (periods over one day) and courts ranked (every period), from the light read of
 * the period's bookings; the heatmap's open hours come from the weekly hours. Each loads and fails on its own.
 */
function BookedHours({ earnings, range, chart, money, timeZone }: BookedHoursProps) {
  const { startIso, endIso } = rangeBounds(range, timeZone)
  const bookings = useBookingsInRange(startIso, endIso)
  const schedule = useSchedule()
  const courtIds = earnings.courts.map((c) => c.courtId)

  const pending = (q: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }) =>
    q.isPending ? <PageLoader /> : q.isError ? <ErrorMessage error={q.error} onRetry={() => q.refetch()} /> : null

  return (
    <>
      {chart && (pending(bookings) ?? pending(schedule) ?? (bookings.data && schedule.data && (
        <BookedHoursHeatmap
          booked={bookedHourBuckets(bookings.data.filter((b) => courtIds.includes(b.court_id)), timeZone)}
          open={openHourCells(schedule.data, courtIds, range)}
          unsold={unsoldHours(earnings.courts)} />
      )))}
      {pending(bookings) ?? (bookings.data && <CourtsRanked courts={rankCourts(earnings.courts, bookings.data)} money={money} />)}
    </>
  )
}

/**
 * T40.5: collected per day against the period before (a second get_earnings call for `previousRange`: the same days
 * of the period before, T42.6, or get_earnings' own previous range). While that loads, or if it fails, the chart and table show this period alone. The table in
 * the "Show as table" disclosure is the chart's text alternative.
 */
type DailyChartProps = { earnings: Earnings; previousRange: DateRange; axisEnd: string; money: (n: number) => string; timeZone: string }

function DailyChart({ earnings, previousRange, axisEnd, money, timeZone }: DailyChartProps) {
  // The comparison range's query is shared with EarningsSection's (the same key), so this is not a second request.
  const before = useEarnings(previousRange.from, previousRange.to, !!previousRange.from)
  const points = revenueChartPoints(earnings.daily, before.isSuccess ? before.data.daily : undefined, axisEnd)
  const days = points.filter((p) => !p.toCome)
  const hasPrevious = days.some((p) => p.previousCollected !== null)
  return (
    <section className="stack">
      <h3>Collected per day</h3>
      <RevenueChart points={points} money={money} timeZone={timeZone} />
      <details className="chart-table">
        <summary>Show as table</summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Collected per day table">
          <table className="data-table" aria-label="Collected per day">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Collected</th>
                {hasPrevious && <th scope="col">Previous period</th>}
                <th scope="col">Booked hours</th>
              </tr>
            </thead>
            <tbody>
              {days.map((p) => (
                <tr key={p.date}>
                  <td>{formatDateLabel(p.date, timeZone)}</td>
                  <td>{money(p.collected)}</td>
                  {hasPrevious && <td>{p.previousCollected === null ? '—' : money(p.previousCollected)}</td>}
                  <td>{formatHours(p.soldHours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

/**
 * CSV files for the selected range (T10.8): bookings by play date and payments by the date the money came in. Phone
 * and email are left out unless asked for (Data Privacy Act proportionality, SPEC §10).
 */
function CsvExport({ range, timeZone, currency }: { range: DateRange; timeZone: string; currency: string }) {
  const [includeContact, setIncludeContact] = useState(false)
  const exportRows = useExportRows()
  const { startIso, endIso } = rangeBounds(range, timeZone)
  const busy = exportRows.isPending ? exportRows.variables?.kind : null

  function run(kind: 'bookings' | 'payments') {
    exportRows.mutate({ kind, startIso, endIso }, {
      onSuccess: (result) => {
        const name = `${result.kind}_${range.from}_to_${range.to}.csv`
        downloadCsv(name, result.kind === 'bookings'
          ? bookingsCsv(result.bookings, { timeZone, currency, includeContact })
          : paymentsCsv(result.payments, { timeZone, currency }))
      },
    })
  }

  return (
    <section className="stack">
      <h3>Export</h3>
      <label className="check">
        <input type="checkbox" checked={includeContact} onChange={(e) => setIncludeContact(e.target.checked)} />
        <span>Include contact details (phone, email) in the bookings file</span>
      </label>
      <div className="form-actions">
        <button type="button" className="btn btn-small btn-outline" disabled={!!busy} onClick={() => run('bookings')}>
          {busy === 'bookings' ? 'Preparing…' : 'Export bookings (CSV)'}
        </button>
        <button type="button" className="btn btn-small btn-outline" disabled={!!busy} onClick={() => run('payments')}>
          {busy === 'payments' ? 'Preparing…' : 'Export payments (CSV)'}
        </button>
      </div>
      {exportRows.isError && <p className="form-error" role="alert">{errorMessage(exportRows.error)}</p>}
      <p className="muted small">
        Bookings by play date, payments by the date the money came in, times in {timeZone}. The files contain personal
        data: store them securely and delete them when you no longer need them.
      </p>
    </section>
  )
}
