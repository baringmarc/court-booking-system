// Pure logic for the admin dashboard and walk-in form.
import type { Slot } from '../booking/selection'
import { hourOnDate, spansLabel } from '../catalog/hours'
import type { DisplayStatus } from '../booking/status'
import { formatHour } from '../../lib/format'
import { addDays, formatInZone, todayInZone } from '../../lib/time'
import { filtersToParams } from './bookingFilters'

/**
 * One operating day's bookings from the calendar-date lists fetched for it (T9.10): each booking once (one that
 * crosses midnight comes back in both lists), only those starting within the day's open hours, by start time.
 */
export function operatingDayBookings<T extends { id: string; slot_start: string }>(
  lists: T[][], open: { start: string; end: string } | null,
): T[] {
  const byId = new Map<string, T>()
  for (const list of lists) for (const b of list) byId.set(b.id, b)
  const inDay = (start: string) => !open || (Date.parse(start) >= Date.parse(open.start) && Date.parse(start) < Date.parse(open.end))
  return [...byId.values()].filter((b) => inDay(b.slot_start)).sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
}

/**
 * Walk-ins may start in the slot that is in progress (SPEC §5.8). Availability reports a started slot as `past`
 * only when it is free (booked/blackout win once a slot has started), so `past` + not ended = free right now.
 */
export function isWalkInStartable(slot: Slot, now: Date) {
  return slot.status === 'free' || (slot.status === 'past' && Date.parse(slot.slot_end) > now.getTime())
}

/** How many consecutive slots a walk-in starting at `startIndex` can take (all startable and back to back). */
export function maxWalkInSlots(courtSlots: Slot[], startIndex: number, now: Date) {
  let count = 0
  for (let i = startIndex; i < courtSlots.length; i++) {
    const slot = courtSlots[i]
    const contiguous = i === startIndex || Date.parse(courtSlots[i - 1].slot_end) === Date.parse(slot.slot_start) && (!courtSlots[i - 1].period_end || Date.parse(slot.slot_start) < Date.parse(courtSlots[i - 1].period_end!))
    if (!contiguous || !isWalkInStartable(slot, now)) break
    count++
  }
  return count
}

/**
 * Today's open hours across every court ("Open 6 AM – 10 PM", "Open 6 AM – 12 PM, 2 PM – 10 PM", "Closed today"),
 * from `get_staff_schedule`'s periods: one per court and period, so overlapping or touching ones are merged.
 */
export function todayHoursLabel(periods: { period_start: string; period_end: string }[], timeZone: string, operatingDate: string): string {
  if (periods.length === 0) return 'Closed today'
  const midnight = Date.parse(hourOnDate(operatingDate, 0, timeZone))
  const spans = periods
    .map((p) => ({ open: (Date.parse(p.period_start) - midnight) / 3_600_000, end: (Date.parse(p.period_end) - midnight) / 3_600_000 }))
    .sort((a, b) => a.open - b.open)
  const merged: { open: number; end: number }[] = []
  for (const span of spans) {
    const last = merged.at(-1)
    if (last && span.open <= last.end) last.end = Math.max(last.end, span.end)
    else merged.push({ ...span })
  }
  const text = spansLabel(merged)
  return text === 'Open 24 hours' ? text : `Open ${text}`
}

// T40.2: Today's courts as a timeline. Blocks are placed by time as a percent of the day's span.

export type TimelineState = 'paid' | 'waiting' | 'proof' | 'open_play' | 'closed'

/** Every block says its state in words too, never by colour alone. */
export const TIMELINE_STATE_LABELS: Record<TimelineState, string> = {
  paid: 'Paid',
  waiting: 'Waiting for payment',
  proof: 'Proof to review',
  open_play: 'Open play',
  closed: 'Closed',
}

/** A booking's block state; null for one that isn't active (expired, rejected, cancelled), which gets no block. */
export function bookingTimelineState(status: DisplayStatus): TimelineState | null {
  switch (status) {
    case 'confirmed':
    case 'completed': return 'paid'
    case 'pending_payment': return 'waiting'
    case 'payment_submitted': return 'proof'
    default: return null
  }
}

export type TimelineSpan = { start: string; end: string }

/** The timeline's span: the earliest start to the latest end of the day's slots and bookings (a break stays a gap). */
export function timelineDay(slots: { slot_start: string; slot_end: string }[], bookings: { slot_start: string; slot_end: string }[]): TimelineSpan | null {
  const all = [...slots, ...bookings]
  if (all.length === 0) return null
  const start = Math.min(...all.map((s) => Date.parse(s.slot_start)))
  const end = Math.max(...all.map((s) => Date.parse(s.slot_end)))
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
}

/** Each whole hour from the day's start, up to but not including its end. */
export function timelineHourStarts(day: TimelineSpan): string[] {
  const hours: string[] = []
  for (let t = Date.parse(day.start); t < Date.parse(day.end); t += 3_600_000) hours.push(new Date(t).toISOString())
  return hours
}

/** A block's top and height as a percent of the day, clamped to it. */
export function blockPosition(block: TimelineSpan, day: TimelineSpan): { top: number; height: number } {
  const from = Date.parse(day.start)
  const length = Date.parse(day.end) - from
  const start = Math.max(Date.parse(block.start), from)
  const end = Math.min(Date.parse(block.end), from + length)
  return { top: ((start - from) / length) * 100, height: (Math.max(end - start, 0) / length) * 100 }
}

/** The now line's position as a percent of the day; null before it opens and once it has closed. */
export function nowLinePosition(now: Date, day: TimelineSpan): number | null {
  const from = Date.parse(day.start)
  const to = Date.parse(day.end)
  const t = now.getTime()
  return t < from || t >= to ? null : ((t - from) / (to - from)) * 100
}

/** "10–11 AM", or "11 AM–1 PM" across noon or midnight. */
export function hourRange(fromHour: number, toHour: number) {
  const from = formatHour(fromHour)
  const to = formatHour(toHour)
  const [fromNumber, fromSuffix] = from.split(' ')
  return fromSuffix === to.split(' ')[1] ? `${fromNumber}–${to}` : `${from}–${to}`
}

/** One hour row's height in px: the `--tl-hour` of src/index.css, for scrolling the timeline to its window. */
export const TIMELINE_HOUR_PX = 56

/**
 * T42.3: the hours the timeline opens on. `hours` whole hours (the whole day if it is shorter), from the hour before
 * now's hour, counted from the day's start; before opening the first hours, from the last hour on the last ones.
 */
export function timelineWindow(day: TimelineSpan, now: Date, hours = 5): TimelineSpan {
  const from = Date.parse(day.start)
  const total = Math.ceil((Date.parse(day.end) - from) / 3_600_000)
  const length = Math.min(hours, total)
  const index = Math.min(Math.max(Math.floor((now.getTime() - from) / 3_600_000) - 1, 0), Math.max(0, total - length))
  const start = from + index * 3_600_000
  return { start: new Date(start).toISOString(), end: new Date(Math.min(start + length * 3_600_000, Date.parse(day.end))).toISOString() }
}

// T40.3: live court cards and Needs attention.

/** What the live cards and Needs attention read of a booking. `status` may be a display status ('completed'). */
export type LiveBooking = {
  id: string; reference_code: string; court_name: string; slot_start: string; slot_end: string; guest_name: string; status: DisplayStatus; expires_at: string | null
  /** A multi-court checkout's group and its lead (M33): Needs attention shows the checkout as one card (T45.1). */
  booking_group_id?: string | null; group_lead_id?: string | null
}

export type CourtNow<B extends LiveBooking = LiveBooking> =
  | { kind: 'in_use'; booking: B; paid: boolean; freeAt: string; minutesLeft: number; progress: number }
  | { kind: 'open_play'; sessionId: string | null; until: string }
  | { kind: 'closed'; until: string }
  | { kind: 'free'; until: string | null }

const covers = (s: { slot_start: string; slot_end: string }, t: number) => Date.parse(s.slot_start) <= t && t < Date.parse(s.slot_end)

/** A court's state at `now`: in use (a booking covers now) wins over open play and closed (its slots), else free. */
export function courtStatusAt<B extends LiveBooking>(court: { id: string; name: string }, slots: Slot[], bookings: B[], now: Date): CourtNow<B> {
  const t = now.getTime()
  const own = bookings.filter((b) => b.court_name === court.name).sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
  const current = own.find((b) => covers(b, t))
  if (current) {
    // Free at the end of the unbroken run of back-to-back bookings from the current one.
    let freeAt = current.slot_end
    for (const b of own) if (Date.parse(b.slot_start) === Date.parse(freeAt)) freeAt = b.slot_end
    const start = Date.parse(current.slot_start)
    const end = Date.parse(current.slot_end)
    return {
      kind: 'in_use', booking: current, paid: current.status === 'confirmed' || current.status === 'completed', freeAt,
      minutesLeft: Math.ceil((end - t) / 60_000), progress: end > start ? (t - start) / (end - start) : 1,
    }
  }
  const courtSlots = slots.filter((s) => s.court_id === court.id).sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
  const index = courtSlots.findIndex((s) => covers(s, t) && (s.status === 'open_play' || s.status === 'blackout'))
  if (index >= 0) {
    const first = courtSlots[index]
    let until = first.slot_end
    for (const s of courtSlots.slice(index + 1)) {
      if (s.status !== first.status || s.block_key !== first.block_key || Date.parse(s.slot_start) !== Date.parse(until)) break
      until = s.slot_end
    }
    return first.status === 'open_play' ? { kind: 'open_play', sessionId: first.open_play_session_id, until } : { kind: 'closed', until }
  }
  return { kind: 'free', until: nextCourtBooking(court.name, bookings, now)?.slot_start ?? null }
}

/** The court's earliest booking starting after `now` (the one in progress isn't next); null when none. */
export function nextCourtBooking<B extends LiveBooking>(courtName: string, bookings: B[], now: Date): B | null {
  return bookings
    .filter((b) => b.court_name === courtName && Date.parse(b.slot_start) > now.getTime())
    .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))[0] ?? null
}

/** "N in use · M free · next free: <court> at <time>": the earliest moment an occupied court frees up, if any. */
export function liveSummary(rows: { courtName: string; status: CourtNow<LiveBooking> }[]): { inUse: number; free: number; nextFree: { courtName: string; at: string } | null } {
  let nextFree: { courtName: string; at: string } | null = null
  for (const { courtName, status } of rows) {
    const at = status.kind === 'in_use' ? status.freeAt : status.kind === 'free' ? null : status.until
    if (at && (!nextFree || Date.parse(at) < Date.parse(nextFree.at))) nextFree = { courtName, at }
  }
  return { inUse: rows.filter((r) => r.status.kind === 'in_use').length, free: rows.filter((r) => r.status.kind === 'free').length, nextFree }
}

/** T40.4b: at most this many proofs and this many refunds are listed one by one; the rest fold into a "+N more" card. */
export const ATTENTION_LIMIT = 3

/** What groups a row into its checkout (M33). Rows without a group are single bookings. */
type Groupable = { id: string; booking_group_id?: string | null; group_lead_id?: string | null }

/**
 * A booking card: `booking` is the booking itself, or a checkout's lead (T45.1). `courts` is set only for a checkout with
 * two or more listed courts, in list order.
 */
type Entry<T> = { booking: T; courts?: T[] }

export type AttentionItem<B extends LiveBooking = LiveBooking, P extends { id: string } = { id: string }, R extends { id: string } = { id: string }> =
  | ({ kind: 'proof' } & Entry<P>)
  | { kind: 'more_proofs'; count: number }
  | ({ kind: 'unpaid_soon' } & Entry<B>)
  | ({ kind: 'hold_ending' } & Entry<B>)
  | ({ kind: 'refund' } & Entry<R>)
  | { kind: 'more_refunds'; count: number }

/**
 * One entry per checkout (T45.1), in list order: where the group's first listed row was, standing for its lead (the
 * listed row that is `group_lead_id`, else the first listed one). A single booking is its own entry, without `courts`.
 */
export function checkoutEntries<T extends Groupable>(rows: T[]): Entry<T>[] {
  const byGroup = new Map<string, T[]>()
  const order: (T | T[])[] = []
  for (const row of rows) {
    const id = row.booking_group_id
    if (!id) { order.push(row); continue }
    const courts = byGroup.get(id)
    if (courts) { courts.push(row); continue }
    const created = [row]
    byGroup.set(id, created)
    order.push(created)
  }
  return order.map((e) => {
    if (!Array.isArray(e)) return { booking: e }
    if (e.length === 1) return { booking: e[0] }
    return { booking: e.find((c) => c.id === c.group_lead_id) ?? e[0], courts: e }
  })
}

const UNPAID_SOON_MS = 60 * 60_000
const HOLD_ENDING_MS = 15 * 60_000

/**
 * Needs attention, in order (T40.3, T40.4b): proofs to review one per booking (up to ATTENTION_LIMIT, in the order
 * given, then "+N more" from the total); unpaid bookings playing or starting within 60 minutes (by start); holds ending
 * within 15 minutes (by expiry); refunds owed one per booking (up to ATTENTION_LIMIT, then "+N more"). A booking can be
 * in both booking lists. T45.1: each list is one card per checkout (`checkoutEntries`), the limit counts cards, and
 * "+N more" is the checkouts after the limit plus whatever the count holds beyond the list.
 */
export function attentionItems<B extends LiveBooking, P extends Groupable, R extends Groupable>(input: {
  proofs: P[]; proofCount: number; refunds: R[]; refundCount: number; bookings: B[]; now: Date
}): AttentionItem<B, P, R>[] {
  const t = input.now.getTime()
  const pending = input.bookings.filter((b) => b.status === 'pending_payment')
  const unpaid = pending
    .filter((b) => Date.parse(b.slot_end) > t && Date.parse(b.slot_start) <= t + UNPAID_SOON_MS)
    .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start))
  const holds = pending
    .filter((b) => b.expires_at !== null && Date.parse(b.expires_at) > t && Date.parse(b.expires_at) <= t + HOLD_ENDING_MS)
    .sort((a, b) => Date.parse(a.expires_at!) - Date.parse(b.expires_at!))
  const proofEntries = checkoutEntries(input.proofs)
  const refundEntries = checkoutEntries(input.refunds)
  const proofs = proofEntries.slice(0, ATTENTION_LIMIT)
  const refunds = refundEntries.slice(0, ATTENTION_LIMIT)
  const moreProofs = proofEntries.length - proofs.length + Math.max(0, input.proofCount - input.proofs.length)
  const moreRefunds = refundEntries.length - refunds.length + Math.max(0, input.refundCount - input.refunds.length)
  return [
    ...proofs.map((entry) => ({ kind: 'proof' as const, ...entry })),
    ...(moreProofs > 0 ? [{ kind: 'more_proofs' as const, count: moreProofs }] : []),
    ...checkoutEntries(unpaid).map((entry) => ({ kind: 'unpaid_soon' as const, ...entry })),
    ...checkoutEntries(holds).map((entry) => ({ kind: 'hold_ending' as const, ...entry })),
    ...refunds.map((entry) => ({ kind: 'refund' as const, ...entry })),
    ...(moreRefunds > 0 ? [{ kind: 'more_refunds' as const, count: moreRefunds }] : []),
  ]
}

/**
 * The badge beside "Needs attention": what the cards stand for, each booking or checkout card once and each "+N more"
 * card its N (T45.1; was the proof and refund counts by booking, so a three-court checkout counted 3).
 */
export function attentionTotal(items: AttentionItem<LiveBooking, { id: string }, { id: string }>[]): number {
  return items.reduce((total, i) => total + ('count' in i ? i.count : 1), 0)
}

/** What a booking's refunds still owe (T30.5 records them as 'owed' until settled). */
export function owedRefundAmount(booking: { refunds: { amount: number; status: string }[] }): number {
  return Math.round(booking.refunds.filter((r) => r.status === 'owed').reduce((sum, r) => sum + r.amount, 0) * 100) / 100
}

/**
 * A booking on /admin/bookings (T9.8): its own calendar date's list (an after-midnight booking is on the next date,
 * which is how that page filters), with the booking preselected.
 */
export function bookingHref(id: string, slotStart: string, timeZone: string): string {
  const params = filtersToParams({ status: 'all', source: 'all', date: todayInZone(timeZone, new Date(slotStart)), q: '', sort: null })
  params.set('booking', id)
  return `/admin/bookings?${params}`
}

/**
 * How long ago something happened, for Needs attention's proof cards (T42.1): "just now", "N min ago", "N h ago" up
 * to 23 hours, then "yesterday" when it fell on the venue's previous calendar date, else the short date ("Jan 5").
 */
export function waitedText(iso: string, now: Date, timeZone: string): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  if (todayInZone(timeZone, new Date(iso)) === addDays(todayInZone(timeZone, now), -1)) return 'yesterday'
  return formatInZone(iso, timeZone, { month: 'short', day: 'numeric' })
}
