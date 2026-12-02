import { useId } from 'react'
import { Link } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatHour, formatMoney } from '../../lib/format'
import { formatDateLabel, hourInZone, todayInZone } from '../../lib/time'
import { pendingPayment, type AdminBooking } from './api'
import { DEFAULT_FILTERS, filtersToParams, type BookingFilters } from './bookingFilters'
import { attentionItems, attentionTotal, bookingHref, owedRefundAmount, type AttentionItem, type LiveBooking } from './dashboard'
import { useAdminBookings, useProofQueueCount, useRefundsOwedCount } from './hooks'

type Props = { bookings: LiveBooking[]; now: Date; timeZone: string; currency: string; today: string }

const REFUNDS_LINK = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', refund: 'owed' })}`
// T40.4b: the proof queue and the owed refunds, earliest play first, so the cards list who to deal with first.
const PROOF_FILTERS: BookingFilters = { ...DEFAULT_FILTERS, sort: 'play-asc' }
const REFUND_FILTERS: BookingFilters = { ...DEFAULT_FILTERS, status: 'all', refund: 'owed', sort: 'play-asc' }

type Item = AttentionItem<LiveBooking, AdminBooking, AdminBooking>

/**
 * T40.3, T40.4b: what staff should act on now, as cards with one action each (design 3A): proofs to review and refunds
 * owed one per booking (up to three each, then "+N more"), unpaid bookings playing or starting within the hour and
 * holds about to end. The badge counts every item.
 */
export function NeedsAttention({ bookings, now, timeZone, currency, today }: Props) {
  const headingId = useId()
  const proofCount = useProofQueueCount()
  const refundCount = useRefundsOwedCount()
  const proofs = useAdminBookings(PROOF_FILTERS, timeZone)
  const refunds = useAdminBookings(REFUND_FILTERS, timeZone)
  const reads = [proofCount, refundCount, proofs, refunds]
  const failed = reads.filter((q) => q.isError)
  const ready = !failed.length && !reads.some((q) => q.isPending)

  const counts = { proofCount: proofCount.data ?? 0, refundCount: refundCount.data ?? 0 }
  const items: Item[] = ready
    ? attentionItems({ proofs: proofs.data?.bookings ?? [], refunds: refunds.data?.bookings ?? [], bookings, now, ...counts })
    : []
  const total = ready ? attentionTotal(items, counts) : 0

  return (
    <section className="needs-attention stack" aria-labelledby={headingId}>
      <h3 id={headingId}>Needs attention{total > 0 && <> <span className="attention-count">{total}</span></>}</h3>
      {failed.length ? (
        <ErrorMessage error={failed[0].error} onRetry={() => failed.forEach((q) => q.refetch())} />
      ) : !ready ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <p className="muted">Nothing needs you right now.</p>
      ) : (
        <ul className="attention-list">
          {items.map((item) => <Card key={itemKey(item)} item={item} now={now} timeZone={timeZone} currency={currency} today={today} />)}
        </ul>
      )}
    </section>
  )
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
          to={href(b)} action="Review" label={`Review ${b.guest_name}'s proof`} />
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

function Row({ title, detail, to, action, label }: { title: string; detail?: string; to: string; action: string; label: string }) {
  return (
    <li className="attention-item">
      <span className="attention-title">{title}</span>
      <Link className="attention-go" to={to} aria-label={label}>{action}</Link>
      {detail && <span className="attention-detail">{detail}</span>}
    </li>
  )
}
