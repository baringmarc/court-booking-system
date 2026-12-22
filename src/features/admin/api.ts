// Admin data access for bookings and payments. Admins read their venue's rows through RLS (private.is_venue_admin);
// writes go through RPCs (venue media: storage plus the admin RLS on courts and venue_settings). Only imported by lazy admin routes.
import { FunctionsHttpError, type PostgrestSingleResponse, type QueryData } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { ApiError, unwrap } from '../../lib/queryClient'
import { parseTstzRange } from '../../lib/time'
import type { Database, Enums, Json } from '../../lib/database.types'
import { currentVenueId } from '../../lib/currentVenue'
import { dayRangeLiteral, effectiveSort, parseSearch, type BookingFilters } from './bookingFilters'
import { VENUE_MEDIA_BUCKET } from '../catalog/media'
import type { CourtPhotoRow, VenueSettings } from '../catalog/api'
import type { OpenPlayInput } from '../openPlay/api'
import type { SocialPlatform } from '../venue/social'
import type { BookingChange } from './bookingAlerts'
import type { AmenityKey } from '../venue/amenities'
import { newMediaPath, storageErrorMessage } from './mediaInput'
import { qrStorageMessage } from './qrImage'
import { PAYMENT_QR_BUCKET } from '../venue/api'
import { clearStoredMedia, replaceStoredMedia } from './mediaReplace'
import { setupStatusKey } from './setupKeys'
import { toBookingExtras, type BookingExtra } from '../booking/api'
import type { DailyBookingRow } from './dailyBookingRows'

export type AdminPayment = {
  id: string
  method: Enums<'payment_method'>
  /** The payment account's label when paid with one (T11.27). */
  paid_with?: string | null
  amount: number
  reference_number: string | null
  storage_path: string | null
  submitted_at: string
  review_status: Enums<'payment_review_status'>
  review_note: string | null
  reviewed_at: string | null
  /** Null on an approved or rejected row means nobody reviewed it: recorded by PayMongo's webhook RPC. */
  reviewed_by: string | null
  /** PayMongo payment id (pay_…), for method 'paymongo'. */
  provider_payment_id: string | null
  /** When the retention purge (M36) deleted the proof file; null while it exists (T50.1). */
  proof_deleted_at?: string | null
  /** How the customer paid on PayMongo (gcash, paymaya, card, qrph, …). */
  provider_source: string | null
}

/** A refund record (T30.5): one per payment, created as owed by the database; staff close it (T30.6). */
export type AdminRefund = {
  id: string
  payment_id: string
  amount: number
  status: Enums<'refund_status'>
  method: Enums<'payment_method'> | null
  /** The venue calendar date it was refunded (settled only). */
  settled_on: string | null
  /** Why there was no refund (not_refunded only); the player sees it. */
  reason: string | null
  /** Staff only. */
  note: string | null
  updated_at: string
}

export type AdminBooking = {
  id: string
  reference_code: string
  court_id: string
  court_name: string
  sport: Enums<'sport'> | null
  slot_start: string
  slot_end: string
  status: Enums<'booking_status'>
  source: Enums<'booking_source'>
  /** The court price. */
  total_amount: number
  /** Plotline's booking fee (T11.12) and what the player pays (court price + fee). */
  booking_fee: number
  amount_due: number
  expires_at: string | null
  rejection_count: number
  guest_name: string
  guest_email: string | null
  guest_phone: string | null
  created_at: string
  payments: AdminPayment[]
  refunds: AdminRefund[]
  cancelled_at: string | null
  cancel_reason: string | null
  cancelled_by_venue: boolean
  /** Set on a moved part (T10.9): the booking it was split from. */
  parent_booking_id: string | null
  /** The booking group of a multi-court checkout (M33); absent or null for a single booking. */
  booking_group_id?: string | null
  /** The group's lead (booking_groups.lead_booking_id, T33.6): the review queue titles a checkout with it. */
  group_lead_id?: string | null
  /** The checkout's extras (T37.5), on its one booking or its group's lead; 0 and [] otherwise. */
  extras_amount?: number
  extras?: BookingExtra[]
}

/** Every court of one checkout (T33.4), read by group id whatever the list's filters, by start then court id. */
export type AdminGroup = {
  id: string
  /** The fee carrier (booking_groups.lead_booking_id), else the first court. */
  lead_reference_code: string
  bookings: AdminBooking[]
}

export const adminKeys = {
  bookings: (filters: BookingFilters) => [currentVenueId(), 'admin-bookings', filters] as const,
  allBookings: () => [currentVenueId(), 'admin-bookings'] as const,
  /** Under allBookings, so every booking mutation's invalidation refreshes it too. */
  group: (groupId: string) => [currentVenueId(), 'admin-bookings', 'group', groupId] as const,
  proofUrl: (path: string) => ['proof-url', path] as const,
  proofQueue: () => [currentVenueId(), 'admin-proof-queue'] as const,
  refundsOwed: () => [currentVenueId(), 'admin-refunds-owed'] as const,
  earnings: (from: string, to: string) => [currentVenueId(), 'admin-earnings', from, to] as const,
  allEarnings: () => [currentVenueId(), 'admin-earnings'] as const,
  /** T40.4: accepted payments in a range for the headline numbers, under allEarnings so a payment change refreshes it. */
  paymentsRange: (start: string, end: string) => [currentVenueId(), 'admin-earnings', 'payments-range', start, end] as const,
  /** T40.4: the light bookings read for the trend lines, under allBookings so every booking mutation refreshes it. */
  bookingsRange: (start: string, end: string) => [currentVenueId(), 'admin-bookings', 'range', start, end] as const,
  /** T48.1: the confirmed bookings played on one day (Reports), under allBookings so every booking mutation refreshes it. */
  dailyBookings: (start: string, end: string) => [currentVenueId(), 'admin-bookings', 'daily', start, end] as const,
  allMovedParts: () => [currentVenueId(), 'admin-moved-parts'] as const,
  movedParts: (bookingId: string) => [currentVenueId(), 'admin-moved-parts', bookingId] as const,
  setup: setupStatusKey,
  statement: () => [currentVenueId(), 'admin-statement'] as const,
  schedule: () => [currentVenueId(), 'admin-schedule'] as const,
  /** Every extra of the venue, on or off (T37.2). */
  extras: () => [currentVenueId(), 'admin-extras'] as const,
  closureConflicts: (start: string, end: string, courtId: string | null) => [currentVenueId(), 'admin-closure-conflicts', start, end, courtId] as const,
}

// One literal: supabase-js infers the row type from this string. `owed` is the same refunds read again, only for the
// "Refund owed" filter (T30.6): filtered to owed rows and required to be non-empty, it keeps the bookings that owe one.
const SELECT = 'id, reference_code, court_id, during, status, source, total_amount, booking_fee, amount_due, expires_at, rejection_count, guest_name, guest_email, guest_phone, created_at, cancelled_at, cancel_reason, cancelled_by_venue, parent_booking_id, booking_group_id, extras_amount, booking_extras(name, quantity, price, price_unit, amount, created_at), courts(name, sport), payments(id, method, paid_with, amount, reference_number, storage_path, submitted_at, review_status, review_note, reviewed_at, reviewed_by, provider_payment_id, provider_source, proof_deleted_at), refunds(id, payment_id, amount, status, method, settled_on, reason, note, updated_at), owed:refunds(id), booking_group:booking_groups!bookings_booking_group_fkey(lead_booking_id)' as const

export const ADMIN_LIST_LIMIT = 200

/**
 * The bookings list. Sorted on the server (effectiveSort: a day in time order, otherwise the latest play time first,
 * or as chosen; ties by id), so the 200-row cap keeps the most relevant rows. A search (T11.5b) looks through every
 * booking: the status, source and date filters are set aside while it's active.
 */
export async function fetchAdminBookings(
  filters: BookingFilters,
  timeZone: string,
): Promise<{ bookings: AdminBooking[]; truncated: boolean }> {
  const sort = effectiveSort(filters)
  const search = parseSearch(filters.q)
  let query = supabase
    .from('bookings')
    .select(SELECT)
    .eq('venue_id', currentVenueId())
    .order(sort.startsWith('play') ? 'during' : 'created_at', { ascending: sort.endsWith('asc') })
    .order('id')
    .limit(ADMIN_LIST_LIMIT + 1)
  if (search.kind === 'text') {
    query = query.or(search.filter)
  } else {
    if (filters.status !== 'all') query = query.eq('status', filters.status)
    if (filters.source !== 'all') query = query.eq('source', filters.source)
    if (filters.date) query = query.overlaps('during', dayRangeLiteral(filters.date, timeZone))
    if (filters.refund === 'owed') query = query.eq('owed.status', 'owed').not('owed', 'is', null)
  }
  const all = unwrap(await query)
  const bookings = all.slice(0, ADMIN_LIST_LIMIT).map(toAdminBooking)
  return { bookings, truncated: all.length > ADMIN_LIST_LIMIT }
}

const selectBookings = () => supabase.from('bookings').select(SELECT)
type AdminBookingRow = QueryData<ReturnType<typeof selectBookings>>[number]

/** One `bookings` row of SELECT as the admin pages use it. */
export function toAdminBooking(row: AdminBookingRow): AdminBooking {
  const { start, end } = parseTstzRange(row.during)
  return {
      id: row.id,
      reference_code: row.reference_code,
      court_id: row.court_id,
      court_name: row.courts?.name ?? 'Court',
      sport: row.courts?.sport ?? null,
      slot_start: start,
      slot_end: end,
      status: row.status,
      source: row.source,
      total_amount: Number(row.total_amount),
      booking_fee: Number(row.booking_fee),
      amount_due: Number(row.amount_due),
      expires_at: row.expires_at,
      rejection_count: row.rejection_count,
      guest_name: row.guest_name,
      guest_email: row.guest_email,
      guest_phone: row.guest_phone,
      created_at: row.created_at,
      cancelled_at: row.cancelled_at,
      cancel_reason: row.cancel_reason,
      cancelled_by_venue: row.cancelled_by_venue,
      parent_booking_id: row.parent_booking_id,
      booking_group_id: row.booking_group_id,
      group_lead_id: row.booking_group?.lead_booking_id ?? null,
      extras_amount: Number(row.extras_amount ?? 0),
      extras: toBookingExtras(row.booking_extras),
      payments: [...row.payments]
        .map((p) => ({ ...p, amount: Number(p.amount) }))
        .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at)),
      refunds: [...(row.refunds ?? [])]
        .map((r) => ({ ...r, amount: Number(r.amount) }))
        .sort((a, b) => a.id.localeCompare(b.id)),
  }
}

/** A checkout's courts by group id (T33.4), with the list's SELECT, and its lead from booking_groups (venue admins read it). */
export async function fetchAdminGroup(groupId: string): Promise<AdminGroup> {
  const [rows, lead] = await Promise.all([
    selectBookings()
      .eq('booking_group_id', groupId)
      .eq('venue_id', currentVenueId())
      .order('during')
      .order('court_id')
      .then((res) => unwrap(res)),
    supabase.from('booking_groups').select('lead_booking_id').eq('id', groupId).maybeSingle().then((res) => unwrap(res)),
  ])
  const bookings = rows.map(toAdminBooking)
    .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start) || a.court_id.localeCompare(b.court_id))
  const leadBooking = bookings.find((b) => b.id === lead?.lead_booking_id) ?? bookings[0]
  return { id: groupId, lead_reference_code: leadBooking?.reference_code ?? '', bookings }
}

/** Short-lived link to a proof file; storage RLS allows admins (and the booking owner) to sign it. */
export async function fetchProofUrl(path: string) {
  const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(path, 60)
  if (error) throw new ApiError(storageErrorMessage(error))
  return data.signedUrl
}

export async function reviewPayment(bookingId: string, approve: boolean, note: string | null) {
  const rows = unwrap(await supabase.rpc('review_payment', { p_booking_id: bookingId, p_approve: approve, p_note: note ?? undefined }))
  return rows[0]?.status
}

/** Stores a sport's courts in this order, archived ones included (reorder_courts, T11.5a). */
export async function reorderCourts(sport: Enums<'sport'>, ids: string[]) {
  unwrap(await supabase.rpc('reorder_courts', { p_sport: sport, p_ids: ids }))
}

/** Staff cancel by booking id (the session path, so cancel_booking checks is_venue_admin for the booking's venue) with a required reason. */
export async function adminCancelBooking(bookingId: string, reason: string) {
  return unwrap(await supabase.rpc('cancel_booking', { p_booking_id: bookingId, p_reason: reason }))
}

export type Reschedule = {
  bookingId: string
  /** The booking's start for a whole move, or a later hour once it has begun (everything from it to the end moves). */
  fromStart: string
  courtId: string
  start: string
  reason: string
}

export type Rescheduled = {
  /** The booking created for the moved hours after a split; null when the whole booking moved. */
  continuationReference: string | null
}

/** reschedule_booking (T10.9): staff move a confirmed booking. The server re-checks every rule; the price never changes. */
export async function rescheduleBooking(input: Reschedule): Promise<Rescheduled> {
  const rows = unwrap(
    await supabase.rpc('reschedule_booking', {
      p_booking_id: input.bookingId,
      p_from_start: input.fromStart,
      p_new_court_id: input.courtId,
      p_new_start: input.start,
      p_reason: input.reason,
    }),
  )
  // The generated type says string, but a whole move has no continuation.
  return { continuationReference: rows[0]?.continuation_reference || null }
}

/** References of a booking's moved parts that are still booked: cancelling the booking doesn't cancel them (T10.1). */
export async function fetchActiveMovedParts(bookingId: string): Promise<string[]> {
  const rows = unwrap(
    await supabase
      .from('bookings')
      .select('reference_code')
      .eq('parent_booking_id', bookingId)
      .eq('status', 'confirmed')
      .order('during'),
  )
  return rows.map((r) => r.reference_code)
}

/** A payment was approved: if the booking is cancelled, the database records a refund owed for it (SPEC §4, T30.5). */
export function hasApprovedPayment(booking: Pick<AdminBooking, 'payments'>) {
  return booking.payments.some((p) => p.review_status === 'approved')
}

/** The attempt waiting for review, if any (there is at most one: payments_one_pending_per_booking). */
export function pendingPayment(booking: Pick<AdminBooking, 'payments'>) {
  return booking.payments.find((p) => p.review_status === 'pending') ?? null
}

export type UpdateRefundInput = {
  refundId: string
  status: Enums<'refund_status'>
  amount?: number
  method?: Enums<'payment_method'>
  settledOn?: string
  reason?: string
  /** Left out keeps the note; an empty string clears it. */
  note?: string
}

/** update_refund (T30.5): staff record what happened to a refund. No money moves; the server re-checks every rule. */
export async function updateRefund(input: UpdateRefundInput): Promise<void> {
  unwrap(
    await supabase.rpc('update_refund', {
      p_refund_id: input.refundId,
      p_status: input.status,
      p_amount: input.amount,
      p_method: input.method,
      p_settled_on: input.settledOn,
      p_reason: input.reason,
      p_note: input.note,
    }),
  )
}

/** Refunds the venue owes now, of every kind (the dashboard card, T30.6). */
export async function fetchRefundsOwedCount() {
  const { count, error } = await supabase
    .from('refunds')
    .select('id', { count: 'exact', head: true })
    .eq('venue_id', currentVenueId())
    .eq('status', 'owed')
  if (error) throw new ApiError(error.message, error.code)
  return count ?? 0
}

export async function fetchProofQueueCount() {
  const { count, error } = await supabase
    .from('bookings')
    .select('id', { count: 'exact', head: true })
    .eq('venue_id', currentVenueId())
    .eq('status', 'payment_submitted')
  if (error) throw new ApiError(error.message, error.code)
  return count ?? 0
}

/** PostgREST returns at most max_rows (1000) per request, so exports read page by page (RESEARCH M10). */
export const EXPORT_PAGE = 1000

async function allPages<T>(page: (from: number, to: number) => PromiseLike<PostgrestSingleResponse<T[]>>) {
  const rows: T[] = []
  for (let from = 0; ; from += EXPORT_PAGE) {
    const batch = unwrap(await page(from, from + EXPORT_PAGE - 1))
    rows.push(...batch)
    if (batch.length < EXPORT_PAGE) return rows
  }
}

export type ExportBooking = {
  reference_code: string
  /** Empty if the court can't be read (never invented). */
  court_name: string | null
  sport: Enums<'sport'> | null
  slot_start: string
  slot_end: string
  status: Enums<'booking_status'>
  source: Enums<'booking_source'>
  expires_at: string | null
  guest_name: string
  guest_phone: string | null
  guest_email: string | null
  total_amount: number
  booking_fee: number
  amount_due: number
}

/** Every booking that starts in [startIso, endIso), by play time (T10.8). */
export async function fetchBookingsForExport(startIso: string, endIso: string): Promise<ExportBooking[]> {
  const rows = await allPages((from, to) => supabase
    .from('bookings')
    .select('reference_code, during, status, source, expires_at, guest_name, guest_phone, guest_email, total_amount, booking_fee, amount_due, courts(name, sport)')
    .eq('venue_id', currentVenueId())
    .overlaps('during', `[${startIso},${endIso})`)
    .order('during')
    .order('id')
    .range(from, to))
  const start = Date.parse(startIso)
  const end = Date.parse(endIso)
  return rows
    .map((row) => {
      const { start: slot_start, end: slot_end } = parseTstzRange(row.during)
      return {
        reference_code: row.reference_code,
        court_name: row.courts?.name ?? null,
        sport: row.courts?.sport ?? null,
        slot_start,
        slot_end,
        status: row.status,
        source: row.source,
        expires_at: row.expires_at,
        guest_name: row.guest_name,
        guest_phone: row.guest_phone,
        guest_email: row.guest_email,
        total_amount: Number(row.total_amount),
        booking_fee: Number(row.booking_fee),
        amount_due: Number(row.amount_due),
      }
    })
    // Overlapping isn't enough: a booking belongs to the range it starts in.
    .filter((b) => Date.parse(b.slot_start) >= start && Date.parse(b.slot_start) < end)
}

/**
 * T48.1: the confirmed bookings of the current venue whose slot STARTS in [startIso, endIso) (the venue day they are
 * played on, never when they were booked), with the court, payments and refunds. Not paged for the screen: totals are
 * summed from every row of the day.
 */
export async function fetchDailyBookings(startIso: string, endIso: string): Promise<DailyBookingRow[]> {
  const rows = await allPages((from, to) => supabase
    .from('bookings')
    .select('id, reference_code, booking_group_id, parent_booking_id, during, source, guest_name, booking_fee, courts(name), payments(method, paid_with, amount, review_status), refunds(amount, status)')
    .eq('venue_id', currentVenueId())
    .eq('status', 'confirmed')
    .overlaps('during', `[${startIso},${endIso})`)
    .order('during')
    .order('id')
    .range(from, to))
  const start = Date.parse(startIso)
  const end = Date.parse(endIso)
  return rows
    .map((row) => {
      const { start: slot_start, end: slot_end } = parseTstzRange(row.during)
      return {
        id: row.id,
        reference_code: row.reference_code,
        booking_group_id: row.booking_group_id,
        parent_booking_id: row.parent_booking_id,
        source: row.source,
        slot_start,
        slot_end,
        court_name: row.courts?.name ?? null,
        guest_name: row.guest_name,
        booking_fee: Number(row.booking_fee),
        payments: (row.payments ?? []).map((p) => ({ method: p.method, paid_with: p.paid_with, amount: Number(p.amount), review_status: p.review_status })),
        refunds: (row.refunds ?? []).map((r) => ({ amount: Number(r.amount), status: r.status })),
      }
    })
    // Overlapping isn't enough: a booking belongs to the day it starts on.
    .filter((b) => Date.parse(b.slot_start) >= start && Date.parse(b.slot_start) < end)
}

/** T40.4: what the dashboard's trend lines read of a booking (no contact details). */
export type RangeBooking = {
  court_id: string
  slot_start: string
  slot_end: string
  status: Enums<'booking_status'>
  total_amount: number
}

/** Every booking that starts in [startIso, endIso), light: court, time, status and amount only (T40.4). */
export async function fetchBookingsInRange(startIso: string, endIso: string): Promise<RangeBooking[]> {
  const rows = await allPages((from, to) => supabase
    .from('bookings')
    .select('court_id, during, status, total_amount')
    .eq('venue_id', currentVenueId())
    .overlaps('during', `[${startIso},${endIso})`)
    .order('during')
    .order('id')
    .range(from, to))
  const start = Date.parse(startIso)
  const end = Date.parse(endIso)
  return rows
    .map((row) => {
      const { start: slot_start, end: slot_end } = parseTstzRange(row.during)
      return { court_id: row.court_id, slot_start, slot_end, status: row.status, total_amount: Number(row.total_amount) }
    })
    .filter((b) => Date.parse(b.slot_start) >= start && Date.parse(b.slot_start) < end)
}

export type ExportPayment = {
  booking_reference: string
  method: Enums<'payment_method'>
  paid_with?: string | null
  amount: number
  reference_number: string | null
  received_at: string | null
  review_status: Enums<'payment_review_status'>
  /** The payment's refund record, if it has one (one per payment, T30.5). */
  refund: ExportRefund | null
}

export type ExportRefund = {
  status: Enums<'refund_status'>
  amount: number
  method: Enums<'payment_method'> | null
  settled_on: string | null
  reason: string | null
}

/** Money that came in during [startIso, endIso): accepted payments, and PayMongo payments not accepted (T10.8), each with
 * its refund record (T30.6). */
export async function fetchPaymentsForExport(startIso: string, endIso: string): Promise<ExportPayment[]> {
  const rows = await allPages((from, to) => supabase
    .from('payments')
    .select('method, paid_with, amount, reference_number, reviewed_at, review_status, bookings(reference_code), refunds(status, amount, method, settled_on, reason)')
    .eq('venue_id', currentVenueId())
    .or('review_status.eq.approved,and(method.eq.paymongo,review_status.eq.rejected)')
    .gte('reviewed_at', startIso)
    .lt('reviewed_at', endIso)
    .order('reviewed_at')
    .order('id')
    .range(from, to))
  return rows.map((row) => ({
    booking_reference: row.bookings?.reference_code ?? '',
    method: row.method,
    paid_with: row.paid_with,
    amount: Number(row.amount),
    reference_number: row.reference_number,
    received_at: row.reviewed_at,
    review_status: row.review_status,
    refund: row.refunds?.[0] ? { ...row.refunds[0], amount: Number(row.refunds[0].amount) } : null,
  }))
}

/** The earnings summary for venue dates from–to, inclusive (T10.6): raw JSON, parsed by useEarnings. */
export async function fetchEarnings(from: string, to: string) {
  return unwrap(await supabase.rpc('get_earnings', { p_from: from, p_to: to, p_venue_id: currentVenueId() }))
}

export type WalkInInput = {
  courtId: string
  start: string
  slots: number
  name: string
  phone: string
  method: Enums<'payment_method'>
  amount: number
  referenceNumber: string
}

export async function createWalkIn(input: WalkInInput) {
  const rows = unwrap(
    await supabase.rpc('create_walk_in', {
      p_court_id: input.courtId,
      p_start: input.start,
      p_slots: input.slots,
      p_name: input.name,
      p_phone: input.phone || undefined,
      p_method: input.method,
      p_amount: input.amount,
      p_reference_number: input.referenceNumber || undefined,
    }),
  )
  const row = rows[0]
  if (!row) throw new Error('The walk-in could not be recorded.')
  return { id: row.id, referenceCode: row.reference_code, courts: 1 }
}

/** A walk-in on several courts or separate times (T49.2): one booking per run, one amount split by the server. */
export type WalkInGroupInput = Omit<WalkInInput, 'courtId' | 'start' | 'slots'> & {
  items: { courtId: string; start: string; slots: number }[]
}

/** create_walk_in_group (T49.1): all or nothing. Returns the lead booking (the first row) and the number of courts. */
export async function createWalkInGroup(input: WalkInGroupInput) {
  const rows = unwrap(
    await supabase.rpc('create_walk_in_group', {
      p_items: input.items.map((i) => ({ court_id: i.courtId, start: i.start, slots: i.slots })),
      p_name: input.name,
      p_phone: input.phone || undefined,
      p_method: input.method,
      p_amount: input.amount,
      p_reference_number: input.referenceNumber || undefined,
    }),
  )
  const lead = rows[0]
  if (!lead) throw new Error('The walk-in could not be recorded.')
  return { id: lead.id, referenceCode: lead.reference_code, courts: new Set(rows.map((r) => r.court_id)).size }
}

// --- venue media (public `venue-media` bucket; admin-only writes via storage policies) ---------------

async function uploadVenueMedia(folder: string, image: Blob) {
  const path = newMediaPath(`${currentVenueId()}/${folder}`, image.type)
  // The path never changes contents, so it can be cached for a year (RESEARCH M6).
  const { error } = await supabase.storage
    .from(VENUE_MEDIA_BUCKET)
    .upload(path, image, { contentType: image.type, cacheControl: '31536000', upsert: false })
  if (error) throw new ApiError(storageErrorMessage(error))
  return path
}

/** remove() reports success without deleting when RLS hides the object, so check what came back. */
async function removeVenueMedia(path: string) {
  const { data, error } = await supabase.storage.from(VENUE_MEDIA_BUCKET).remove([path])
  if (error) throw new ApiError(storageErrorMessage(error))
  if (!data?.length) throw new ApiError(`The file ${path} was not deleted.`)
}

/**
 * Deletes a court that was never booked (delete_court refuses otherwise, hint `court_has_bookings`), then removes
 * every file under its media folder. The file cleanup is best effort: a leftover file is an orphan the RESEARCH M6
 * query lists, never a broken link, so it doesn't fail the delete.
 */
export async function deleteCourt(courtId: string) {
  unwrap(await supabase.rpc('delete_court', { p_court_id: courtId }))
  await removeMediaFolder(`${currentVenueId()}/courts/${courtId}`).catch(() => {})
}

async function removeMediaFolder(folder: string) {
  const { data: files, error } = await supabase.storage.from(VENUE_MEDIA_BUCKET).list(folder, { limit: 100 })
  if (error) throw new ApiError(storageErrorMessage(error))
  if (!files?.length) return
  const { error: removeError } = await supabase.storage.from(VENUE_MEDIA_BUCKET).remove(files.map((f) => `${folder}/${f.name}`))
  if (removeError) throw new ApiError(storageErrorMessage(removeError))
}

// --- court photos (T9.7; the old courts.photo_path column was dropped in T9.11) ------------------------------

/**
 * Uploads an already downscaled image and adds it to the court's gallery at `sortOrder` (the caller passes
 * one past the last photo). If the row can't be saved, the uploaded file is removed again.
 */
export async function addCourtPhoto(courtId: string, image: Blob, sortOrder: number): Promise<CourtPhotoRow> {
  const path = await uploadVenueMedia(`courts/${courtId}`, image)
  try {
    return unwrap(
      await supabase.from('court_photos').insert({ venue_id: currentVenueId(), court_id: courtId, path, sort_order: sortOrder })
        .select('id, path, sort_order').single(),
    )
  } catch (error) {
    await removeVenueMedia(path).catch(() => {})
    throw error
  }
}

/** Removes the row first, then the file (best effort): a row never points at a missing file (RESEARCH M6). */
export async function removeCourtPhoto(photo: Pick<CourtPhotoRow, 'id' | 'path'>) {
  unwrap(await supabase.from('court_photos').delete().eq('id', photo.id))
  await removeVenueMedia(photo.path).catch(() => {})
}

/** Stores the court's photos in this order; the first is the cover (reorder_court_photos, SPEC §6). */
export async function reorderCourtPhotos(courtId: string, ids: string[]) {
  unwrap(await supabase.rpc('reorder_court_photos', { p_court_id: courtId, p_ids: ids }))
}

async function updateBanner(values: Pick<VenueSettings, 'banner_path' | 'banner_alt'>) {
  return unwrap(await supabase.from('venue_settings').update(values).eq('venue_id', currentVenueId()).select().single())
}

/** `alt` must already be trimmed (a CHECK enforces it). */
export type BannerInput = { alt: string; image: Blob }

/** Sets the site banner: uploads the image (already downscaled) and replaces any old banner. */
export async function saveBanner(settings: Pick<VenueSettings, 'banner_path'>, { alt, image }: BannerInput) {
  return replaceStoredMedia({
    oldPath: settings.banner_path,
    upload: () => uploadVenueMedia('banner', image),
    save: (path) => updateBanner({ banner_path: path, banner_alt: alt }),
    remove: removeVenueMedia,
  })
}

export async function removeBanner(settings: Pick<VenueSettings, 'banner_path'>) {
  const clear = () => updateBanner({ banner_path: null, banner_alt: null })
  if (!settings.banner_path) return clear()
  return clearStoredMedia({ oldPath: settings.banner_path, save: clear, remove: removeVenueMedia })
}

async function updateLogo(logo_path: string | null) {
  return unwrap(await supabase.from('venue_settings').update({ logo_path }).eq('venue_id', currentVenueId()).select().single())
}

/** The image must already be cropped to a square (cropSquareImage). */
export type LogoInput = { image: Blob }

/** Sets the venue logo shown in the public header (T57.1) and on live stacks (T29.6): uploads under `{venue_id}/logo/` and replaces any old logo. */
export async function saveLogo(settings: Pick<VenueSettings, 'logo_path'>, { image }: LogoInput) {
  return replaceStoredMedia({
    oldPath: settings.logo_path,
    upload: () => uploadVenueMedia('logo', image),
    save: (path) => updateLogo(path),
    remove: removeVenueMedia,
  })
}

export async function removeLogo(settings: Pick<VenueSettings, 'logo_path'>) {
  const clear = () => updateLogo(null)
  if (!settings.logo_path) return clear()
  return clearStoredMedia({ oldPath: settings.logo_path, save: clear, remove: removeVenueMedia })
}

// --- Open play sessions (T9.11d; the RPCs check every rule) ---------------------

/** Creates a session (id null) or replaces one that hasn't started. Returns its id. */
export async function saveOpenPlay(id: string | null, input: OpenPlayInput): Promise<string> {
  const args = {
    p_court_ids: input.courtIds,
    p_start: input.start,
    p_end: input.end,
    p_title: input.title,
    p_details: input.details,
    p_links: input.links,
  }
  return id
    ? unwrap(await supabase.rpc('update_open_play', { p_id: id, ...args }))
    : unwrap(await supabase.rpc('create_open_play', args))
}

export async function deleteOpenPlay(id: string) {
  unwrap(await supabase.rpc('delete_open_play', { p_id: id }))
}

// --- Venue info (T9.11h; admin RLS on the tables, plus reorder_info_sections) --------

/** Saves every platform at once: a URL upserts, an empty one removes that platform's link. */
export async function saveSocialLinks(links: Record<SocialPlatform, string>) {
  const entries = Object.entries(links) as [SocialPlatform, string][]
  const venue_id = currentVenueId()
  const upserts = entries.filter(([, url]) => url).map(([platform, url]) => ({ venue_id, platform, url }))
  const removed = entries.filter(([, url]) => !url).map(([platform]) => platform)
  if (upserts.length) unwrap(await supabase.from('venue_social_links').upsert(upserts))
  if (removed.length) unwrap(await supabase.from('venue_social_links').delete().eq('venue_id', venue_id).in('platform', removed))
}

export type InfoSectionInput = { title: string; body: string }

/** Creates a section (it goes last) or updates one. */
export async function saveInfoSection(id: string | null, input: InfoSectionInput) {
  const query = id
    ? supabase.from('venue_info_sections').update(input).eq('id', id).select('id').single()
    : supabase.from('venue_info_sections').insert({ ...input, venue_id: currentVenueId() }).select('id').single()
  return unwrap(await query)
}

export async function deleteInfoSection(id: string) {
  unwrap(await supabase.from('venue_info_sections').delete().eq('id', id))
}

/** Stores every info section in this order (reorder_info_sections, T11.5a). */
export async function reorderInfoSections(ids: string[]) {
  unwrap(await supabase.rpc('reorder_info_sections', { p_ids: ids }))
}

// --- Rentals & Extras (T37.2; admin RLS on venue_extras, T37.1) -----------------------------------------------------

export type VenueExtra = Database['public']['Tables']['venue_extras']['Row']
export type VenueExtraInput = {
  name: string
  price: number
  price_unit: 'per_hour' | 'per_booking'
  /** How many exist at a time; null = no limit. */
  stock: number | null
  /** null = every sport. */
  sports: Enums<'sport'>[] | null
  active: boolean
}

/** Every extra of the current venue, on or off, in the admin's order. */
export async function fetchVenueExtras(): Promise<VenueExtra[]> {
  return unwrap(await supabase.from('venue_extras').select('*').eq('venue_id', currentVenueId())
    .order('sort_order').order('created_at').order('id'))
}

/** Creates an extra (it goes last) or updates one. A used extra's name and price stay copied on its bookings. */
export async function saveVenueExtra(id: string | null, input: VenueExtraInput) {
  if (id) return unwrap(await supabase.from('venue_extras').update(input).eq('id', id).select('id').single())
  const venue_id = currentVenueId()
  const { data: last } = await supabase.from('venue_extras').select('sort_order').eq('venue_id', venue_id)
    .order('sort_order', { ascending: false }).limit(1).maybeSingle()
  return unwrap(await supabase.from('venue_extras')
    .insert({ ...input, venue_id, sort_order: (last?.sort_order ?? -1) + 1 }).select('id').single())
}

/** Refused for an extra any booking used (hint extra_in_use, "Turn it off instead."). */
export async function deleteVenueExtra(id: string) {
  unwrap(await supabase.from('venue_extras').delete().eq('id', id))
}

/** Stores the extras in this order: sort_order 0, 1, 2… (no RPC: admins update their rows through RLS). */
export async function reorderVenueExtras(ids: string[]) {
  for (const [i, id] of ids.entries()) {
    unwrap(await supabase.from('venue_extras').update({ sort_order: i }).eq('id', id).select('id').single())
  }
}

/** Switches a built-in amenity on (a row) or off (no row). */
export async function setBuiltinAmenity(key: AmenityKey, on: boolean) {
  const venue_id = currentVenueId()
  unwrap(on
    ? await supabase.from('venue_amenities').insert({ venue_id, builtin_key: key })
    : await supabase.from('venue_amenities').delete().eq('venue_id', venue_id).eq('builtin_key', key))
}

export async function addCustomAmenity(name: string) {
  unwrap(await supabase.from('venue_amenities').insert({ venue_id: currentVenueId(), custom_name: name }))
}

export async function removeAmenity(id: string) {
  unwrap(await supabase.from('venue_amenities').delete().eq('id', id))
}

// --- payment accounts and their QR codes (T11.11; the public `payment-qr` bucket, admin-only writes) ---------------

export type PaymentAccountInput = { label: string; account_name: string; account_number: string }
/** What happens to an account's QR code on save. */
export type QrChange = { kind: 'keep' } | { kind: 'set'; image: Blob } | { kind: 'clear' }

async function uploadPaymentQr(image: Blob) {
  const path = `${currentVenueId()}/${crypto.randomUUID()}.png`
  const { error } = await supabase.storage
    .from(PAYMENT_QR_BUCKET)
    .upload(path, image, { contentType: 'image/png', cacheControl: '31536000', upsert: false })
  if (error) throw new ApiError(qrStorageMessage(error))
  return path
}

async function removePaymentQr(path: string) {
  const { data, error } = await supabase.storage.from(PAYMENT_QR_BUCKET).remove([path])
  if (error) throw new ApiError(qrStorageMessage(error))
  if (!data?.length) throw new ApiError(`The file ${path} was not deleted.`)
}

/**
 * Adds an account (it goes last) or updates one. A new QR is uploaded first and saved after; a replaced or cleared
 * one is removed after the row is saved (best effort), so a row never points at a missing image. `position` is never
 * sent: only reorder_payment_accounts sets it.
 */
export async function savePaymentAccount(existing: { id: string; qr_path: string | null } | null, input: PaymentAccountInput, qr: QrChange) {
  const insert = async (qr_path: string | null) =>
    unwrap(await supabase.from('venue_payment_accounts').insert({ ...input, qr_path, venue_id: currentVenueId() }).select('id').single())
  const update = async (patch: { qr_path?: string | null }) =>
    unwrap(await supabase.from('venue_payment_accounts').update({ ...input, ...patch }).eq('id', existing!.id).select('id').single())

  if (!existing) {
    if (qr.kind !== 'set') return insert(null)
    return replaceStoredMedia({ oldPath: null, upload: () => uploadPaymentQr(qr.image), save: insert, remove: removePaymentQr })
  }
  if (qr.kind === 'set') {
    return replaceStoredMedia({
      oldPath: existing.qr_path, upload: () => uploadPaymentQr(qr.image), save: (qr_path) => update({ qr_path }), remove: removePaymentQr,
    })
  }
  if (qr.kind === 'clear' && existing.qr_path) {
    return clearStoredMedia({ oldPath: existing.qr_path, save: () => update({ qr_path: null }), remove: removePaymentQr })
  }
  return update({})
}

/** Deletes the account, then its QR image (best effort: a leftover file is an orphan, never a broken link). */
export async function deletePaymentAccount(account: { id: string; qr_path: string | null }) {
  unwrap(await supabase.from('venue_payment_accounts').delete().eq('id', account.id))
  if (account.qr_path) await removePaymentQr(account.qr_path).catch(() => {})
}

/** Stores every account in this order (reorder_payment_accounts, T11.10). */
export async function reorderPaymentAccounts(ids: string[]) {
  unwrap(await supabase.rpc('reorder_payment_accounts', { p_ids: ids }))
}

/**
 * Booking changes for open admin tabs (T11.21): the private Realtime topic admin:bookings:{venueId} (T12.11), which
 * only that venue's admins can join (RLS on realtime.messages). onReconnect runs when the channel comes back after a drop, so lists are refetched
 * in case an event was missed. Returns the unsubscribe.
 */
export function subscribeToBookingChanges({ onChange, onReconnect }: { onChange: (change: BookingChange) => void; onReconnect: () => void }) {
  let dropped = false
  let channel: ReturnType<typeof supabase.channel> | null = null
  let closed = false
  // The private channel is authorized with the user's JWT, which Realtime must have before joining.
  void Promise.all([currentVenueId(), supabase.realtime.setAuth()]).then(([venueId]) => {
    if (closed) return
    channel = supabase
      .channel(`admin:bookings:${venueId}`, { config: { private: true } })
      .on('broadcast', { event: 'booking_changed' }, ({ payload }) => onChange(payload as BookingChange))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (dropped) onReconnect()
          dropped = false
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          dropped = true
        }
      })
  }).catch((e) => {
    // No venue or no Realtime auth: the admin lists still load and refetch, they just aren't live.
    console.error('Live booking changes are off', e)
  })
  return () => {
    closed = true
    if (channel) void supabase.removeChannel(channel)
  }
}

/** One line of the setup checklist of a draft venue (T14.7). The rules live in `venue_setup_status`. */
export type SetupItem = { key: string; label: string; required: boolean; done: boolean }
export type SetupStatus = { items: SetupItem[]; ready: boolean }

export async function fetchSetupStatus(): Promise<SetupStatus> {
  return unwrap(await supabase.rpc('venue_setup_status', { p_venue_id: currentVenueId() })) as unknown as SetupStatus
}

/** Moves the venue from draft to active; the database refuses until the required items exist. */
export async function publishVenue(): Promise<void> {
  unwrap(await supabase.rpc('publish_venue', { p_venue_id: currentVenueId() }))
}

/** The venue's statement (T14.11): this month's billing charges and its invoices, as venue_statement returns them. */
export type VenueStatement = {
  month: string
  fee_count: number
  fee_total: number
  adjustment_total: number
  total: number
  by_method: { method: string | null; paid_with: string | null; count: number; fee_total: number }[]
  lines: { charge_id: string; booking_id: string; reference_code: string; kind: string; amount: number; charged_at: string }[]
  invoices: { invoice_id: string; billing_month: string; status: string; total: number; sent_at: string | null; paid_at: string | null }[]
}

export async function fetchStatement(): Promise<VenueStatement> {
  return unwrap(await supabase.rpc('venue_statement', { p_venue_id: currentVenueId() })) as unknown as VenueStatement
}

// --- paged statement (T17.21) ---------------------------------------------------

export const STATEMENT_PAGE_SIZE = 25

export type StatementTotals = { fee_count: number; fee_total: number; adjustment_total: number; total: number }
export type DueInvoice = {
  invoice_id: string
  billing_month: string
  total: number
  sent_at: string
  due_at: string
  overdue: boolean
}
/** A month's full totals (never a page's), this month's accrual and the amount due: sent invoices only. */
export type StatementSummary = StatementTotals & {
  month: string
  by_method: VenueStatement['by_method']
  accrual: StatementTotals
  amount_due: { total: number; count: number; invoices: DueInvoice[] }
}
export type StatementCharge = VenueStatement['lines'][number] & { invoice_id: string | null }
export type StatementInvoice = {
  invoice_id: string
  billing_month: string
  status: string
  fee_total: number
  adjustment_total: number
  total: number
  sent_at: string | null
  due_at: string | null
  overdue: boolean
  paid_at: string | null
  paid_method: string | null
  paid_reference: string | null
}
export type StatementPage<T> = { total: number; rows: T[] }

type Functions = Database['public']['Functions']

function statementOffset(page: number): number {
  return (Math.max(1, Math.floor(page)) - 1) * STATEMENT_PAGE_SIZE
}

/** Blank filters go out as SQL null ("no filter"); the generated Args type omits null for defaulted arguments. */
function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed
}

/** `month` is the first day of a month (YYYY-MM-DD); none means the venue's current month. */
export async function fetchStatementSummary(month?: string | null): Promise<StatementSummary> {
  const args = { p_venue_id: currentVenueId(), p_month: blankToNull(month) }
  return unwrap(
    await supabase.rpc('statement_summary', args as Functions['statement_summary']['Args']),
  ) as unknown as StatementSummary
}

export async function fetchStatementCharges(input: {
  month?: string | null
  search?: string | null
  page: number
}): Promise<StatementPage<StatementCharge>> {
  const args = {
    p_venue_id: currentVenueId(),
    p_month: blankToNull(input.month),
    p_search: blankToNull(input.search),
    p_limit: STATEMENT_PAGE_SIZE,
    p_offset: statementOffset(input.page),
  }
  return unwrap(
    await supabase.rpc('statement_charges_page', args as Functions['statement_charges_page']['Args']),
  ) as unknown as StatementPage<StatementCharge>
}

export async function fetchStatementInvoices(input: { status?: string | null; page: number }): Promise<StatementPage<StatementInvoice>> {
  const args = {
    p_venue_id: currentVenueId(),
    p_status: blankToNull(input.status),
    p_limit: STATEMENT_PAGE_SIZE,
    p_offset: statementOffset(input.page),
  }
  return unwrap(
    await supabase.rpc('statement_invoices_page', args as Functions['statement_invoices_page']['Args']),
  ) as unknown as StatementPage<StatementInvoice>
}

/**
 * One sent or paid invoice's PDF from the invoice-pdf function (T26.4's `pdf` action as the venue admin; drafts are
 * refused with `forbidden`). A refusal becomes ApiError(message, status, code) from the function's JSON body.
 */
export async function fetchStatementInvoicePdf(invoiceId: string): Promise<Blob> {
  const fallback = "We couldn't open the invoice PDF."
  const { data, error } = await supabase.functions.invoke('invoice-pdf', { body: { invoice_id: invoiceId, action: 'pdf' } })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const response = error.context as Response
      const parsed = (await response.json().catch(() => null)) as { code?: string; message?: string } | null
      throw new ApiError(parsed?.message ?? fallback, String(response.status), parsed?.code)
    }
    throw new ApiError('Could not reach the server. Please check your connection and try again.')
  }
  if (!(data instanceof Blob)) throw new ApiError(fallback)
  return data
}

// --- weekly hours and rates (T17.15) -------------------------------------------

export type SchedulePeriod = { day_of_week: number; start_minute: number; end_minute: number }
export type ScheduleRate = { day_of_week: number; start_hour: number; price: number }
export type ScheduleCourt = {
  court_id: string
  schedule_mode: 'inherit' | 'custom'
  schedule_revision: number
  periods: SchedulePeriod[]
  rates: ScheduleRate[]
}
export type ScheduleData = {
  venue_id: string
  schedule_revision: number
  venue_periods: SchedulePeriod[]
  courts: ScheduleCourt[]
}
export type ScheduleChanges = {
  venue_periods?: SchedulePeriod[]
  courts?: { court_id: string; schedule_mode: 'inherit' | 'custom'; periods?: SchedulePeriod[] }[]
  rate_changes?: { court_id: string; day_of_week: number; start_hour: number; price: number | null }[]
}

export async function fetchSchedule() {
  return unwrap(await supabase.rpc('get_schedule', { p_venue_id: currentVenueId() })) as unknown as ScheduleData
}

/** One atomic, revision-checked save of every pending change (`schedule_conflict` when the revision is stale). */
export async function saveSchedule(expectedRevision: number, changes: ScheduleChanges) {
  return unwrap(
    await supabase.rpc('save_schedule', {
      p_venue_id: currentVenueId(),
      p_expected_revision: expectedRevision,
      p_changes: changes as unknown as Json,
    }),
  )
}

// --- schedule impact preview (T17.16) ------------------------------------------

export type ScheduleDraft = {
  venue_periods: SchedulePeriod[]
  courts: { court_id: string; schedule_mode: 'inherit' | 'custom'; periods: SchedulePeriod[] }[]
}
export type ScheduleImpact = {
  from: string
  to: string
  bookings: { total: number; items: { booking_id: string; court_id: string; starts_at: string; ends_at: string; status: string }[] }
  open_play: { total: number; items: { session_id: string; court_id: string; title: string; starts_at: string; ends_at: string }[] }
}

/** Read-only: reservations that would sit outside the draft's hours. Informative only; the save RPC stays the authority. */
export async function previewScheduleImpact(draft: ScheduleDraft, from: string, to: string, limit = 25, offset = 0) {
  return unwrap(
    await supabase.rpc('preview_schedule_impact', {
      p_venue_id: currentVenueId(),
      p_draft: draft as unknown as Json,
      p_from: from,
      p_to: to,
      p_limit: limit,
      p_offset: offset,
    }),
  ) as unknown as ScheduleImpact
}

// --- closures (T17.33) ----------------------------------------------------------

export type ClosureBooking = { id: string; reference_code: string; court_name: string; slot_start: string; slot_end: string; guest_name: string | null }
export type ClosureSession = { id: string; title: string; starts_at: string; ends_at: string }

/**
 * Live bookings and open play sessions inside a closure's time, for one court or all (null). A closure only warns about
 * them: they stay booked.
 */
export async function fetchClosureConflicts(startIso: string, endIso: string, courtId: string | null): Promise<{ bookings: ClosureBooking[]; sessions: ClosureSession[] }> {
  const range = `[${startIso},${endIso})`
  let bookings = supabase
    .from('bookings')
    .select('id, reference_code, during, guest_name, courts(name)')
    .eq('venue_id', currentVenueId())
    .in('status', ['pending_payment', 'payment_submitted', 'confirmed'])
    .overlaps('during', range)
    .order('during')
    .limit(ADMIN_LIST_LIMIT)
  if (courtId) bookings = bookings.eq('court_id', courtId)
  let sessions = supabase
    .from('open_play_courts')
    .select('session_id, open_play_sessions(id, title, starts_at, ends_at)')
    .eq('venue_id', currentVenueId())
    .overlaps('during', range)
    .limit(ADMIN_LIST_LIMIT)
  if (courtId) sessions = sessions.eq('court_id', courtId)
  const [bookingRows, sessionRows] = await Promise.all([bookings, sessions])
  const seen = new Map<string, ClosureSession>()
  for (const row of unwrap(sessionRows)) {
    const s = row.open_play_sessions
    if (s && !seen.has(s.id)) seen.set(s.id, { id: s.id, title: s.title, starts_at: s.starts_at, ends_at: s.ends_at })
  }
  return {
    bookings: unwrap(bookingRows).map((row) => {
      const { start, end } = parseTstzRange(row.during)
      return { id: row.id, reference_code: row.reference_code, court_name: row.courts?.name ?? 'Court', slot_start: start, slot_end: end, guest_name: row.guest_name }
    }),
    sessions: [...seen.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
  }
}

// --- Live stacks (T29.7; PLATFORM.md §4) -------------------------------------------

/** Creates (or takes over) the live stack for an open play session. The secret is returned once and never stored here. */
export async function createVenueLiveStack(sessionId: string): Promise<{ code: string; secret: string }> {
  const result = unwrap(await supabase.rpc('create_venue_live_stack', { p_open_play_session_id: sessionId }))
  const { code, secret } = (result ?? {}) as { code?: unknown; secret?: unknown }
  if (typeof code !== 'string' || typeof secret !== 'string') throw new Error('The stack could not be started. Try again.')
  return { code, secret }
}
