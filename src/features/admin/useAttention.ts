import type { AdminBooking } from './api'
import { DEFAULT_FILTERS, type BookingFilters } from './bookingFilters'
import { attentionItems, attentionTotal, type AttentionItem, type LiveBooking } from './dashboard'
import { useAdminBookings, useProofQueueCount, useRefundsOwedCount } from './hooks'

// T40.4b: the proof queue and the owed refunds, earliest play first, so the cards list who to deal with first.
const PROOF_FILTERS: BookingFilters = { ...DEFAULT_FILTERS, sort: 'play-asc' }
const REFUND_FILTERS: BookingFilters = { ...DEFAULT_FILTERS, status: 'all', refund: 'owed', sort: 'play-asc' }

export type AttentionCard = AttentionItem<LiveBooking, AdminBooking, AdminBooking>

/**
 * What Needs attention lists and counts (T40.3, T40.4b). The dashboard also calls it for the Today tab's badge
 * (T42.1); both callers share the same React Query reads. `bookings` is null while today's bookings load, and then
 * `total` is null too.
 */
export function useAttention(bookings: LiveBooking[] | null, now: Date, timeZone: string) {
  const proofCount = useProofQueueCount()
  const refundCount = useRefundsOwedCount()
  const proofs = useAdminBookings(PROOF_FILTERS, timeZone)
  const refunds = useAdminBookings(REFUND_FILTERS, timeZone)
  const reads = [proofCount, refundCount, proofs, refunds]
  const failed = reads.filter((q) => q.isError)
  const ready = !failed.length && !reads.some((q) => q.isPending)

  const counts = { proofCount: proofCount.data ?? 0, refundCount: refundCount.data ?? 0 }
  const items: AttentionCard[] = ready
    ? attentionItems({ proofs: proofs.data?.bookings ?? [], refunds: refunds.data?.bookings ?? [], bookings: bookings ?? [], now, ...counts })
    : []
  const total = ready && bookings ? attentionTotal(items, counts) : null
  return { items, total, ready, failed, retry: () => failed.forEach((q) => q.refetch()) }
}
