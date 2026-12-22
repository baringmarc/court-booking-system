import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { ApiError, unwrap } from '../../lib/queryClient'
import { parseTstzRange } from '../../lib/time'
import { currentVenue, currentVenueId } from '../../lib/currentVenue'
import type { Database, Enums, Json, Tables } from '../../lib/database.types'
import type { Slot, SlotStatus } from './selection'
import type { BookingStatus } from './status'
import { parsePlayerRefund, type PlayerRefund } from './refund'

export type { Slot } from './selection'

export type PaymentMethod = Enums<'payment_method'>
export type PaymentReviewStatus = Enums<'payment_review_status'>

/** One proof attempt as shown to the booking's owner or guest (never the file path). */
export type PaymentAttempt = {
  id: string
  method: PaymentMethod
  amount: number
  reference_number: string | null
  submitted_at: string
  review_status: PaymentReviewStatus
  reviewed_at: string | null
  review_note: string | null
  /** The payment account's label when paid with one (T11.27). */
  paid_with?: string | null
}

/** The `booking_extras` copy the owner and staff read through RLS (T37.5). */
export const EXTRA_FIELDS = 'name, quantity, price, price_unit, amount, created_at'
const PAYMENT_FIELDS = 'id, method, paid_with, amount, reference_number, submitted_at, review_status, reviewed_at, review_note'

function toPaymentAttempts(value: unknown): PaymentAttempt[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
    .map((p) => ({
      id: String(p.id),
      method: p.method as PaymentMethod,
      paid_with: (p.paid_with as string | null) ?? null,
      amount: Number(p.amount),
      reference_number: (p.reference_number as string | null) ?? null,
      submitted_at: String(p.submitted_at),
      review_status: p.review_status as PaymentReviewStatus,
      reviewed_at: (p.reviewed_at as string | null) ?? null,
      review_note: (p.review_note as string | null) ?? null,
    }))
    .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
}

/** A booking created for the hours staff moved after a split (T10.9). It has its own reference but no payment. */
export type BookingContinuation = {
  reference_code: string
  court_name: string
  slot_start: string
  slot_end: string
  status: BookingStatus
}

/** One staff reschedule: the part that moved, where it went and why (booking_changes). */
export type BookingChange = {
  old_court_name: string
  old_start: string
  old_end: string
  new_court_name: string
  new_start: string
  new_end: string
  /** The reference of the booking created for the moved hours; null when the whole booking moved. */
  continuation_reference: string | null
  reason: string
  changed_at: string
}

/** One extra reserved with a checkout (T37.1's `booking_extras` copy), as the booking page and the admin panels list it. */
export type BookingExtra = { name: string; quantity: number; price: number; price_unit: 'per_hour' | 'per_booking'; amount: number }

/**
 * Extras from get_guest_booking's jsonb or embedded `booking_extras` rows (T37.5): the five fields as numbers, ordered
 * by when they were added, then name, when the rows carry `created_at` (the guest read is already in that order).
 */
export function toBookingExtras(value: unknown): BookingExtra[] {
  const rows = records(value)
  const ordered = rows.every((e) => typeof e.created_at === 'string')
    ? [...rows].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.name).localeCompare(String(b.name)))
    : rows
  return ordered.map((e) => ({
      name: String(e.name),
      quantity: Number(e.quantity),
      price: Number(e.price),
      price_unit: e.price_unit === 'per_booking' ? 'per_booking' : 'per_hour',
      amount: Number(e.amount),
  }))
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null) : []
}

function toContinuations(value: unknown): BookingContinuation[] {
  return records(value).map((m) => ({
    reference_code: String(m.reference_code),
    court_name: String(m.court_name),
    slot_start: String(m.slot_start),
    slot_end: String(m.slot_end),
    status: m.status as BookingStatus,
  }))
}

function toChanges(value: unknown): BookingChange[] {
  return records(value)
    .map((c) => ({
      old_court_name: String(c.old_court_name),
      old_start: String(c.old_start),
      old_end: String(c.old_end),
      new_court_name: String(c.new_court_name),
      new_start: String(c.new_start),
      new_end: String(c.new_end),
      continuation_reference: (c.continuation_reference as string | null) ?? null,
      reason: String(c.reason),
      changed_at: String(c.changed_at),
    }))
    .sort((a, b) => a.changed_at.localeCompare(b.changed_at))
}

/** Free slots on one operating date for one sport (T57.2); 0 on a full or closed day. */
export type FreeSlotCount = Database['public']['Functions']['get_free_slot_counts']['Returns'][number]

/** The free slots of each sport on 1 to 10 dates, both ends included ("YYYY-MM-DD"). It counts what fetchAvailability calls free. */
export async function fetchFreeSlotCounts(from: string, to: string): Promise<FreeSlotCount[]> {
  return unwrap(await supabase.rpc('get_free_slot_counts', { p_from: from, p_to: to, p_venue_slug: currentVenue().slug }))
}

const SLOT_STATUSES = new Set<string>(['free', 'booked', 'blackout', 'open_play', 'past'])

/** One row per active court × slot on a venue-local date ("YYYY-MM-DD"). Empty for closed or out-of-window days. */
export async function fetchAvailability(date: string): Promise<Slot[]> {
  const rows = unwrap(
    await supabase.rpc('get_availability', { p_date: date, p_venue_slug: currentVenue().slug }),
  )
  return rows.map((r) => ({
    court_id: r.court_id,
    slot_start: r.slot_start,
    slot_end: r.slot_end,
    price: Number(r.price),
    // Unknown statuses are treated as unavailable rather than bookable.
    status: (SLOT_STATUSES.has(r.status) ? r.status : 'booked') as SlotStatus,
    // The generated type says string, but it's null on every slot that isn't booked (T9.8).
    booker_first_name: r.booker_first_name || null,
    open_play_session_id: r.open_play_session_id || null,
    // Also typed string, but null on free and past slots (T10.4).
    block_key: r.block_key || null,
    // Typed string, but null on slots without a promo (T19.1).
    promo_label: r.promo_label || null,
  }))
}

export type NewBooking = {
  courtId: string
  start: string
  slots: number
  /** Guests: required. Logged-in players: optional overrides of their profile name/phone. */
  contact?: { name?: string; email?: string; phone?: string }
  /** The player ticked the venue's waiver (T11.19); create_booking refuses without it when the venue has one. */
  waiverAccepted?: boolean
  /** The reference code a "Same time next week" link carries (T30.4); the server ignores an unknown one. */
  rebookOfReference?: string
  /** Extras the player added (T37.3): ids and quantities only; the server prices them. */
  extras?: ChosenExtra[]
}

/** An extra a venue offers at checkout (T37.1). */
export type VenueExtra = Tables<'venue_extras'>
export type ChosenExtra = { extraId: string; quantity: number }

/** The current venue's extras players can add, in the admin's order (anon reads only active rows; T37.1 RLS). */
export async function fetchPublicExtras(): Promise<VenueExtra[]> {
  return unwrap(await supabase.from('venue_extras').select('*').eq('venue_id', currentVenueId()).eq('active', true)
    .order('sort_order').order('created_at').order('id'))
}

/** `{ p_extras }` for the booking RPCs, or nothing at all, so a checkout without extras calls them exactly as before. */
const extrasArg = (extras: ChosenExtra[] | undefined) =>
  extras && extras.length > 0 ? { p_extras: extras.map((e) => ({ extra_id: e.extraId, quantity: e.quantity })) } : {}

export type CreatedBooking = { id: string; referenceCode: string; guestToken: string | null }

/** Plotline's current booking fee, added to every new online booking (T11.12). The server snapshots it on insert. */
export async function fetchPlatformFee(): Promise<number> {
  const row = unwrap(await supabase.from('platform_pricing').select('booking_fee').maybeSingle())
  return Number(row?.booking_fee ?? 0)
}

/** The price is never sent: the server computes it (SPEC §5.4). */
export async function createBooking({ courtId, start, slots, contact, waiverAccepted, rebookOfReference, extras }: NewBooking): Promise<CreatedBooking> {
  const rows = unwrap(
    await supabase.rpc('create_booking', {
      p_court_id: courtId,
      p_start: start,
      p_slots: slots,
      p_guest_name: contact?.name,
      p_guest_email: contact?.email,
      p_guest_phone: contact?.phone,
      p_waiver_accepted: waiverAccepted ?? false,
      p_rebook_of_reference: rebookOfReference || undefined,
      ...extrasArg(extras),
    }),
  )
  const row = rows[0]
  if (!row) throw new Error('The booking could not be created. Please try again.')
  // The generated type says string, but players get null: guest tokens are for guests only.
  return { id: row.id, referenceCode: row.reference_code, guestToken: (row.guest_token as string | null) ?? null }
}

export type NewBookingGroup = {
  /** Each item is one booking: a court and a run of `slots` hours from `start` (T33.3). */
  items: { courtId: string; start: string; slots: number }[]
  /** Guests: required. Logged-in players: optional overrides of their profile name/phone. */
  contact?: { name?: string; email?: string; phone?: string }
  waiverAccepted?: boolean
  /** One extras list for the whole checkout (T37.3); the server puts it on the lead. */
  extras?: ChosenExtra[]
}

export type CreatedBookingGroup = {
  groupId: string
  /** Lead first: it carries the booking fee and the emails (T33.1). */
  bookings: { id: string; referenceCode: string; courtId: string }[]
  guestToken: string | null
}

/** One checkout of several bookings (T33.1's create_booking_group): all or none. Prices come from the server. */
export async function createBookingGroup({ items, contact, waiverAccepted, extras }: NewBookingGroup): Promise<CreatedBookingGroup> {
  const rows = unwrap(
    await supabase.rpc('create_booking_group', {
      p_items: items.map((i) => ({ court_id: i.courtId, start: i.start, slots: i.slots })),
      p_guest_name: contact?.name,
      p_guest_email: contact?.email,
      p_guest_phone: contact?.phone,
      p_waiver_accepted: waiverAccepted ?? false,
      ...extrasArg(extras),
    }),
  )
  if (!rows || rows.length === 0) throw new Error('The booking could not be created. Please try again.')
  return {
    groupId: rows[0].booking_group_id,
    bookings: rows.map((r) => ({ id: r.id, referenceCode: r.reference_code, courtId: r.court_id })),
    // Typed string, but null for a signed-in player (as create_booking).
    guestToken: (rows[0].guest_token as string | null) ?? null,
  }
}

/** What the booking page shows, whether it was loaded by a guest token or by the owner through RLS. */
export type BookingDetail = {
  id: string
  reference_code: string
  court_id: string
  court_name: string
  sport: Enums<'sport'> | null
  slot_start: string
  slot_end: string
  status: BookingStatus
  /** The court price. */
  total_amount: number
  /** Plotline's booking fee (T11.12), 0 for walk-ins, moved parts and bookings made before the fee. */
  booking_fee: number
  /** What the player pays: the court price plus the fee. */
  amount_due: number
  /** The waiver the player accepted at checkout, and when (T11.19); null when none was asked. */
  waiver_text: string | null
  waiver_accepted_at: string | null
  expires_at: string | null
  rejection_count: number
  guest_name: string
  guest_email: string | null
  created_at: string
  payments: PaymentAttempt[]
  cancelled_at: string | null
  cancel_reason: string | null
  /** True when staff cancelled it (stored at cancel time). */
  cancelled_by_venue: boolean
  /** The owning account. Null for guest bookings, and on the guest path (get_guest_booking doesn't return it). */
  user_id: string | null
  /** For a moved continuation: the reference of the booking it was split from (the root). */
  parent_reference_code: string | null
  /** The booking's moved parts, oldest first. */
  continuations: BookingContinuation[]
  /** Every reschedule of this booking, its continuations included, oldest first. */
  changes: BookingChange[]
  /** The booking's latest refund record (T30.5), player fields only; null when there is none. */
  refund: PlayerRefund | null
  /** The whole checkout when the booking is one court of a booking group (M33, T33.4); absent or null otherwise. */
  group?: BookingGroup | null
  /** The checkout's extras (T37.5): on its one booking or its group's lead; 0 and [] otherwise. */
  extras_amount?: number
  extras?: BookingExtra[]
}

/** One court of a booking group as the booking page lists it. */
export type BookingGroupCourt = {
  reference_code: string
  /** Null on the guest path (get_guest_booking doesn't return it). */
  court_id: string | null
  court_name: string
  sport: Enums<'sport'> | null
  slot_start: string
  slot_end: string
  status: BookingStatus
  total_amount: number
  booking_fee: number
  amount_due: number
  refund: PlayerRefund | null
}

/** Every court of one checkout (T33.1's booking group), by start then court name, cancelled ones too, with the sums. */
export type BookingGroup = {
  id: string
  /** The fee carrier and the email recipient (its reference was the payment note until T54.1). */
  lead_reference_code: string
  total_amount: number
  booking_fee: number
  amount_due: number
  bookings: BookingGroupCourt[]
  /** The checkout's extras, listed once (T37.5). */
  extras_amount?: number
  extras?: BookingExtra[]
}

function toBookingGroup(value: unknown): BookingGroup | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const g = value as Record<string, unknown>
  return {
    id: String(g.id),
    lead_reference_code: String(g.lead_reference_code),
    total_amount: Number(g.total_amount),
    booking_fee: Number(g.booking_fee),
    amount_due: Number(g.amount_due),
    extras_amount: Number(g.extras_amount ?? 0),
    extras: toBookingExtras(g.extras),
    bookings: records(g.bookings).map((b) => ({
      reference_code: String(b.reference_code),
      court_id: null,
      court_name: String(b.court_name),
      sport: (b.sport as Enums<'sport'> | null) ?? null,
      slot_start: String(b.slot_start),
      slot_end: String(b.slot_end),
      status: b.status as BookingStatus,
      total_amount: Number(b.total_amount),
      booking_fee: Number(b.booking_fee),
      amount_due: Number(b.amount_due),
      refund: parsePlayerRefund(b.refund as Json | null),
    })),
  }
}

const notFound = () =>
  new ApiError('Booking not found. Check that you opened the full link from your confirmation.', 'P0001', 'not_found')

export async function fetchGuestBooking(referenceCode: string, token: string): Promise<BookingDetail> {
  const rows = unwrap(await supabase.rpc('get_guest_booking', { p_reference_code: referenceCode, p_token: token }))
  const row = rows[0]
  if (!row) throw notFound()
  return {
    id: row.id,
    reference_code: row.reference_code,
    court_id: row.court_id,
    court_name: row.court_name,
    sport: row.sport,
    slot_start: row.slot_start,
    slot_end: row.slot_end,
    status: row.status,
    total_amount: Number(row.total_amount),
    booking_fee: Number(row.booking_fee),
    amount_due: Number(row.amount_due),
    waiver_text: row.waiver_text,
    waiver_accepted_at: row.waiver_accepted_at,
    expires_at: row.expires_at,
    rejection_count: row.rejection_count,
    guest_name: row.guest_name,
    guest_email: row.guest_email,
    created_at: row.created_at,
    payments: toPaymentAttempts(row.payments),
    cancelled_at: row.cancelled_at,
    cancel_reason: row.cancel_reason,
    cancelled_by_venue: row.cancelled_by_venue,
    user_id: null,
    parent_reference_code: row.parent_reference_code || null,
    continuations: toContinuations(row.continuations),
    changes: toChanges(row.changes),
    refund: parsePlayerRefund(row.refund),
    group: toBookingGroup(row.booking_group),
    extras_amount: Number(row.extras_amount ?? 0),
    extras: toBookingExtras(row.extras),
  }
}

/** Owners and admins read their bookings through RLS. */
export async function fetchOwnBooking(referenceCode: string): Promise<BookingDetail> {
  const row = unwrap(
    await supabase
      .from('bookings')
      .select(`id, reference_code, court_id, user_id, during, status, total_amount, booking_fee, amount_due, waiver_text, waiver_accepted_at, expires_at, rejection_count, guest_name, guest_email, created_at, cancelled_at, cancel_reason, cancelled_by_venue, parent_booking_id, booking_group_id, extras_amount, booking_extras(${EXTRA_FIELDS}), courts(name, sport), payments(${PAYMENT_FIELDS})`)
      .eq('reference_code', referenceCode.trim().toUpperCase())
      .maybeSingle(),
  )
  if (!row) throw notFound()
  const { start, end } = parseTstzRange(row.during)
  const [{ parentReference, continuations, changes }, refund] = await Promise.all([
    fetchOwnMoves(row.id, row.parent_booking_id),
    fetchOwnRefund(row.id),
  ])
  const group = row.booking_group_id ? await fetchOwnGroup(row.booking_group_id, row.id, refund) : null
  return {
    id: row.id,
    reference_code: row.reference_code,
    court_id: row.court_id,
    // Archived courts are hidden from players by RLS, so the join can be empty.
    court_name: row.courts?.name ?? 'Court',
    sport: row.courts?.sport ?? null,
    slot_start: start,
    slot_end: end,
    status: row.status,
    total_amount: Number(row.total_amount),
    booking_fee: Number(row.booking_fee),
    amount_due: Number(row.amount_due),
    waiver_text: row.waiver_text,
    waiver_accepted_at: row.waiver_accepted_at,
    expires_at: row.expires_at,
    rejection_count: row.rejection_count,
    guest_name: row.guest_name,
    guest_email: row.guest_email,
    created_at: row.created_at,
    payments: toPaymentAttempts(row.payments),
    cancelled_at: row.cancelled_at,
    cancel_reason: row.cancel_reason,
    cancelled_by_venue: row.cancelled_by_venue,
    user_id: row.user_id,
    parent_reference_code: parentReference,
    continuations,
    changes,
    refund,
    group,
    extras_amount: Number(row.extras_amount ?? 0),
    extras: toBookingExtras(row.booking_extras),
  }
}

const fetchOwnRefund = (bookingId: string) =>
  supabase.rpc('get_own_booking_refund', { p_booking_id: bookingId }).then((res) => parsePlayerRefund(unwrap(res)))

/**
 * The owner's or staff's view of a booking's group, read through RLS (T33.4): every court, each court's refund, and the
 * lead from booking_groups when readable (venue admins), else the earliest-starting court (then the smaller court id).
 */
async function fetchOwnGroup(groupId: string, ownId: string, ownRefund: PlayerRefund | null): Promise<BookingGroup> {
  const [rows, lead] = await Promise.all([
    supabase
      .from('bookings')
      .select(`id, reference_code, court_id, during, status, total_amount, booking_fee, amount_due, extras_amount, booking_extras(${EXTRA_FIELDS}), courts(name, sport)`)
      .eq('booking_group_id', groupId)
      .order('during')
      .then((res) => unwrap(res)),
    supabase.from('booking_groups').select('lead_booking_id').eq('id', groupId).maybeSingle().then((res) => unwrap(res)),
  ])
  const courts = rows
    .map((r) => ({ row: r, ...parseTstzRange(r.during) }))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.row.court_id.localeCompare(b.row.court_id))
  const refunds = await Promise.all(courts.map((c) => (c.row.id === ownId ? ownRefund : fetchOwnRefund(c.row.id))))
  const bookings: BookingGroupCourt[] = courts.map(({ row: r, start, end }, i) => ({
    reference_code: r.reference_code,
    court_id: r.court_id,
    court_name: r.courts?.name ?? 'Court',
    sport: r.courts?.sport ?? null,
    slot_start: start,
    slot_end: end,
    status: r.status,
    total_amount: Number(r.total_amount),
    booking_fee: Number(r.booking_fee),
    amount_due: Number(r.amount_due),
    refund: refunds[i],
  }))
  const leadReference = courts.find((c) => c.row.id === lead?.lead_booking_id)?.row.reference_code ?? bookings[0]?.reference_code ?? ''
  const sum = (key: 'total_amount' | 'booking_fee' | 'amount_due') => bookings.reduce((total, b) => total + b[key], 0)
  return {
    id: groupId,
    lead_reference_code: leadReference,
    total_amount: sum('total_amount'),
    booking_fee: sum('booking_fee'),
    amount_due: sum('amount_due'),
    // The extras sit on the lead; summing every court's keeps the total right whichever row carries them.
    extras_amount: courts.reduce((total, c) => total + Number(c.row.extras_amount ?? 0), 0),
    extras: toBookingExtras(courts.flatMap((c) => c.row.booking_extras ?? [])),
    bookings,
  }
}

/**
 * What get_guest_booking returns as `continuations` and `changes`, read through RLS for an owner or admin: the
 * booking's moved parts, and every change to it or to them (RESEARCH M10 "Rescheduling").
 */
async function fetchOwnMoves(
  bookingId: string,
  parentId: string | null,
): Promise<{ parentReference: string | null; continuations: BookingContinuation[]; changes: BookingChange[] }> {
  // The parent's reference and the moved parts don't depend on each other, so they're read together.
  const [parent, parts] = await Promise.all([
    parentId ? supabase.from('bookings').select('reference_code').eq('id', parentId).maybeSingle() : null,
    supabase
      .from('bookings')
      .select('id, reference_code, during, status, courts(name)')
      .eq('parent_booking_id', bookingId)
      .order('during'),
  ]).then(([p, m]) => [p ? unwrap(p) : null, unwrap(m)] as const)
  const ids = [bookingId, ...parts.map((p) => p.id)]
  const rows = unwrap(
    await supabase
      .from('booking_changes')
      .select('old_during, new_during, reason, changed_at, old_court:courts!booking_changes_old_court_id_fkey(name), new_court:courts!booking_changes_new_court_id_fkey(name), continuation:bookings!booking_changes_continuation_id_fkey(reference_code)')
      .or(`booking_id.in.(${ids.join(',')}),continuation_id.eq.${bookingId}`)
      .order('changed_at'),
  )
  return {
    parentReference: parent?.reference_code ?? null,
    continuations: parts.map((p) => {
      const { start, end } = parseTstzRange(p.during)
      return { reference_code: p.reference_code, court_name: p.courts?.name ?? 'Court', slot_start: start, slot_end: end, status: p.status }
    }),
    changes: rows.map((c) => {
      const old = parseTstzRange(c.old_during)
      const next = parseTstzRange(c.new_during)
      return {
        old_court_name: c.old_court?.name ?? 'Court',
        old_start: old.start,
        old_end: old.end,
        new_court_name: c.new_court?.name ?? 'Court',
        new_start: next.start,
        new_end: next.end,
        continuation_reference: c.continuation?.reference_code ?? null,
        reason: c.reason,
        changed_at: c.changed_at,
      }
    }),
  }
}

export type Cancellation = {
  bookingId: string
  referenceCode: string
  /** Guests cancel with their link's token; signed-in owners by their session. */
  token: string | null
  reason: string
}

/** cancel_booking (SPEC §4). The guest path never grants admin rights, so owners without a token use the id. */
export async function cancelBooking(input: Cancellation): Promise<void> {
  const reason = input.reason.trim() || undefined
  const args = input.token !== null
    ? { p_reference_code: input.referenceCode, p_token: input.token, p_reason: reason }
    : { p_booking_id: input.bookingId, p_reason: reason }
  unwrap(await supabase.rpc('cancel_booking', args))
}

export type ProofSubmission = {
  referenceCode: string
  /** Guests only; signed-in owners are identified by their session. */
  token: string | null
  /** Exactly one of method and accountId is set. */
  method?: Exclude<PaymentMethod, 'cash'>
  accountId?: string
  amount: number
  file: File
}

/** Sends the proof to the submit-payment-proof Edge Function (multipart). Errors come back as ApiError with a hint code. */
export async function submitPaymentProof(input: ProofSubmission): Promise<void> {
  const form = new FormData()
  form.append('reference_code', input.referenceCode)
  if (input.token) form.append('token', input.token)
  if (input.accountId) form.append('account_id', input.accountId)
  else if (input.method) form.append('method', input.method)
  form.append('amount', String(input.amount))
  form.append('file', input.file)

  const { error } = await supabase.functions.invoke('submit-payment-proof', { body: form })
  if (error) throw await functionError(error, 'The proof could not be submitted.')
}

/**
 * Asks for the guest's booking email with their private link (SPEC §8). The token goes in the request body, like proof
 * uploads, never in a URL. A failure is harmless: the email is still sent later, without the link.
 */
export async function requestGuestLinkEmail(input: { referenceCode: string; token: string }): Promise<void> {
  const { error } = await supabase.functions.invoke('email-guest-link', {
    body: { reference_code: input.referenceCode, token: input.token },
  })
  if (error) throw await functionError(error, "We couldn't send the booking email.")
}

/** Edge Function errors come back as `{ code, message }`; turn them into ApiError with the code as hint. */
async function functionError(error: unknown, fallback: string) {
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response
    const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null
    return new ApiError(body?.message ?? fallback, String(response.status), body?.code)
  }
  return new ApiError('Could not reach the server. Please check your connection and try again.')
}

/**
 * Starts (or resumes) a PayMongo test-mode checkout through the create-paymongo-checkout Edge Function and returns
 * the hosted checkout URL. The amount is the stored total; guests send their token, owners rely on their session.
 */
export async function startPaymongoCheckout(input: { referenceCode: string; token: string | null }): Promise<string> {
  const { data, error } = await supabase.functions.invoke('create-paymongo-checkout', {
    body: { reference_code: input.referenceCode, ...(input.token ? { token: input.token } : {}) },
  })
  if (error) throw await functionError(error, "We couldn't start the online payment.")
  const url = (data as { checkout_url?: unknown } | null)?.checkout_url
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new ApiError("We couldn't start the online payment.")
  return url
}
