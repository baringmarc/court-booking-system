import { useId } from 'react'
import { DAY_SHORT, DISPLAY_DAY_ORDER, formatHour } from '../../lib/format'
import { busiestAndSlowest, formatHours, type Cell } from './earnings'

type Props = { booked: number[][]; open: boolean[][]; unsold: number }

/** "Sat 7 PM, 14 h booked". */
const cellText = (c: Cell) => `${DAY_SHORT[c.day]} ${formatHour(c.hour)}, ${formatHours(c.hours)} booked`

/**
 * T40.6: booked court-hours by day of week and hour over the period. The table is the heatmap and its own text
 * alternative: each cell's number is printed, and the shade (data-level 0–4, a share of the busiest cell) only
 * repeats it. T42.7: an empty cell prints nothing ("0 h booked" stays as hidden text). Only the hours from the first open or booked one to the last are shown.
 */
export function BookedHoursHeatmap({ booked, open, unsold }: Props) {
  const titleId = useId()
  const used = Array.from({ length: 24 }, (_, h) => h).filter((h) => DISPLAY_DAY_ORDER.some((d) => open[d]?.[h] || (booked[d]?.[h] ?? 0) > 0))
  const hours = used.length > 0 ? Array.from({ length: used.at(-1)! - used[0] + 1 }, (_, i) => used[0] + i) : []
  const max = Math.max(0, ...booked.flat())
  const level = (v: number) => (v <= 0 || max <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((v / max) * 4))))
  const { busiest, slowest } = busiestAndSlowest(booked, open)

  return (
    <section className="stack" aria-labelledby={titleId}>
      <h3 id={titleId}>Booked hours by day and time</h3>
      <div className="table-scroll heatmap-scroll" tabIndex={0} role="region" aria-label="Booked hours by day and time table">
        <table className="heatmap" aria-label="Booked hours by day and time">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Day</span></th>
              {hours.map((h) => <th key={h} scope="col">{formatHour(h)}</th>)}
            </tr>
          </thead>
          <tbody>
            {DISPLAY_DAY_ORDER.map((d) => (
              <tr key={d}>
                <th scope="row">{DAY_SHORT[d]}</th>
                {hours.map((h) => {
                  const v = booked[d]?.[h] ?? 0
                  return (
                    <td key={h} data-level={level(v)} className={open[d]?.[h] ? undefined : 'heat-closed'}>
                      {/* T42.7 (F16): an empty cell prints nothing; its accessible text still says so. */}
                      {v > 0 ? formatHours(v) : <span className="sr-only">{formatHours(0)} booked</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Empty squares had no bookings.</p>
      <ul className="heatmap-notes small">
        {busiest && <li>Busiest: {cellText(busiest)}</li>}
        {slowest && <li>Slowest open hour: {cellText(slowest)}</li>}
        <li>Unsold hours: {formatHours(unsold)}</li>
      </ul>
    </section>
  )
}
