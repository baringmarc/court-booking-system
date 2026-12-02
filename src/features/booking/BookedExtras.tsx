import { formatMoney } from '../../lib/format'
import type { BookingExtra } from './api'

/** The extras reserved with a checkout (T37.5), "Paddle × 2 · ₱100" each; nothing when there are none. */
export function BookedExtras({ extras, currency }: { extras: BookingExtra[] | undefined; currency: string }) {
  if (!extras || extras.length === 0) return null
  return (
    <ul className="list small" aria-label="Extras">
      {extras.map((e) => (
        <li key={e.name} className="list-row">{e.name} × {e.quantity} · {formatMoney(e.amount, currency)}</li>
      ))}
    </ul>
  )
}
