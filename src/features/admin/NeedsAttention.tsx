import { useId } from 'react'
import { Link } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatHour } from '../../lib/format'
import { hourInZone } from '../../lib/time'
import { DEFAULT_FILTERS, filtersToParams } from './bookingFilters'
import { attentionItems, bookingHref, type AttentionItem, type LiveBooking } from './dashboard'
import { useProofQueueCount, useRefundsOwedCount } from './hooks'

type Props = { bookings: LiveBooking[]; now: Date; timeZone: string }

const REFUNDS_LINK = `/admin/bookings?${filtersToParams({ ...DEFAULT_FILTERS, status: 'all', refund: 'owed' })}`

/**
 * T40.3: what staff should act on now, one row and one action each: proofs to review, unpaid bookings playing or
 * starting within the hour, holds about to end and refunds owed.
 */
export function NeedsAttention({ bookings, now, timeZone }: Props) {
  const headingId = useId()
  const proofs = useProofQueueCount()
  const refunds = useRefundsOwedCount()
  const failed = proofs.isError ? proofs : refunds.isError ? refunds : null

  return (
    <section className="needs-attention stack" aria-labelledby={headingId}>
      <h3 id={headingId}>Needs attention</h3>
      {failed ? (
        <ErrorMessage error={failed.error} onRetry={() => { if (proofs.isError) proofs.refetch(); if (refunds.isError) refunds.refetch() }} />
      ) : proofs.isPending || refunds.isPending ? (
        <PageLoader />
      ) : (
        <Items items={attentionItems({ proofs: proofs.data ?? 0, refundsOwed: refunds.data ?? 0, bookings, now })} now={now} timeZone={timeZone} />
      )}
    </section>
  )
}

function Items({ items, now, timeZone }: { items: AttentionItem[]; now: Date; timeZone: string }) {
  if (items.length === 0) return <p className="muted">Nothing needs you right now.</p>
  const time = (iso: string) => formatHour(hourInZone(iso, timeZone))
  return (
    <ul className="attention-list">
      {items.map((item) => {
        switch (item.kind) {
          case 'proofs':
            return <li key="proofs"><span>{item.count} {item.count === 1 ? 'proof' : 'proofs'} to review</span><Link to="/admin/bookings">Review proofs</Link></li>
          case 'refunds':
            return <li key="refunds"><span>{item.count} {item.count === 1 ? 'refund' : 'refunds'} owed</span><Link to={REFUNDS_LINK}>Open refunds</Link></li>
          case 'unpaid_soon': {
            const b = item.booking
            const when = Date.parse(b.slot_start) <= now.getTime() ? 'playing now' : `starts at ${time(b.slot_start)}`
            return (
              <li key={`unpaid:${b.id}`}>
                <span>{b.guest_name} is unpaid and {when}</span>
                <Link to={bookingHref(b.id, b.slot_start, timeZone)}>Open booking</Link>
              </li>
            )
          }
          case 'hold_ending': {
            const b = item.booking
            const minutes = Math.ceil((Date.parse(b.expires_at!) - now.getTime()) / 60_000)
            return (
              <li key={`hold:${b.id}`}>
                <span>{b.guest_name}'s hold ends in {minutes} min</span>
                <Link to={bookingHref(b.id, b.slot_start, timeZone)}>Open booking</Link>
              </li>
            )
          }
        }
      })}
    </ul>
  )
}
