import { formatMoney } from '../../lib/format'
import type { VenueExtra } from './api'
import { maxQuantity, type Quantities } from './extras'

/**
 * "Add extras (optional)" at checkout (T37.3): the venue's extras for the checkout's sports, each with a − quantity +
 * stepper. One section per checkout, even with several bookings. Rendered only when at least one extra applies.
 */
export function ExtrasSection({ extras, quantities, onChange, currency, hoursPlayed }: {
  extras: VenueExtra[]
  quantities: Quantities
  onChange: (id: string, quantity: number) => void
  currency: string
  /** A group's note on how per-hour extras are charged ("3 PM–5 PM, 2 hours"); a single booking has none. */
  hoursPlayed?: string
}) {
  return (
    <section className="card stack" aria-labelledby="extras-heading">
      <h2 className="card-head" id="extras-heading">Add extras (optional)</h2>
      {hoursPlayed && <p className="muted small">{`Per-hour extras are charged for the hours played: ${hoursPlayed}.`}</p>}
      <ul className="checkout-extras">
        {extras.map((extra) => {
          const quantity = quantities[extra.id] ?? 0
          const max = maxQuantity(extra)
          const price = formatMoney(Number(extra.price), currency)
          return (
            <li key={extra.id}>
              <div className="checkout-extra-text">
                <strong>{extra.name}</strong>
                <span className="muted small">{extra.price_unit === 'per_hour' ? `${price} / hour` : `${price} each`}</span>
              </div>
              <div className="stepper">
                <button type="button" className="btn btn-outline btn-small stepper-btn" aria-label={`Decrease ${extra.name}`}
                  disabled={quantity <= 0} onClick={() => onChange(extra.id, quantity - 1)}>−</button>
                <output aria-label={`${extra.name} quantity`} aria-live="polite">{quantity}</output>
                <button type="button" className="btn btn-outline btn-small stepper-btn" aria-label={`Increase ${extra.name}`}
                  disabled={quantity >= max} onClick={() => onChange(extra.id, quantity + 1)}>+</button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
