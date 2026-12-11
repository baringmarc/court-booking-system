// T48.1: Reports > Daily bookings. The confirmed bookings played on one venue day, folded into one row per booking or
// group checkout, and the day's receipt: Collected − Refunded − Plotline fees = Your earnings.
import type { Enums } from '../../lib/database.types'
import { formatter } from '../../lib/time'
import { METHOD_LABELS } from '../booking/proofInput'

/** A confirmed booking that starts on the day, as `fetchDailyBookings` reads it. */
export type DailyBookingRow = {
  id: string
  reference_code: string
  booking_group_id: string | null
  parent_booking_id: string | null
  source: Enums<'booking_source'>
  slot_start: string
  slot_end: string
  /** Null if the court can't be read (never invented). */
  court_name: string | null
  guest_name: string | null
  booking_fee: number
  payments: { method: Enums<'payment_method'>; paid_with: string | null; amount: number; review_status: Enums<'payment_review_status'> }[]
  refunds: { amount: number; status: Enums<'refund_status'> }[]
}

export type DailySlot = { court_name: string | null; slot_start: string; slot_end: string }

export type DailyRow = {
  key: string
  reference_code: string
  /** The lead booking's id: the earliest-starting booking of a group (SPEC §3), or the root of a moved booking. */
  booking_id: string
  guest_name: string | null
  isGroup: boolean
  isWalkIn: boolean
  slots: DailySlot[]
  /** One line per slot, "Court 1 · 6:00–8:00 AM" in the venue timezone. */
  slotLines: string[]
  paidWith: string
  /** Approved payments of every booking in the row. */
  amount: number
}

export type DailyBookingsResult = {
  rows: DailyRow[]
  bookingCount: number
  courtHours: number
  collected: number
  refunded: number
  fees: number
  earnings: number
}

const byStart = (a: { slot_start: string }, b: { slot_start: string }) => Date.parse(a.slot_start) - Date.parse(b.slot_start)
/** Sums money in cents, so 0.1 + 0.2 stays 0.3. */
const sum = (values: number[]) => values.reduce((total, v) => total + Math.round(v * 100), 0) / 100

/**
 * One row per booking: a group checkout (`booking_group_id`) is one row led by its earliest-starting booking, and a
 * moved continuation (`parent_booking_id`) folds into its root's row as an extra slot. Rows in start order.
 */
export function buildDailyBookings(bookings: DailyBookingRow[], timeZone: string): DailyBookingsResult {
  const byId = new Map(bookings.map((b) => [b.id, b]))
  /** The booking a row folds into: up the moved chain to its root, then the group (if any). */
  const rootOf = (b: DailyBookingRow) => {
    let at = b
    const seen = new Set<string>()
    while (at.parent_booking_id && byId.has(at.parent_booking_id) && !seen.has(at.id)) {
      seen.add(at.id)
      at = byId.get(at.parent_booking_id)!
    }
    return at
  }
  const buckets = new Map<string, DailyBookingRow[]>()
  for (const b of bookings) {
    const root = rootOf(b)
    const key = root.booking_group_id ? `group:${root.booking_group_id}` : `booking:${root.id}`
    buckets.set(key, [...(buckets.get(key) ?? []), b])
  }

  const rows: DailyRow[] = [...buckets].map(([key, members]) => {
    const sorted = [...members].sort(byStart)
    // The lead is the earliest-starting booking that isn't a continuation (SPEC §3).
    const lead = sorted.find((b) => !b.parent_booking_id || !byId.has(b.parent_booking_id)) ?? sorted[0]
    const approved = members.flatMap((b) => b.payments.filter((p) => p.review_status === 'approved'))
    const first = approved[0]
    return {
      key,
      reference_code: lead.reference_code,
      booking_id: lead.id,
      guest_name: lead.guest_name,
      isGroup: key.startsWith('group:'),
      isWalkIn: lead.source === 'walk_in',
      slots: sorted.map((b) => ({ court_name: b.court_name, slot_start: b.slot_start, slot_end: b.slot_end })),
      slotLines: sorted.map((b) => `${b.court_name ?? 'Court not found'} · ${slotTimeLabel(b.slot_start, b.slot_end, timeZone)}`),
      paidWith: first ? (first.paid_with ?? METHOD_LABELS[first.method] ?? first.method) : 'No payment recorded',
      amount: sum(approved.map((p) => p.amount)),
    }
  }).sort((a, b) => byStart(a.slots[0], b.slots[0]))

  const collected = sum(rows.map((r) => r.amount))
  const refunded = sum(bookings.flatMap((b) => b.refunds.filter((r) => r.status === 'settled').map((r) => r.amount)))
  const fees = sum(bookings.map((b) => b.booking_fee))
  const courtHours = bookings.reduce((total, b) => total + (Date.parse(b.slot_end) - Date.parse(b.slot_start)), 0) / 3_600_000
  return {
    rows,
    bookingCount: rows.length,
    courtHours,
    collected,
    refunded,
    fees,
    earnings: sum([collected, -refunded, -fees]),
  }
}

/** "6:00–8:00 AM", "11:00 AM–1:00 PM": a slot's times in the venue timezone. */
export function slotTimeLabel(start: string, end: string, timeZone: string) {
  const f = formatter('en-PH', { timeZone, hour: 'numeric', minute: '2-digit' })
  return f.formatRange(new Date(start), new Date(end)).replace(/\s*[–-]\s*/, '–')
}

/** "6 court-hours", "1 court-hour", "1.5 court-hours". */
export function summaryLine(bookingCount: number, courtHours: number) {
  const hours = Math.round(courtHours * 100) / 100
  return `${bookingCount} ${bookingCount === 1 ? 'booking' : 'bookings'} · ${hours} ${hours === 1 ? 'court-hour' : 'court-hours'}`
}
