import { useRef, useState, type KeyboardEvent } from 'react'
import { formatDateLabel } from '../../lib/time'
import { chartMax, formatHours, type ChartPoint } from './earnings'

type Props = { points: ChartPoint[]; money: (n: number) => string; timeZone: string }

/** The day's figures as one sentence: the tip's text and the day's accessible name. */
function dayText(p: ChartPoint, money: (n: number) => string, timeZone: string) {
  if (p.toCome) return `${formatDateLabel(p.date, timeZone)}: to come`
  const now = `${formatDateLabel(p.date, timeZone)}: ${money(p.collected)} collected, ${formatHours(p.soldHours)} booked`
  return p.previousDate !== null && p.previousCollected !== null
    ? `${now}; ${formatDateLabel(p.previousDate, timeZone)}: ${money(p.previousCollected)}`
    : now
}

/**
 * T40.5: collected per day as a line, with the period before dashed (hand-drawn SVG, no chart library). Each day is a
 * focusable column named with its figures, and hover or focus shows them as a tip. The "Show as table" disclosure
 * beside it is the chart's text alternative. T42.6: days after today (`toCome`) are shaded "To come" and the line
 * stops at today with a marker. T42.7 (F18): the days are one tab stop (roving tabindex); Left and Right, Home and End
 * move between them.
 */
export function RevenueChart({ points, money, timeZone }: Props) {
  const [active, setActive] = useState<number | null>(null)
  const [stop, setStop] = useState(0)
  const days = useRef<(HTMLSpanElement | null)[]>([])
  const max = chartMax(points)
  const n = points.length
  const x = (i: number) => (n > 0 ? ((i + 0.5) / n) * 100 : 50)
  const y = (v: number) => (max > 0 ? 96 - (v / max) * 92 : 96)
  // Each value stays at its own day's x; a null (past the end of the period before) is left out of the line.
  const line = (values: (number | null)[]) =>
    values.flatMap((v, i) => (v === null ? [] : [`${x(i).toFixed(2)},${y(v).toFixed(2)}`])).join(' ')
  const hasPrevious = points.some((p) => p.previousCollected !== null)
  const firstToCome = points.findIndex((p) => p.toCome)
  const lastReal = firstToCome === -1 ? n - 1 : firstToCome - 1
  const tip = active !== null && points[active] ? dayText(points[active], money, timeZone) : null
  const tipLeft = active !== null ? Math.min(85, Math.max(15, x(active))) : 50
  const tabStop = Math.min(stop, Math.max(0, n - 1))
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? Math.min(n - 1, i + 1)
      : e.key === 'ArrowLeft' ? Math.max(0, i - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? n - 1
      : null
    if (next === null) return
    e.preventDefault()
    setStop(next)
    days.current[next]?.focus()
  }

  return (
    <div className="revenue-chart" role="group" aria-label="Collected per day chart">
      {max === 0 && <p className="muted small">No payments in this period yet.</p>}
      <ul className="chart-legend" aria-hidden="true">
        <li><i className="key-current" />This period</li>
        {hasPrevious && <li><i className="key-previous" />Period before</li>}
      </ul>
      <div className="chart-plot">
        <span className="chart-scale" aria-hidden="true">{money(max)}</span>
        <svg className="chart-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <line className="chart-axis" x1="0" y1="96" x2="100" y2="96" vectorEffect="non-scaling-stroke" />
          {hasPrevious && (
            <polyline className="chart-previous" points={line(points.map((p) => p.previousCollected))} fill="none"
              vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          )}
          <polyline className="chart-current" points={line(points.map((p) => (p.toCome ? null : p.collected)))} fill="none"
            vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {active !== null && (
            <line className="chart-guide" x1={x(active)} y1="0" x2={x(active)} y2="96" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {firstToCome > 0 && (
          <div className="chart-overlay" aria-hidden="true">
            {/* A fixed-size dot placed in %, since the plot's own SVG is stretched (preserveAspectRatio="none"). */}
            <svg className="chart-marker" width="10" height="10" viewBox="0 0 10 10" focusable="false"
              style={{ left: `${x(lastReal)}%`, top: `${y(points[lastReal].collected)}%` }}>
              <circle className="chart-today-marker" cx="5" cy="5" r="4" />
            </svg>
          </div>
        )}
        {firstToCome !== -1 && (
          <div className="chart-to-come" style={{ left: `${(firstToCome / n) * 100}%` }}>
            <span className="small muted">To come</span>
          </div>
        )}
        <div className="chart-days">
          {points.map((p, i) => (
            <span key={p.date} ref={(el) => { days.current[i] = el }} className="chart-day" role="img"
              tabIndex={i === tabStop ? 0 : -1} aria-label={dayText(p, money, timeZone)} onKeyDown={(e) => onKeyDown(e, i)}
              onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive((a) => (a === i ? null : a))}
              onFocus={() => { setActive(i); setStop(i) }} onBlur={() => setActive((a) => (a === i ? null : a))} />
          ))}
        </div>
        {tip && <div className="chart-tip" role="tooltip" style={{ left: `${tipLeft}%` }}>{tip}</div>}
      </div>
      {n > 0 && (
        <p className="chart-dates small muted" aria-hidden="true">
          <span>{formatDateLabel(points[0].date, timeZone)}</span>
          {n > 1 && <span>{formatDateLabel(points[n - 1].date, timeZone)}</span>}
        </p>
      )}
    </div>
  )
}
