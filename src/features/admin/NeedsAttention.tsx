import { useId } from 'react'
import { Link } from 'react-router-dom'
import { BlockError } from './BlockError'
import { PageLoader } from '../../components/PageLoader'
import { formatHour, formatMoney } from '../../lib/format'
import { formatDateLabel, hourInZone, todayInZone } from '../../lib/time'
import { paymentLabel } from '../booking/proofInput'
import { pendingPayment, type AdminBooking } from './api'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { groupPayment } from './groups'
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
 * anything is due, and one "All clear" line when nothing is. T45.1: a multi-court checkout is one card ("N courts").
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

/**
 * "GCash proof sent 25 min ago": the pending attempt's method and how long since the latest one was sent (T42.1); for a
 * checkout, across its courts (T45.1).
 */
function proofSent(courts: Pick<AdminBooking, 'payments'>[], payment: AdminBooking['payments'][number] | null, now: Date, timeZone: string): string | null {
  const sentAt = courts.flatMap((c) => c.payments)
    .reduce<string | null>((latest, p) => (p.submitted_at && (!latest || p.submitted_at > latest) ? p.submitted_at : latest), null)
  return payment && sentAt ? `${paymentLabel(payment)} proof sent ${waitedText(sentAt, now, timeZone)}` : null
}

type Slot = { court_name: string; slot_start: string; slot_end: string }

/** A card's courts (T45.1): a checkout's listed courts, else the booking alone. */
const courtsOf = <T,>(item: { booking: T; courts?: T[] }): T[] => item.courts ?? [item.booking]
/** "Court B", or "3 courts" for a checkout. */
const where = (courts: Slot[]) => (courts.length > 1 ? `${courts.length} courts` : courts[0].court_name)
const earliest = (courts: Slot[]) => courts.reduce((a, c) => (Date.parse(c.slot_start) < Date.parse(a) ? c.slot_start : a), courts[0].slot_start)
const latestEnd = (courts: Slot[]) => courts.reduce((a, c) => (Date.parse(c.slot_end) > Date.parse(a) ? c.slot_end : a), courts[0].slot_end)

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
      const courts = courtsOf(item)
      const start = earliest(courts)
      // A checkout's pending proof is its pending payments summed (one row per court; T33.6).
      const { payment, amount } = item.courts ? groupPayment(courts) : { payment: pendingPayment(b), amount: pendingPayment(b)?.amount ?? 0 }
      return (
        <Row title="Proof to review" detail={`${b.guest_name} · ${where(courts)}, ${day(start)} ${time(start)}${payment ? ` · ${money(amount)}` : ''}`}
          sent={proofSent(courts, payment, now, timeZone)} to={href(b)} action="Review" label={`Review ${b.guest_name}'s proof`} />
      )
    }
    case 'more_proofs':
      return <Row title={`+${item.count} more ${item.count === 1 ? 'proof' : 'proofs'} to review`} to="/admin/bookings" action="Review all" label="Review all proofs" />
    case 'unpaid_soon': {
      const b = item.booking
      const courts = courtsOf(item)
      const start = earliest(courts)
      const playing = Date.parse(start) <= now.getTime()
      return (
        <Row title={playing ? 'Unpaid and playing now' : `Unpaid, starts at ${time(start)}`}
          detail={`${b.guest_name} · ${where(courts)}, ${time(start)} – ${time(latestEnd(courts))}`}
          to={href(b)} action="Open" label={`Open ${b.guest_name}'s booking`} />
      )
    }
    case 'hold_ending': {
      const b = item.booking
      const courts = courtsOf(item)
      const ends = Math.min(...courts.map((c) => Date.parse(c.expires_at!)))
      const minutes = Math.ceil((ends - now.getTime()) / 60_000)
      return (
        <Row title={`Hold ends in ${minutes} min`} detail={`${b.guest_name} · ${where(courts)}, ${time(earliest(courts))}`}
          to={href(b)} action="Open" label={`Open ${b.guest_name}'s booking`} />
      )
    }
    case 'refund': {
      const b = item.booking
      const courts = courtsOf(item)
      // In centavos, so the courts' refunds add up exactly.
      const owed = courts.reduce((total, c) => total + Math.round(owedRefundAmount(c) * 100), 0) / 100
      return (
        <Row title={`Refund owed ${money(owed)}`} detail={`${b.guest_name} · ${where(courts)}, ${day(earliest(courts))}`}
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
