import { useId } from 'react'
import { Link } from 'react-router-dom'
import { BlockError } from './BlockError'
import { PageLoader } from '../../components/PageLoader'
import { formatHour, formatMoney } from '../../lib/format'
import { formatDateLabel, hourInZone, todayInZone } from '../../lib/time'
import { paymentLabel } from '../booking/proofInput'
import { pendingPayment, type AdminBooking } from './api'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { bookingHref, owedRefundAmount, waitedText, type LiveBooking } from './dashboard'
import { useAttention, type AttentionCard } from './useAttention'

/** `bookings`: today's active bookings, or null while they load (Needs attention waits for them). */
type Props = {
  bookings: LiveBooking[] | null; now: Date; timeZone: string; currency: string; today: string
  /** T42.8: the dashboard's banner speaks for this block too (two or more Today blocks failed): a muted note only. */
  quiet?: boolean
}

const REFUNDS_LINK = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', refund: 'owed' })}`

type Item = AttentionCard

/**
 * T40.3, T40.4b: what staff should act on now, as cards with one action each (design 3A): proofs to review and refunds
 * owed one per booking (up to three each, then "+N more"), unpaid bookings playing or starting within the hour and
 * holds about to end. The badge counts every item. T42.1: the first block on Today, its heading band rose while
 * anything is due, and one "All clear" line when nothing is.
 */
export function NeedsAttention({ bookings, now, timeZone, currency, today, quiet = false }: Props) {
  const headingId = useId()
  const attention = useAttention(bookings, now, timeZone)
  const { items, total, failed, retry } = attention
  const ready = attention.ready && bookings !== null

  if (ready && !failed.length && items.length === 0) {
    return (
      <section className="card needs-attention needs-attention-clear" aria-label="Needs attention">
        <p className="attention-clear" role="status">
          <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
          </svg>
          All clear. No proofs, refunds or holds need you right now.
        </p>
      </section>
    )
  }
  const due = ready && (total ?? 0) > 0
  return (
    <section className={`card needs-attention stack${due ? ' needs-attention-due' : ''}`} aria-labelledby={headingId}>
      <h2 id={headingId}>Needs attention{due && <> <span className="attention-count">{total}</span></>}</h2>
      {failed.length ? (
        <BlockError error={failed[0].error} onRetry={retry} quiet={quiet} />
      ) : !ready ? (
        <PageLoader />
      ) : (
        <ul className="attention-list">
          {items.map((item) => <Card key={itemKey(item)} item={item} now={now} timeZone={timeZone} currency={currency} today={today} />)}
        </ul>
      )}
    </section>
  )
}

/** "GCash proof sent 25 min ago": the pending attempt's method and how long since the latest one was sent (T42.1). */
function proofSent(b: Pick<AdminBooking, 'payments'>, now: Date, timeZone: string): string | null {
  const payment = pendingPayment(b)
  const sentAt = b.payments.reduce<string | null>((latest, p) => (p.submitted_at && (!latest || p.submitted_at > latest) ? p.submitted_at : latest), null)
  return payment && sentAt ? `${paymentLabel(payment)} proof sent ${waitedText(sentAt, now, timeZone)}` : null
}

function itemKey(item: Item) {
  return 'booking' in item ? `${item.kind}:${item.booking.id}` : item.kind
}

type CardProps = { item: Item; now: Date; timeZone: string; currency: string; today: string }

function Card({ item, now, timeZone, currency, today }: CardProps) {
  const time = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const day = (iso: string) => { const date = todayInZone(timeZone, new Date(iso)); return date === today ? 'Today' : formatDateLabel(date, timeZone) }
  const money = (n: number) => formatMoney(n, currency)
  const href = (b: { id: string; slot_start: string }) => bookingHref(b.id, b.slot_start, timeZone)

  switch (item.kind) {
    case 'proof': {
      const b = item.booking
      const payment = pendingPayment(b)
      return (
        <Row title="Proof to review" detail={`${b.guest_name} · ${b.court_name}, ${day(b.slot_start)} ${time(b.slot_start)}${payment ? ` · ${money(payment.amount)}` : ''}`}
          sent={proofSent(b, now, timeZone)} to={href(b)} action="Review" label={`Review ${b.guest_name}'s proof`} />
      )
    }
    case 'more_proofs':
      return <Row title={`+${item.count} more ${item.count === 1 ? 'proof' : 'proofs'} to review`} to="/admin/bookings" action="Review all" label="Review all proofs" />
    case 'unpaid_soon': {
      const b = item.booking
      const playing = Date.parse(b.slot_start) <= now.getTime()
      return (
        <Row title={playing ? 'Unpaid and playing now' : `Unpaid, starts at ${time(b.slot_start)}`}
          detail={`${b.guest_name} · ${b.court_name}, ${time(b.slot_start)} – ${time(b.slot_end)}`}
          to={href(b)} action="Open" label={`Open ${b.guest_name}'s booking`} />
      )
    }
    case 'hold_ending': {
      const b = item.booking
      const minutes = Math.ceil((Date.parse(b.expires_at!) - now.getTime()) / 60_000)
      return (
        <Row title={`Hold ends in ${minutes} min`} detail={`${b.guest_name} · ${b.court_name}, ${time(b.slot_start)}`}
          to={href(b)} action="Open" label={`Open ${b.guest_name}'s booking`} />
      )
    }
    case 'refund': {
      const b = item.booking
      return (
        <Row title={`Refund owed ${money(owedRefundAmount(b))}`} detail={`${b.guest_name} · ${b.court_name}, ${day(b.slot_start)}`}
          to={href(b)} action="Settle" label={`Settle ${b.guest_name}'s refund`} />
      )
    }
    case 'more_refunds':
      return <Row title={`+${item.count} more ${item.count === 1 ? 'refund' : 'refunds'} owed`} to={REFUNDS_LINK} action="See all" label="See all refunds owed" />
  }
}

function Row({ title, detail, sent, to, action, label }: { title: string; detail?: string; sent?: string | null; to: string; action: string; label: string }) {
  return (
    <li className="attention-item">
      <span className="attention-title">{title}</span>
      {/* T44.3 (F4): a small outline button, 44px tall on a phone, not a text link. */}
      <Link className="btn btn-outline btn-small attention-go" to={to} aria-label={label}>{action}</Link>
      {detail && <span className="attention-detail">{detail}</span>}
      {sent && <span className="attention-sent">{sent}</span>}
    </li>
  )
}
