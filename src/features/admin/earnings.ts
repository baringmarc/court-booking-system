// Pure logic for the dashboard's earnings section (T10.7): periods, the get_earnings result, and its figures.
import type { Enums, Json } from '../../lib/database.types'
import { addDays } from '../../lib/time'
import { dowOf } from '../catalog/hours'
import { DISPLAY_DAY_ORDER } from '../../lib/format'
import type { RangeBooking, ScheduleData, SchedulePeriod } from './api'

export type Period = 'today' | 'week' | 'month' | 'last-month' | 'custom'
export type DateRange = { from: string; to: string }

/** get_earnings accepts up to 366 days (T10.6). */
export const MAX_RANGE_DAYS = 366

/** Days in an inclusive range of "YYYY-MM-DD" dates. */
export function rangeDays({ from, to }: DateRange) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

/** The Monday on or before `date` (weeks start on Monday, SPEC §10). */
export function weekStart(date: string) {
  return addDays(date, -((dowOf(date) + 6) % 7))
}

/** "YYYY-MM" of the month `offset` months from `date`'s, and that month's last day. */
function monthOf(date: string, offset: number) {
  const [y, m] = date.split('-').map(Number)
  const index = y * 12 + (m - 1) + offset
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const prefix = `${year}-${String(month).padStart(2, '0')}`
  return { prefix, last: new Date(Date.UTC(year, month, 0)).getUTCDate() }
}

/** A whole calendar month, `offset` months from `date`'s. */
function wholeMonth(date: string, offset: number): DateRange {
  const { prefix, last } = monthOf(date, offset)
  return { from: `${prefix}-01`, to: `${prefix}-${String(last).padStart(2, '0')}` }
}

/**
 * The dates a period covers (T42.6): today; this week, Monday to today; this month, the 1st to today; last month, the
 * whole previous calendar month. Custom is the admin's own range.
 */
export function periodRange(period: Period, today: string, custom?: DateRange): DateRange {
  if (period === 'today') return { from: today, to: today }
  if (period === 'week') return { from: weekStart(today), to: today }
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today }
  if (period === 'last-month') return wholeMonth(today, -1)
  return custom ?? { from: today, to: today }
}

/**
 * The range a period is compared with (T42.6), or null when get_earnings' own previous range (the same number of
 * days just before) is right: Today and Custom. This week: the same days of last week; this month: the same days of
 * last month, clamped to its last day; last month: the whole month before it.
 */
export function comparisonRange(period: Period, today: string, custom?: DateRange): DateRange | null {
  if (period === 'week') {
    const range = periodRange(period, today, custom)
    return { from: addDays(range.from, -7), to: addDays(range.to, -7) }
  }
  if (period === 'month') {
    const { prefix, last } = monthOf(today, -1)
    const day = Math.min(Number(today.slice(8, 10)), last)
    return { from: `${prefix}-01`, to: `${prefix}-${String(day).padStart(2, '0')}` }
  }
  if (period === 'last-month') return wholeMonth(today, -2)
  return null
}

/** Where the chart's axis runs to (T42.6): the week's Sunday, the month's last day, else the range's end. */
export function periodEnd(period: Period, today: string, custom?: DateRange): string {
  if (period === 'week') return addDays(weekStart(today), 6)
  if (period === 'month') return wholeMonth(today, 0).to
  return periodRange(period, today, custom).to
}

const URL_PERIODS: readonly Period[] = ['today', 'week', 'month', 'last-month']

/** The preset named in `?period=` (T42.6); none, an unknown value or `custom` reads as This month. */
export function periodFromParam(value: string | null): Period {
  return URL_PERIODS.find((p) => p === value) ?? 'month'
}

/** Why a custom range can't be used, or null. */
export function rangeProblem(range: DateRange) {
  if (range.to < range.from) return 'The end date is before the start date.'
  if (rangeDays(range) > MAX_RANGE_DAYS) return `Choose a range of up to ${MAX_RANGE_DAYS} days.`
  return null
}

/** How the previous period is named next to the change. */
export function previousLabel(period: Period, days: number) {
  if (period === 'today') return 'yesterday'
  if (period === 'week') return 'last week'
  if (period === 'month') return 'last month'
  if (period === 'last-month') return 'the month before'
  return `the previous ${days} days`
}

type MethodTotal = { method: Enums<'payment_method'>; paidWith: string | null; amount: number; count: number }
type Money = { total: number; count: number; byMethod: MethodTotal[] }
export type HourTotals = { openHours: number; blackoutHours: number; soldHours: number; openPlayHours: number }
export type Earnings = {
  from: string
  to: string
  collected: Money
  previous: Money & DateRange
  /** Every refund the venue owes now, of every kind (T30.5); not tied to the period. */
  refundsDue: { count: number; total: number }
  /** T30.5: settled refunds by the venue date they were made, per method, and the period before. */
  refunded: Money & { previous: Money & DateRange }
  /** T30.5: collected minus refunded, for the period and the one before. */
  net: { total: number; previous: { total: number } }
  daily: { date: string; collected: number; soldHours: number }[]
  courts: ({ courtId: string; name: string; sport: Enums<'sport'> } & HourTotals)[]
  sports: ({ sport: Enums<'sport'> } & HourTotals)[]
  comingUp: { count: number; value: number }
  /** T30.4: confirmed bookings in the period made from a "Same time next week" link (by play date). */
  rebooked: { count: number }
  /** T11.12: what came in, what Plotline's booking fees took from it, and what's left for the owner. */
  split: { current: RevenueSplit; previous: RevenueSplit }
}

export type RevenueSplit = { totalRevenue: number; ownerEarnings: number; plotlineFees: number }

/** T42.6: what's left for the owner, owner earnings (collected − Plotline fees) less what was refunded, to the centavo. */
export function yourEarnings(split: RevenueSplit, refundedTotal: number) {
  return Math.round((split.ownerEarnings - refundedTotal) * 100) / 100
}

/** T42.6: the period's figures with `other`'s (another range's own figures) as the comparison. */
export function withComparison(current: Earnings, other: Earnings): Earnings {
  const range = { from: other.from, to: other.to }
  const { total, count, byMethod } = other.refunded
  return {
    ...current,
    previous: { ...other.collected, ...range },
    refunded: { ...current.refunded, previous: { total, count, byMethod, ...range } },
    net: { ...current.net, previous: { total: other.net.total } },
    split: { ...current.split, previous: { ...other.split.current } },
  }
}

type Obj = { [key: string]: Json | undefined }
const obj = (v: Json | undefined): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
const arr = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : [])
const num = (v: Json | undefined) => (typeof v === 'number' ? v : Number(v ?? 0) || 0)
const str = (v: Json | undefined) => (typeof v === 'string' ? v : '')

function money(v: Json | undefined): Money {
  const o = obj(v)
  return {
    total: num(o.total),
    count: num(o.count),
    byMethod: arr(o.by_method).map((m) => ({
      method: str(obj(m).method) as Enums<'payment_method'>, paidWith: typeof obj(m).paid_with === 'string' ? (obj(m).paid_with as string) : null, amount: num(obj(m).amount), count: num(obj(m).count),
    })),
  }
}

function revenueSplit(o: Obj): RevenueSplit {
  return { totalRevenue: num(o.total_revenue), ownerEarnings: num(o.owner_earnings), plotlineFees: num(o.plotline_fees) }
}

function hours(o: Obj): HourTotals {
  return {
    openHours: num(o.open_hours), blackoutHours: num(o.blackout_hours),
    soldHours: num(o.sold_hours), openPlayHours: num(o.open_play_hours),
  }
}

/** get_earnings' JSON → typed figures (numbers, camelCase). Missing parts read as zero or empty. */
export function parseEarnings(json: Json): Earnings {
  const o = obj(json)
  const previous = obj(o.previous)
  return {
    from: str(o.from),
    to: str(o.to),
    collected: money(o.collected),
    previous: { ...money(previous), from: str(previous.from), to: str(previous.to) },
    refundsDue: { count: num(obj(o.refunds_due).count), total: num(obj(o.refunds_due).total) },
    refunded: {
      ...money(o.refunded),
      previous: { ...money(obj(o.refunded).previous), from: str(obj(obj(o.refunded).previous).from), to: str(obj(obj(o.refunded).previous).to) },
    },
    net: { total: num(obj(o.net).total), previous: { total: num(obj(obj(o.net).previous).total) } },
    daily: arr(o.daily).map((d) => ({ date: str(obj(d).date), collected: num(obj(d).collected), soldHours: num(obj(d).sold_hours) })),
    courts: arr(o.courts).map((c) => ({
      courtId: str(obj(c).court_id), name: str(obj(c).name), sport: str(obj(c).sport) as Enums<'sport'>, ...hours(obj(c)),
    })),
    sports: arr(o.sports).map((s) => ({ sport: str(obj(s).sport) as Enums<'sport'>, ...hours(obj(s)) })),
    comingUp: { count: num(obj(o.coming_up).count), value: num(obj(o.coming_up).value) },
    rebooked: { count: num(obj(o.rebooked).count) },
    split: { current: revenueSplit(obj(o.split)), previous: revenueSplit(obj(obj(o.split).previous)) },
  }
}

/**
 * Booked share of the bookable hours: sold ÷ (open − blackout), from 0 to 1. Null when nothing was bookable. Capped
 * at 1, since blackouts aren't checked against bookings (a booking under one counts as both).
 */
export function occupancy({ openHours, blackoutHours, soldHours }: HourTotals) {
  const bookable = openHours - blackoutHours
  if (bookable <= 0) return null
  return Math.min(1, Math.max(0, soldHours / bookable))
}

/** "42%", "<1%" for a share above 0 that would round to 0% (T42.7), or "—" when nothing was bookable. */
export function formatShare(share: number | null) {
  if (share === null) return '—'
  if (share > 0 && Math.round(share * 100) === 0) return '<1%'
  return `${Math.round(share * 100)}%`
}

/** "12 h", "1.5 h". */
export function formatHours(hours: number) {
  return `${Number.isInteger(hours) ? hours : Math.round(hours * 10) / 10} h`
}

/** Each day's bar as a share of the best day, 0 to 1 (all zero when nothing came in). */
export function barShares(values: number[]) {
  const max = Math.max(0, ...values)
  return values.map((v) => (max > 0 ? Math.max(0, v) / max : 0))
}

/** T40.5: a day on the revenue chart, paired with the same day of the period before (null past its end). */
export type ChartPoint = {
  date: string
  collected: number
  soldHours: number
  previousDate: string | null
  previousCollected: number | null
  /** T42.6: a day after today on This week's or This month's axis, with nothing on either line yet. */
  toCome: boolean
}

/**
 * T40.5: the chart's days, day i of the period against day i of the one before (the same length). T42.6: with
 * `axisEnd`, the dates after the last day up to it follow as to come, with nothing collected and no previous value.
 */
export function revenueChartPoints(current: Earnings['daily'], previous: Earnings['daily'] | undefined, axisEnd?: string): ChartPoint[] {
  const points: ChartPoint[] = current.map((d, i) => {
    const before = previous?.[i]
    return {
      date: d.date, collected: d.collected, soldHours: d.soldHours,
      previousDate: before ? before.date : null, previousCollected: before ? before.collected : null, toCome: false,
    }
  })
  const last = current[current.length - 1]?.date
  if (last && axisEnd) {
    for (let date = addDays(last, 1); date <= axisEnd; date = addDays(date, 1)) {
      points.push({ date, collected: 0, soldHours: 0, previousDate: null, previousCollected: null, toCome: true })
    }
  }
  return points
}

/** T40.5: the top of the chart's scale, the largest amount on either line (0 when nothing came in). */
export function chartMax(points: ChartPoint[]) {
  return Math.max(0, ...points.flatMap((p) => [p.collected, p.previousCollected ?? 0]))
}

/** T40.5: collected ÷ days, to the centavo; 0 for an empty range. */
export function averagePerDay(total: number, days: number) {
  return days < 1 ? 0 : Math.round((total / days) * 100) / 100
}

// --- T40.6: booked hours by day and time, and courts ranked -----------------------------------------------------

/** A 7 × 24 grid, `[dayOfWeek 0 = Sunday][hour 0–23]`. */
const grid = <T,>(fill: T): T[][] => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => fill))

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const partsFormatters = new Map<string, Intl.DateTimeFormat>()

/** Day of week, hour and minute of an instant in `timeZone` (one cached formatter per zone). */
function localParts(ms: number, timeZone: string) {
  let f = partsFormatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    partsFormatters.set(timeZone, f)
  }
  const parts = f.formatToParts(new Date(ms))
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  return { day: WEEKDAYS[get('weekday')] ?? 0, hour: Number(get('hour')) % 24, minute: Number(get('minute')) }
}

/**
 * Booked court-hours per day of week and hour in the venue's time zone (by calendar day, so an hour after midnight
 * lands on the next day's row). Counts `confirmed` bookings only, as get_earnings' sold hours do; a part hour counts
 * as its fraction.
 */
export function bookedHourBuckets(bookings: RangeBooking[], timeZone: string): number[][] {
  const cells = grid(0)
  for (const b of bookings) {
    if (b.status !== 'confirmed') continue
    const end = Date.parse(b.slot_end)
    let t = Date.parse(b.slot_start)
    while (t < end) {
      const { day, hour, minute } = localParts(t, timeZone)
      const sec = new Date(t).getUTCSeconds() * 1000 + new Date(t).getUTCMilliseconds()
      const next = Math.min(end, t + (60 - minute) * 60_000 - sec)
      cells[day][hour] += (next - t) / 3_600_000
      t = next
    }
  }
  return cells.map((row) => row.map((h) => Math.round(h * 100) / 100))
}

/**
 * Hours the venue is open, per day of week and hour: any of `courtIds` open then (a court on `inherit` follows the
 * venue's hours), on a day of week the range includes. A period past midnight opens the next day's early hours.
 */
export function openHourCells(schedule: ScheduleData, courtIds: string[], range: DateRange): boolean[][] {
  const cells = grid(false)
  const days = new Set<number>()
  const count = Math.min(7, rangeDays(range))
  for (let i = 0; i < count; i++) days.add(dowOf(addDays(range.from, i)))
  const periods: SchedulePeriod[] = schedule.courts
    .filter((c) => courtIds.includes(c.court_id))
    .flatMap((c) => (c.schedule_mode === 'custom' ? c.periods : schedule.venue_periods))
  for (const p of periods) {
    for (let h = Math.floor(p.start_minute / 60); h * 60 < p.end_minute; h++) {
      const day = (p.day_of_week + Math.floor(h / 24)) % 7
      if (days.has(day)) cells[day][h % 24] = true
    }
  }
  return cells
}

export type Cell = { day: number; hour: number; hours: number }

/**
 * The busiest hour (most booked; null when nothing was booked) and the slowest open hour (fewest booked among open
 * hours; null when none is open). Ties go to the earlier day, Monday first, then the earlier hour.
 */
export function busiestAndSlowest(booked: number[][], open: boolean[][]): { busiest: Cell | null; slowest: Cell | null } {
  let busiest: Cell | null = null
  let slowest: Cell | null = null
  for (const day of DISPLAY_DAY_ORDER) {
    for (let hour = 0; hour < 24; hour++) {
      const hours = booked[day]?.[hour] ?? 0
      if (hours > 0 && (!busiest || hours > busiest.hours)) busiest = { day, hour, hours }
      if (open[day]?.[hour] && (!slowest || hours < slowest.hours)) slowest = { day, hour, hours }
    }
  }
  return { busiest, slowest }
}

/** Open hours left unsold in the period: open minus closed minus sold, per court, never below zero. */
export function unsoldHours(courts: Earnings['courts']) {
  return Math.round(courts.reduce((sum, c) => sum + Math.max(0, c.openHours - c.blackoutHours - c.soldHours), 0) * 100) / 100
}

export type RankedCourt = Earnings['courts'][number] & { occupancy: number | null; revenue: number }

/**
 * Courts by occupancy (highest first, a court with no bookable hours last), then booked hours, then name. Revenue is
 * the court price of each court's `confirmed` bookings in the period (by play date), not money collected.
 */
export function rankCourts(courts: Earnings['courts'], bookings: RangeBooking[]): RankedCourt[] {
  const revenue = new Map<string, number>()
  for (const b of bookings) {
    if (b.status === 'confirmed') revenue.set(b.court_id, (revenue.get(b.court_id) ?? 0) + b.total_amount)
  }
  return courts
    .map((c) => ({ ...c, occupancy: occupancy(c), revenue: Math.round((revenue.get(c.courtId) ?? 0) * 100) / 100 }))
    .sort((a, b) => {
      if (a.occupancy !== b.occupancy) {
        if (a.occupancy === null) return 1
        if (b.occupancy === null) return -1
        return b.occupancy - a.occupancy
      }
      // T42.7 (F17): ties break on court revenue, then name.
      return b.revenue - a.revenue || a.name.localeCompare(b.name)
    })
}
