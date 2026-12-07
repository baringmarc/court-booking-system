// Pure logic for the dashboard's headline numbers (T40.4): comparisons against yesterday and last month, the
// same-time-of-day cut, month-to-date ranges and the 14-day trend series.
import { formatHour } from '../../lib/format'
import { addDays, localHoursInZone, todayInZone, zonedLocalToISO } from '../../lib/time'
import type { DateRange, Earnings } from './earnings'

export type Comparison = { direction: 'up' | 'down' | 'same' | 'none'; diff: number; percent: number | null }

/**
 * The change from `previous` (null: nothing to compare with). A previous of zero is a real value, but it has no
 * percent change (`percent` is null when previous is null or zero); `percent` is unrounded.
 */
export function compareValues(current: number, previous: number | null): Comparison {
  if (previous === null) return { direction: 'none', diff: 0, percent: null }
  const diff = Math.round((current - previous) * 100) / 100
  const percent = previous > 0 ? (Math.abs(diff) / previous) * 100 : null
  if (diff === 0) return { direction: 'same', diff: 0, percent }
  return { direction: diff > 0 ? 'up' : 'down', diff, percent }
}

export type ComparisonOptions = {
  /** The shorter label shown on screen ("yesterday"); `against` stays the full words for a screen reader. */
  shown?: string
  /** 'percent' (the default) shows the change as a share of the earlier figure; 'amount' always shows the amount. */
  unit?: 'percent' | 'amount'
}

/**
 * The change as shown ("8% vs yesterday", T40.8; the arrow is an icon beside it) and as words for a screen reader
 * ("Up 8% on yesterday by 4 PM"). With no percent (an earlier figure of zero) or unit 'amount', the amount instead.
 */
export function comparisonText(c: Comparison, format: (n: number) => string, against: string, options: ComparisonOptions = {}): { visual: string; text: string } {
  const label = options.shown ?? against
  const figure = (options.unit ?? 'percent') === 'percent' && c.percent !== null
    ? (c.percent < 1 ? '<1%' : `${Math.round(c.percent)}%`)
    : format(Math.abs(c.diff))
  switch (c.direction) {
    case 'up': return { visual: `${figure} vs ${label}`, text: `Up ${figure} on ${against}` }
    case 'down': return { visual: `${figure} vs ${label}`, text: `Down ${figure} on ${against}` }
    case 'same': return { visual: `the same as ${label}`, text: `The same as ${against}` }
    case 'none': return { visual: `nothing to compare with ${label}`, text: `Nothing to compare with ${against}` }
  }
}

/**
 * Today so far and yesterday up to the same time of day, so a half-finished day isn't measured against a whole one.
 * Yesterday's cut is the time elapsed since today's midnight, capped at today's start (an overnight day past midnight).
 */
export function sameTimeWindows(today: string, now: Date, timeZone: string) {
  const todayStart = zonedLocalToISO(`${today}T00:00`, timeZone)
  const yesterdayStart = zonedLocalToISO(`${addDays(today, -1)}T00:00`, timeZone)
  const elapsed = Math.max(0, now.getTime() - Date.parse(todayStart))
  const cut = Math.min(Date.parse(yesterdayStart) + elapsed, Date.parse(todayStart))
  return { todayStart, todayCut: now.toISOString(), yesterdayStart, yesterdayCut: new Date(cut).toISOString() }
}

/** Money collected in [startIso, endIso): accepted payments by the time they were accepted, as get_earnings counts it. */
export function collectedBetween(payments: { amount: number; received_at: string | null; review_status: string }[], startIso: string, endIso: string): number {
  const start = Date.parse(startIso)
  const end = Date.parse(endIso)
  const total = payments
    .filter((p) => p.review_status === 'approved' && p.received_at !== null)
    .filter((p) => { const t = Date.parse(p.received_at!); return t >= start && t < end })
    .reduce((sum, p) => sum + p.amount, 0)
  return Math.round(total * 100) / 100
}

/**
 * T44.4 (F8): which bookings the money received in [startIso, endIso) is for: the distinct bookings of its accepted
 * payments, and how many of them don't play today (not in `todayRefs`). Null when no money came in.
 */
export function paymentsForText(
  payments: { booking_reference: string; received_at: string | null; review_status: string }[],
  startIso: string, endIso: string, todayRefs: ReadonlySet<string>,
): string | null {
  const start = Date.parse(startIso)
  const end = Date.parse(endIso)
  const refs = new Set(payments
    .filter((p) => p.review_status === 'approved' && p.received_at !== null)
    .filter((p) => { const t = Date.parse(p.received_at!); return t >= start && t < end })
    .map((p) => p.booking_reference))
  const n = refs.size
  if (n === 0) return null
  const other = [...refs].filter((r) => !todayRefs.has(r)).length
  const bookings = `${n} ${n === 1 ? 'booking' : 'bookings'}`
  if (other === 0) return `For ${bookings} today`
  if (other === n) return `For ${bookings} on other days`
  return `For ${bookings}, ${other} on other days`
}

/** This month from the 1st to today, and the same days of last month (clamped to its last day). */
export function monthToDate(today: string): { current: DateRange; previous: DateRange } {
  const [y, m, d] = today.split('-').map(Number)
  const prevYear = m === 1 ? y - 1 : y
  const prevMonth = m === 1 ? 12 : m - 1
  const prevLast = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate()
  const prefix = `${prevYear}-${String(prevMonth).padStart(2, '0')}`
  return {
    current: { from: `${today.slice(0, 7)}-01`, to: today },
    previous: { from: `${prefix}-01`, to: `${prefix}-${String(Math.min(d, prevLast)).padStart(2, '0')}` },
  }
}

/** The `count` dates ending today, oldest first. */
export function lastDays(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(today, i - count + 1))
}

/** One value per date from get_earnings' `daily` (a date it doesn't list reads 0). */
export function dailyTrend(daily: Earnings['daily'], dates: string[], key: 'collected' | 'soldHours'): number[] {
  const byDate = new Map(daily.map((d) => [d.date, d[key]]))
  return dates.map((date) => byDate.get(date) ?? 0)
}

const ACTIVE = new Set(['pending_payment', 'payment_submitted', 'confirmed', 'completed'])

/** Active bookings per venue calendar date, by start time. */
export function bookingsPerDay(bookings: { slot_start: string; status: string }[], dates: string[], timeZone: string): number[] {
  const counts = new Map(dates.map((date) => [date, 0]))
  for (const b of bookings) {
    if (!ACTIVE.has(b.status)) continue
    const date = todayInZone(timeZone, new Date(b.slot_start))
    if (counts.has(date)) counts.set(date, counts.get(date)! + 1)
  }
  return dates.map((date) => counts.get(date)!)
}

/** Played once a booking's slot has ended; the rest are to come. */
export function playedAndToCome(bookings: { slot_end: string }[], now: Date): { played: number; toCome: number } {
  const played = bookings.filter((b) => Date.parse(b.slot_end) <= now.getTime()).length
  return { played, toCome: bookings.length - played }
}

const UNPAID = new Set(['pending_payment', 'payment_submitted'])

/** What today's unpaid bookings (waiting for payment or proof) still owe. */
export function stillToCollect(bookings: { status: string; amount_due: number }[]): number {
  const total = bookings.filter((b) => UNPAID.has(b.status)).reduce((sum, b) => sum + b.amount_due, 0)
  return Math.round(total * 100) / 100
}

/** The time of day in the venue zone for "by 4 PM" ("4 PM", "4:30 PM"). */
export function clockLabel(now: Date, timeZone: string): string {
  const hours = localHoursInZone(now, timeZone)
  const hour = Math.floor(hours)
  const minutes = Math.round((hours - hour) * 60)
  if (minutes === 0) return formatHour(hour)
  const [h, suffix] = formatHour(hour).split(' ')
  return `${h}:${String(minutes).padStart(2, '0')} ${suffix}`
}
