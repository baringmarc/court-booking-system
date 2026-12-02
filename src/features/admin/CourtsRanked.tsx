import { useId } from 'react'
import { SPORT_LABELS } from '../catalog/api'
import { formatHours, formatShare, occupancy, type HourTotals, type RankedCourt } from './earnings'

type Props = { courts: RankedCourt[]; money: (n: number) => string }

function OccupancyCell({ share }: { share: number | null }) {
  return (
    <td>
      <span className="rank-occupancy">
        <span className="rank-bar" aria-hidden="true"><span className="bar" style={{ width: `${Math.round((share ?? 0) * 100)}%` }} /></span>
        {formatShare(share)}
      </span>
    </td>
  )
}

/**
 * T40.6 (replaces T11.5's split bars): every active court ranked by occupancy, with its sport, booked and open play
 * hours and court revenue, then All courts. The order comes from `rankCourts`.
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
                  <th scope="col">Sport</th>
                  <th scope="col">Occupancy</th>
                  <th scope="col">Booked</th>
                  <th scope="col">Open play</th>
                  <th scope="col">Court revenue</th>
                </tr>
              </thead>
              <tbody>
                {courts.map((c) => (
                  <tr key={c.courtId}>
                    <th scope="row">{c.name}</th>
                    <td>{SPORT_LABELS[c.sport] ?? c.sport}</td>
                    <OccupancyCell share={c.occupancy} />
                    <td>{formatHours(c.soldHours)}</td>
                    <td>{formatHours(c.openPlayHours)}</td>
                    <td>{money(c.revenue)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">All courts</th>
                  <td />
                  <OccupancyCell share={occupancy(total)} />
                  <td>{formatHours(total.soldHours)}</td>
                  <td>{formatHours(total.openPlayHours)}</td>
                  <td>{money(revenue)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="muted small">Court revenue is the court price of the period's confirmed bookings by play date, not money collected.</p>
          <p className="muted small">
            Occupancy is the booked share of each court's open hours, minus closures, capped at 100%. Open play is shown apart and isn't counted as booked. Only courts open for booking now are counted.
          </p>
        </>
      )}
    </section>
  )
}
