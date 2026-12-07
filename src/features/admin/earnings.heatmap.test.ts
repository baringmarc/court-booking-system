import { describe, expect, it } from 'vitest'
import { DISPLAY_DAY_ORDER } from '../../lib/format'
import type { RangeBooking, ScheduleData, SchedulePeriod } from './api'
import { bookedHourBuckets, busiestAndSlowest, openHourCells, rankCourts, unsoldHours, type Earnings } from './earnings'

// 2026-10-25 is a Sunday (day of week 0). Asia/Manila is UTC+8.
const booking = (start: string, end: string, patch: Partial<RangeBooking> = {}): RangeBooking => ({
  court_id: 'A', slot_start: start, slot_end: end, status: 'confirmed', total_amount: 0, ...patch,
})

const grid = <T>(fill: T): T[][] => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => fill))
const total = (cells: number[][]) => cells.flat().reduce((a, b) => a + b, 0)

describe('bookedHourBuckets (T40.6)', () => {
  it('is 7 days (0 = Sunday) by 24 hours, all zero for no bookings', () => {
    const cells = bookedHourBuckets([], 'Asia/Manila')
    expect(cells).toHaveLength(7)
    expect(cells.every((row) => row.length === 24 && row.every((v) => v === 0))).toBe(true)
  })

  it('puts a one-hour booking in its venue-time cell (18:00 Manila Sunday is 10:00 UTC)', () => {
    const cells = bookedHourBuckets([booking('2026-10-25T10:00:00.000Z', '2026-10-25T11:00:00.000Z')], 'Asia/Manila')
    expect(cells[0][18]).toBe(1)
    expect(total(cells)).toBe(1)
  })

  it('fills two cells for a two-hour booking', () => {
    const cells = bookedHourBuckets([booking('2026-10-25T10:00:00.000Z', '2026-10-25T12:00:00.000Z')], 'Asia/Manila')
    expect(cells[0][18]).toBe(1)
    expect(cells[0][19]).toBe(1)
    expect(total(cells)).toBe(2)
  })

  it('counts a part hour as its fraction (30 minutes = 0.5)', () => {
    const cells = bookedHourBuckets([booking('2026-10-25T10:00:00.000Z', '2026-10-25T10:30:00.000Z')], 'Asia/Manila')
    expect(cells[0][18]).toBe(0.5)
    expect(total(cells)).toBe(0.5)
  })

  it('splits a booking that straddles an hour boundary by minutes (18:30 to 19:30)', () => {
    const cells = bookedHourBuckets([booking('2026-10-25T10:30:00.000Z', '2026-10-25T11:30:00.000Z')], 'Asia/Manila')
    expect(cells[0][18]).toBe(0.5)
    expect(cells[0][19]).toBe(0.5)
  })

  it('sums court-hours: two courts booked at the same time make 2 in the cell', () => {
    const cells = bookedHourBuckets([
      booking('2026-10-25T10:00:00.000Z', '2026-10-25T11:00:00.000Z', { court_id: 'A' }),
      booking('2026-10-25T10:00:00.000Z', '2026-10-25T11:00:00.000Z', { court_id: 'B' }),
    ], 'Asia/Manila')
    expect(cells[0][18]).toBe(2)
  })

  it('puts hours after midnight on the next calendar day: Sat 23:00 to Sun 02:00 Manila (15:00 to 18:00 UTC)', () => {
    const cells = bookedHourBuckets([booking('2026-10-24T15:00:00.000Z', '2026-10-24T18:00:00.000Z')], 'Asia/Manila')
    expect(cells[6][23]).toBe(1)
    expect(cells[0][0]).toBe(1)
    expect(cells[0][1]).toBe(1)
    expect(total(cells)).toBe(3)
  })

  it('reads 7 AM Monday in Manila, which is Sunday 23:00 UTC, as Monday', () => {
    const cells = bookedHourBuckets([booking('2026-10-25T23:00:00.000Z', '2026-10-26T00:00:00.000Z')], 'Asia/Manila')
    expect(cells[1][7]).toBe(1)
    expect(cells[0][23]).toBe(0)
  })

  it('uses the given time zone (New York, UTC-4 in October: 02:00 UTC Sunday is 22:00 Saturday)', () => {
    const cells = bookedHourBuckets([booking('2026-10-25T02:00:00.000Z', '2026-10-25T03:00:00.000Z')], 'America/New_York')
    expect(cells[6][22]).toBe(1)
    expect(total(cells)).toBe(1)
  })

  it('counts only confirmed bookings', () => {
    const statuses: RangeBooking['status'][] = ['pending_payment', 'payment_submitted', 'expired', 'rejected', 'cancelled']
    const cells = bookedHourBuckets(
      statuses.map((status) => booking('2026-10-25T10:00:00.000Z', '2026-10-25T11:00:00.000Z', { status })), 'Asia/Manila')
    expect(total(cells)).toBe(0)
  })
})

const period = (day_of_week: number, startHour: number, endHour: number): SchedulePeriod =>
  ({ day_of_week, start_minute: startHour * 60, end_minute: endHour * 60 })

const schedule = (venue_periods: SchedulePeriod[], courts: ScheduleData['courts'] = []): ScheduleData =>
  ({ venue_id: 'v', schedule_revision: 1, venue_periods, courts })

const court = (court_id: string, schedule_mode: 'inherit' | 'custom', periods: SchedulePeriod[] = []): ScheduleData['courts'][number] =>
  ({ court_id, schedule_mode, schedule_revision: 1, periods, rates: [] })

// Monday 2026-10-19 to Sunday 2026-10-25: every day of the week.
const WEEK = { from: '2026-10-19', to: '2026-10-25' }
const openList = (open: boolean[][]) => open.flatMap((row, d) => row.flatMap((v, h) => (v ? [[d, h]] : [])))

describe('openHourCells (T40.6)', () => {
  it('is 7 by 24, false everywhere when nothing is open', () => {
    const open = openHourCells(schedule([]), ['A'], WEEK)
    expect(open).toHaveLength(7)
    expect(open.every((row) => row.length === 24 && row.every((v) => v === false))).toBe(true)
  })

  it('an inheriting court uses the venue periods', () => {
    const open = openHourCells(schedule([period(1, 6, 10)], [court('A', 'inherit')]), ['A'], WEEK)
    expect(openList(open)).toEqual([[1, 6], [1, 7], [1, 8], [1, 9]])
  })

  it('a custom court uses its own periods, not the venue ones', () => {
    const open = openHourCells(schedule([period(1, 6, 10)], [court('B', 'custom', [period(2, 18, 21)])]), ['B'], WEEK)
    expect(openList(open)).toEqual([[2, 18], [2, 19], [2, 20]])
  })

  it('is open when any listed court is open (the union)', () => {
    const open = openHourCells(
      schedule([period(1, 6, 8)], [court('A', 'inherit'), court('B', 'custom', [period(3, 12, 13)])]), ['A', 'B'], WEEK)
    expect(openList(open)).toEqual([[1, 6], [1, 7], [3, 12]])
  })

  it('ignores courts that are not listed (not active)', () => {
    const open = openHourCells(
      schedule([period(1, 6, 8)], [court('A', 'inherit'), court('B', 'custom', [period(3, 12, 13)])]), ['A'], WEEK)
    expect(openList(open)).toEqual([[1, 6], [1, 7]])
  })

  it('an overnight period spills past midnight onto the next day of week (Sat 18:00 to 02:00)', () => {
    const open = openHourCells(schedule([period(6, 18, 26)], [court('A', 'inherit')]), ['A'], WEEK)
    expect(openList(open)).toEqual([[0, 0], [0, 1], [6, 18], [6, 19], [6, 20], [6, 21], [6, 22], [6, 23]])
  })

  it('an overnight period on Sunday wraps to Monday (Sun 22:00 to 02:00)', () => {
    const open = openHourCells(schedule([period(0, 22, 26)], [court('A', 'inherit')]), ['A'], WEEK)
    expect(openList(open)).toEqual([[0, 22], [0, 23], [1, 0], [1, 1]])
  })

  it('leaves out days of the week that do not occur in a short range (Mon to Tue)', () => {
    const open = openHourCells(
      schedule([period(1, 6, 8), period(2, 6, 8), period(3, 6, 8), period(0, 6, 8)], [court('A', 'inherit')]),
      ['A'], { from: '2026-10-19', to: '2026-10-20' })
    expect(openList(open)).toEqual([[1, 6], [1, 7], [2, 6], [2, 7]])
  })

  it('a range of one Sunday opens only Sunday', () => {
    const open = openHourCells(
      schedule([period(0, 9, 10), period(1, 9, 10)], [court('A', 'inherit')]), ['A'], { from: '2026-10-25', to: '2026-10-25' })
    expect(openList(open)).toEqual([[0, 9]])
  })

  it('no listed courts means nothing is open', () => {
    const open = openHourCells(schedule([period(1, 6, 8)], [court('A', 'inherit')]), [], WEEK)
    expect(openList(open)).toEqual([])
  })
})

describe('busiestAndSlowest (T40.6)', () => {
  it('names the cell with the most booked hours as busiest and the open cell with the fewest as slowest', () => {
    const booked = grid(0)
    booked[6][19] = 14
    booked[2][6] = 0
    booked[2][7] = 3
    const open = grid(false)
    open[2][6] = true
    open[2][7] = true
    open[6][19] = true
    expect(busiestAndSlowest(booked, open)).toEqual({
      busiest: { day: 6, hour: 19, hours: 14 },
      slowest: { day: 2, hour: 6, hours: 0 },
    })
  })

  it('busiest is null when nothing is booked', () => {
    const open = grid(false)
    open[1][8] = true
    expect(busiestAndSlowest(grid(0), open).busiest).toBeNull()
  })

  it('slowest is null when nothing is open, even if something is booked', () => {
    const booked = grid(0)
    booked[3][10] = 2
    expect(busiestAndSlowest(booked, grid(false))).toEqual({ busiest: { day: 3, hour: 10, hours: 2 }, slowest: null })
  })

  it('both are null for an empty period', () => {
    expect(busiestAndSlowest(grid(0), grid(false))).toEqual({ busiest: null, slowest: null })
  })

  it('slowest only looks at open cells (a closed hour with 0 booked does not count)', () => {
    const booked = grid(0)
    booked[1][9] = 5
    const open = grid(false)
    open[1][9] = true
    expect(busiestAndSlowest(booked, open).slowest).toEqual({ day: 1, hour: 9, hours: 5 })
  })

  it('ties go to the earlier day in the Monday-first order, so Monday beats Sunday', () => {
    expect(DISPLAY_DAY_ORDER).toEqual([1, 2, 3, 4, 5, 6, 0])
    const booked = grid(0)
    booked[0][10] = 4
    booked[1][10] = 4
    const open = grid(false)
    open[0][10] = true
    open[1][10] = true
    const { busiest, slowest } = busiestAndSlowest(booked, open)
    expect(busiest).toEqual({ day: 1, hour: 10, hours: 4 })
    expect(slowest).toEqual({ day: 1, hour: 10, hours: 4 })
  })

  it('ties on the same day go to the earlier hour', () => {
    const booked = grid(0)
    booked[4][20] = 3
    booked[4][9] = 3
    const open = grid(false)
    open[4][20] = true
    open[4][9] = true
    const { busiest, slowest } = busiestAndSlowest(booked, open)
    expect(busiest).toEqual({ day: 4, hour: 9, hours: 3 })
    expect(slowest).toEqual({ day: 4, hour: 9, hours: 3 })
  })

  it('Sunday comes last: Sunday 6 AM loses a zero tie to Tuesday 6 AM', () => {
    const open = grid(false)
    open[0][6] = true
    open[2][6] = true
    expect(busiestAndSlowest(grid(0), open).slowest).toEqual({ day: 2, hour: 6, hours: 0 })
  })
})

type Court = Earnings['courts'][number]
const courtOf = (patch: Partial<Court> & { courtId: string }): Court => ({
  name: patch.courtId, sport: 'badminton', openHours: 16, blackoutHours: 0, soldHours: 0, openPlayHours: 0, ...patch,
})

describe('unsoldHours (T40.6)', () => {
  it('is open minus closed minus sold, summed over the courts', () => {
    expect(unsoldHours([
      courtOf({ courtId: 'A', openHours: 16, blackoutHours: 0, soldHours: 4 }), // 12
      courtOf({ courtId: 'B', openHours: 10, blackoutHours: 2, soldHours: 1.5 }), // 6.5
    ])).toBe(18.5)
  })

  it('clamps each court at 0 (a booking under a closure sells more than is bookable)', () => {
    expect(unsoldHours([
      courtOf({ courtId: 'A', openHours: 16, blackoutHours: 14, soldHours: 3 }), // clamped from -1 to 0
      courtOf({ courtId: 'B', openHours: 8, blackoutHours: 0, soldHours: 2 }), // 6
    ])).toBe(6)
  })

  it('is 0 for no courts', () => {
    expect(unsoldHours([])).toBe(0)
  })
})

describe('rankCourts (T40.6)', () => {
  const at = (hour: number) => `2026-10-25T${String(hour).padStart(2, '0')}:00:00.000Z`
  const paid = (court_id: string, amount: number, status: RangeBooking['status'] = 'confirmed') =>
    booking(at(1), at(2), { court_id, total_amount: amount, status })

  it('sorts by occupancy, highest first', () => {
    const ranked = rankCourts([
      courtOf({ courtId: 'low', soldHours: 4 }), // 25%
      courtOf({ courtId: 'high', soldHours: 12 }), // 75%
      courtOf({ courtId: 'mid', soldHours: 8 }), // 50%
    ], [])
    expect(ranked.map((c) => c.courtId)).toEqual(['high', 'mid', 'low'])
    expect(ranked.map((c) => c.occupancy)).toEqual([0.75, 0.5, 0.25])
  })

  it('puts a court with nothing bookable (null occupancy) last', () => {
    const ranked = rankCourts([
      courtOf({ courtId: 'shut', openHours: 8, blackoutHours: 8, soldHours: 0 }),
      courtOf({ courtId: 'quiet', soldHours: 0 }),
    ], [])
    expect(ranked.map((c) => c.courtId)).toEqual(['quiet', 'shut'])
    expect(ranked[1].occupancy).toBeNull()
  })

  it('caps occupancy at 100% like the rest of the page', () => {
    const [c] = rankCourts([courtOf({ courtId: 'A', openHours: 16, blackoutHours: 14, soldHours: 3 })], [])
    expect(c.occupancy).toBe(1)
  })

  it('breaks an occupancy tie by more court revenue (not booked hours), then by name (T42.7)', () => {
    const ranked = rankCourts([
      courtOf({ courtId: 'z', name: 'Zed', openHours: 8, soldHours: 4 }), // 50%, 4 h, ₱900
      courtOf({ courtId: 'b', name: 'Beta', openHours: 16, soldHours: 8 }), // 50%, 8 h, ₱100
      courtOf({ courtId: 'a', name: 'Alpha', openHours: 16, soldHours: 8 }), // 50%, 8 h, ₱100
      courtOf({ courtId: 'c', name: 'Cee', openHours: 16, soldHours: 8 }), // 50%, 8 h, ₱0
    ], [paid('z', 900), paid('b', 100), paid('a', 100)])
    expect(ranked.map((c) => c.name)).toEqual(['Zed', 'Alpha', 'Beta', 'Cee'])
  })

  it('an occupancy tie among courts with no bookable hours is broken by revenue, then name (T42.7)', () => {
    const ranked = rankCourts([
      courtOf({ courtId: 'a', name: 'Alpha', openHours: 8, blackoutHours: 8 }),
      courtOf({ courtId: 'b', name: 'Beta', openHours: 8, blackoutHours: 8 }),
    ], [paid('b', 200)])
    expect(ranked.map((c) => c.name)).toEqual(['Beta', 'Alpha'])
  })

  it('revenue is the total of the court\'s confirmed bookings only', () => {
    const ranked = rankCourts([courtOf({ courtId: 'A', soldHours: 2 }), courtOf({ courtId: 'B', soldHours: 1 })], [
      paid('A', 350), paid('A', 400), paid('A', 999, 'cancelled'), paid('A', 999, 'pending_payment'),
      paid('B', 500), paid('Z', 700), // Z is not an active court
    ])
    expect(ranked.find((c) => c.courtId === 'A')!.revenue).toBe(750)
    expect(ranked.find((c) => c.courtId === 'B')!.revenue).toBe(500)
  })

  it('a court with no bookings has revenue 0, and the court figures are kept on the row', () => {
    const [c] = rankCourts([courtOf({ courtId: 'A', name: 'Badminton 1', soldHours: 4, openPlayHours: 2 })], [])
    expect(c).toMatchObject({ courtId: 'A', name: 'Badminton 1', sport: 'badminton', openHours: 16, soldHours: 4, openPlayHours: 2, occupancy: 0.25, revenue: 0 })
  })

  it('does not change the order of the list it is given', () => {
    const courts = [courtOf({ courtId: 'a', soldHours: 1 }), courtOf({ courtId: 'b', soldHours: 9 })]
    rankCourts(courts, [])
    expect(courts.map((c) => c.courtId)).toEqual(['a', 'b'])
  })
})
