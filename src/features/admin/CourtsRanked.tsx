import { useId } from 'react'
import { Toggletip } from '../../components/Toggletip'
import { formatHours, formatShare, occupancy, type HourTotals, type RankedCourt } from './earnings'

type Props = { courts: RankedCourt[]; money: (n: number) => string }

function OccupancyCell({ share }: { share: number | null }) {
  return (
    <td data-label="Occupancy">
      <span className="rank-occupancy">
        <span className="rank-bar" aria-hidden="true"><span className="bar" style={{ width: `${Math.round((share ?? 0) * 100)}%` }} /></span>
        {formatShare(share)}
      </span>
    </td>
  )
}

/**
 * T40.6 (replaces T11.5's split bars): every active court ranked by occupancy, with its booked and open play hours
 * and court revenue, then All courts. The order comes from `rankCourts`. T42.7: no Sport column, the two notes are
 * toggletips on their headers, and each cell's `data-label` lets a phone stack a court as one row (F22).
 */
export function CourtsRanked({ courts, money }: Props) {
  const titleId = useId()
  const total: HourTotals = courts.reduce(
    (t, c) => ({
      openHours: t.openHours + c.openHours, blackoutHours: t.blackoutHours + c.blackoutHours,
      soldHours: t.soldHours + c.soldHours, openPlayHours: t.openPlayHours + c.openPlayHours,
    }),
    { openHours: 0, blackoutHours: 0, soldHours: 0, openPlayHours: 0 },
  )
  const revenue = Math.round(courts.reduce((sum, c) => sum + c.revenue, 0) * 100) / 100

  return (
    <section className="stack" aria-labelledby={titleId}>
      <h3 id={titleId}>Courts ranked</h3>
      {courts.length === 0 ? (
        <p className="muted">No active courts.</p>
      ) : (
        <>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Courts ranked table">
            <table className="data-table rank-table" aria-label="Courts ranked by occupancy">
              <thead>
                <tr>
                  <th scope="col">Court</th>
                  <th scope="col" className="toggletip-host">
                    Occupancy
                    <Toggletip label="About occupancy">
                      Occupancy is the booked share of each court's open hours, minus closures, capped at 100%. Open play is shown apart and isn't counted as booked. Only courts open for booking now are counted.
                    </Toggletip>
                  </th>
                  <th scope="col">Booked</th>
                  <th scope="col">Open play</th>
                  <th scope="col" className="toggletip-host">
                    Court revenue
                    <Toggletip label="About court revenue">
                      Court revenue is the court price of the period's confirmed bookings by play date, not money collected.
                    </Toggletip>
                  </th>
                </tr>
              </thead>
              <tbody>
                {courts.map((c) => (
                  <tr key={c.courtId}>
                    <th scope="row" data-label="Court">{c.name}</th>
                    <OccupancyCell share={c.occupancy} />
                    <td data-label="Booked">{formatHours(c.soldHours)}</td>
                    <td data-label="Open play">{formatHours(c.openPlayHours)}</td>
                    <td data-label="Court revenue">{money(c.revenue)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" data-label="Court">All courts</th>
                  <OccupancyCell share={occupancy(total)} />
                  <td data-label="Booked">{formatHours(total.soldHours)}</td>
                  <td data-label="Open play">{formatHours(total.openPlayHours)}</td>
                  <td data-label="Court revenue">{money(revenue)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="muted small">Sorted by occupancy, then court revenue</p>
        </>
      )}
    </section>
  )
}
