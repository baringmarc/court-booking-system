import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { DatePicker } from '../../components/DatePicker'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatMoney } from '../../lib/format'
import { errorMessage } from '../../lib/errors'
import { addDays, formatDateLabel, zonedLocalToISO } from '../../lib/time'
import { METHOD_LABELS } from '../booking/proofInput'
import { SPORT_LABELS } from '../catalog/api'
import {
  averagePerDay, barShares, changeText, formatHours, formatShare, hourBar, occupancy, periodRange, previousLabel,
  rangeDays, rangeProblem, revenueChartPoints, type DateRange, type Earnings, type HourTotals, type Period,
} from './earnings'
import { RevenueChart } from './RevenueChart'
import { bookingsCsv, downloadCsv, paymentsCsv } from './csv'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { useEarnings, useExportRows } from './hooks'
import { usePlatformFee } from '../booking/hooks'

const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom range' },
]

type Props = {
  /** The venue's operating "today" (as on the rest of the dashboard). */
  today: string
  timeZone: string
  currency: string
}

/**
 * Earnings for a period (T10.7, from get_earnings): money collected per method against the period before, booked
 * hours and occupancy per court and sport, a bar per day, and bookings still to come. Money is counted by the date it
 * came in; hours by operating day (SPEC §10).
 */
export function EarningsSection({ today, timeZone, currency }: Props) {
  const headingId = useId()
  const [period, setPeriod] = useState<Period>('today')
  const [custom, setCustom] = useState<DateRange>({ from: addDays(today, -29), to: today })
  const range = periodRange(period, today, custom)
  const problem = period === 'custom' ? rangeProblem(range) : null
  const earnings = useEarnings(range.from, range.to, !problem)
  const label = (d: string) => formatDateLabel(d, timeZone)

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
        {range.from === range.to ? label(range.from) : `${label(range.from)} – ${label(range.to)}`}
      </p>

      {problem ? (
        <p className="form-error" role="alert">{problem}</p>
      ) : earnings.isPending ? (
        <PageLoader />
      ) : earnings.isError ? (
        <ErrorMessage error={earnings.error} onRetry={() => earnings.refetch()} />
      ) : (
        <EarningsBody earnings={earnings.data} period={period} days={rangeDays(range)} currency={currency}
          timeZone={timeZone} />
      )}
      {!problem && <CsvExport range={range} timeZone={timeZone} currency={currency} />}
    </section>
  )
}

/** The bookings that owe a refund (T30.6), as Needs attention links them (T40.3). */
const REFUNDS_OWED_LINK = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', refund: 'owed' })}`

type BodyProps = { earnings: Earnings; period: Period; days: number; currency: string; timeZone: string }

function EarningsBody({ earnings, period, days, currency, timeZone }: BodyProps) {
  const { collected, previous, refundsDue, refunded, net, comingUp, split } = earnings
  const before = previousLabel(period, days)
  const money = (n: number) => formatMoney(n, currency)
  const methodShares = barShares(collected.byMethod.map((m) => m.amount))
  const chart = days > 1

  const collectedCard = (
    <section>
      <h3>Collected</h3>
      <p className="big-number">{money(collected.total)}</p>
      <p className="small muted">{changeText(collected.total, previous.total, before, money)}</p>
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
      {refundsDue.count > 0 && (
        <p className="form-warning" role="status">
          Refunds owed: {money(refundsDue.total)} ({refundsDue.count} {refundsDue.count === 1 ? 'refund' : 'refunds'}).{' '}
          <Link to={REFUNDS_OWED_LINK}>Settle them</Link>
        </p>
      )}
      <RevenueSplitList split={split} before={before} money={money} />
    </section>
  )
  const refundedCard = (
    <section>
      <h3>Refunded</h3>
      <p className="big-number">{money(refunded.total)}</p>
      <p className="small muted">{changeText(refunded.total, refunded.previous.total, before, money)}</p>
      {refunded.byMethod.length > 0 ? (
        <ul className="list" aria-label="Refunded by method">
          {refunded.byMethod.map((m) => (
            <li key={m.method} className="list-row">
              <span>{METHOD_LABELS[m.method] ?? m.method} <span className="muted small">({m.count})</span></span>
              <span>{money(m.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing refunded in this period.</p>
      )}
    </section>
  )
  const netCard = (
    <section>
      <h3>Net</h3>
      <p className="big-number">{money(net.total)}</p>
      <p className="small muted">{changeText(net.total, net.previous.total, before, money)}</p>
      <p className="small muted">Collected minus refunded.</p>
    </section>
  )
  const comingUpCard = (
    <section>
      <h3>Coming up</h3>
      <p className="big-number">{comingUp.count}</p>
      <p className="small muted">
        {comingUp.count === 1 ? 'confirmed booking' : 'confirmed bookings'} not played yet, worth {money(comingUp.value)}.
      </p>
    </section>
  )

  return (
    <>
      {chart ? (
        <div className="revenue-layout">
          <div className="revenue-main stack">
            {collectedCard}
            <DailyChart earnings={earnings} money={money} timeZone={timeZone} />
          </div>
          <div className="revenue-side">
            <section>
              <h3>Average per day</h3>
              <p className="big-number">{money(averagePerDay(collected.total, days))}</p>
              <p className="small muted">Collected over the period's {days} days.</p>
            </section>
            {refundedCard}
            {netCard}
            <section>
              <h3>Your earnings after fees</h3>
              <p className="big-number">{money(split.current.ownerEarnings)}</p>
              <p className="small muted">{changeText(split.current.ownerEarnings, split.previous.ownerEarnings, before, money)}</p>
            </section>
            {comingUpCard}
          </div>
        </div>
      ) : (
        <div className="dash-cards">
          {collectedCard}
          {refundedCard}
          {netCard}
          {comingUpCard}
        </div>
      )}
      <p className="small">{`Booked again with Same time next week: ${earnings.rebooked.count}`}</p>

      <HoursTable earnings={earnings} />
    </>
  )
}

/** T17.34: a receipt-style sum, owner_earnings = total_revenue − plotline_fees (SPEC §6). */
const SPLIT_ROWS = [
  { key: 'totalRevenue', label: 'Total revenue', sign: '', className: '' },
  { key: 'plotlineFees', label: 'Plotline fees', sign: '−', className: 'split-fees' },
  { key: 'ownerEarnings', label: 'Your earnings', sign: '=', className: 'split-total' },
] as const

/** T11.14: total revenue, Plotline's fees and the owner's earnings, each against the period before. */
function RevenueSplitList({ split, before, money }: { split: Earnings['split']; before: string; money: (n: number) => string }) {
  const fee = usePlatformFee()
  return (
    <>
      <ul className="list" aria-label="Revenue split">
        {SPLIT_ROWS.map(({ key, label, sign, className }) => (
          <li key={key} className={`list-row${className ? ` ${className}` : ''}`}>
            <span>
              {sign && <span className="split-sign" aria-hidden="true">{sign} </span>}{label}
              <span className="small muted block">{changeText(split.current[key], split.previous[key], before, money)}</span>
            </span>
            <span className="split-amount">{money(key === 'plotlineFees' && split.current[key] > 0 ? -split.current[key] : split.current[key])}</span>
          </li>
        ))}
      </ul>
      {fee.isSuccess && (
        <p className="small muted">
          Plotline fees are Plotline's booking fee: {money(fee.data)} per confirmed online booking, paid by the player on
          top of the court price. Walk-ins carry no fee.
        </p>
      )}
    </>
  )
}

/**
 * Booked hours (T11.5, the user's "split bars"): a row per court, grouped by sport, then all courts. Each row has a bar
 * of its bookable hours split into booked, open play and free, and the same numbers as text, so nothing relies on
 * the bar or its colors.
 */
function HoursTable({ earnings }: { earnings: Earnings }) {
  const titleId = useId()
  const total: HourTotals = earnings.courts.reduce(
    (t, c) => ({
      openHours: t.openHours + c.openHours, blackoutHours: t.blackoutHours + c.blackoutHours,
      soldHours: t.soldHours + c.soldHours, openPlayHours: t.openPlayHours + c.openPlayHours,
    }),
    { openHours: 0, blackoutHours: 0, soldHours: 0, openPlayHours: 0 },
  )
  if (earnings.courts.length === 0) return <p className="muted">No active courts.</p>
  const several = earnings.sports.length > 1

  return (
    <section className="hours" aria-labelledby={titleId}>
      <h3 id={titleId}>Booked hours</h3>
      <ul className="hours-legend" aria-hidden="true">
        <li><i className="key-booked" />Booked</li>
        <li><i className="key-open-play" />Open play</li>
        <li><i className="key-free" />Free</li>
      </ul>
      {earnings.sports.map((s) => {
        const label = SPORT_LABELS[s.sport] ?? s.sport
        return (
          <div key={s.sport} className="hours-group">
            <div className="hours-head">
              <h4>{label}</h4>
              {several && <span className="hours-figures">{figures(s)}</span>}
            </div>
            <ul className="booked-list" aria-label={`${label} courts`}>
              {earnings.courts.filter((c) => c.sport === s.sport).map((c) => (
                <li key={c.courtId} className="booked-row">
                  <span className="hours-name">{c.name}</span>
                  <HoursBar hours={c} />
                  <span className="hours-figures">{figures(c)}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      <p className="booked-row hours-total">
        <span className="hours-name">All courts</span>
        <HoursBar hours={total} />
        <span className="hours-figures">{figures(total)}</span>
      </p>
      <p className="muted small">
        Each bar is a court's open hours, minus closures. Occupancy is the booked share of those hours. Open play is shown apart and isn't counted as booked. Only courts open for booking now are counted.
      </p>
    </section>
  )
}

/** "52 h booked · 62% · 8 h open play". */
function figures(h: HourTotals) {
  return `${formatHours(h.soldHours)} booked · ${formatShare(occupancy(h))} · ${formatHours(h.openPlayHours)} open play`
}

function HoursBar({ hours }: { hours: HourTotals }) {
  const bar = hourBar(hours)
  const pct = (share: number) => `${Math.round(share * 1000) / 10}%`
  return (
    <span className="hours-bar" role="img"
      aria-label={bar ? `Out of ${formatHours(bar.bookable)} open` : 'No open hours'}>
      {bar && <span className="hours-booked" style={{ width: pct(bar.booked) }} />}
      {bar && <span className="hours-open-play" style={{ width: pct(bar.openPlay) }} />}
    </span>
  )
}

/**
 * T40.5: collected per day against the period before (a second get_earnings call for `earnings.previous`, the range
 * get_earnings names). While that loads, or if it fails, the chart and table show this period alone. The table in
 * the "Show as table" disclosure is the chart's text alternative.
 */
function DailyChart({ earnings, money, timeZone }: { earnings: Earnings; money: (n: number) => string; timeZone: string }) {
  const before = useEarnings(earnings.previous.from, earnings.previous.to, !!earnings.previous.from)
  const points = revenueChartPoints(earnings.daily, before.isSuccess ? before.data.daily : undefined)
  const hasPrevious = points.some((p) => p.previousCollected !== null)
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
              {points.map((p) => (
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
  const startIso = zonedLocalToISO(`${range.from}T00:00`, timeZone)
  const endIso = zonedLocalToISO(`${addDays(range.to, 1)}T00:00`, timeZone)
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
