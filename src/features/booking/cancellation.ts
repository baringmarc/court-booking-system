// Client mirror of cancel_booking's rules (SPEC §4), used only to decide what to show.
// The RPC enforces them; a stale page just gets its error message.
import { displayStatus, type BookingStatus } from './status'

type Cancellable = { status: BookingStatus; expires_at: string | null; slot_start: string; slot_end: string }

/**
 * What a player or guest can do (T55.1, T55.2): cancel a live unpaid hold; once payment is sent (a proof under review,
 * or confirmed and not ended) the venue moves or cancels it; anything else holds no slot.
 */
export type PlayerCancel = { kind: 'allowed' } | { kind: 'payment_sent' } | { kind: 'not_active' }

/** Holds a slot right now: a live hold, a submitted proof, or a confirmed booking that hasn't ended. */
export function isActive(booking: Cancellable, now: Date) {
  const status = displayStatus(booking, now)
  return status === 'pending_payment' || status === 'payment_submitted' || status === 'confirmed'
}

/**
 * Players and guests cancel only a live `pending_payment` hold, with no cutoff: the hold's own expiry is the limit, so a
 * hold that outlasts its start can still be released, as the RPC allows (SPEC §4).
 */
export function playerCancel(booking: Cancellable, now: Date): PlayerCancel {
  const status = displayStatus(booking, now)
  if (status === 'pending_payment') return { kind: 'allowed' }
  if (status === 'payment_submitted' || status === 'confirmed') return { kind: 'payment_sent' }
  return { kind: 'not_active' }
}

/** Admins can cancel any active booking until it ends. */
export function adminCanCancel(booking: Cancellable, now: Date) {
  return isActive(booking, now) && now.getTime() < Date.parse(booking.slot_end)
}
