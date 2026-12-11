// T48.1: the Daily bookings helper. One row per booking or group checkout, continuations folded into their root, and
// the day's receipt: Collected (approved payments) - Refunded (settled refunds) - Plotline fees = Your earnings.
import { describe, expect, it } from 'vitest'
import { buildDailyBookings, type DailyBookingRow } from './dailyBookingRows'

const TZ = 'Asia/Manila'
// 2026-12-10 in Manila (UTC+8): 6 AM local is 22:00Z the day before.
const at = (hour: number) => new Date(Date.UTC(2026, 11, 10, hour - 8)).toISOString()

const row = (id: string, over: Partial<DailyBookingRow> = {}): DailyBookingRow => ({
  id, reference_code: `CB-${id.toUpperCase()}`, booking_group_id: null, parent_booking_id: null, source: 'online',
  slot_start: at(6), slot_end: at(8), court_name: 'Court 1', guest_name: 'Ana', booking_fee: 0, payments: [], refunds: [],
  ...over,
})
const pay = (amount: number, over: Partial<DailyBookingRow['payments'][number]> = {}): DailyBookingRow['payments'][number] =>
  ({ method: 'gcash', paid_with: null, amount, review_status: 'approved', ...over })

describe('buildDailyBookings (T48.1)', () => {
  it('maps one booking to one row: lead id, name, slot, amount and the method label', () => {
    const r = buildDailyBookings([row('a1', { booking_fee: 10, payments: [pay(710)] })], TZ)
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0]).toMatchObject({
      booking_id: 'a1', reference_code: 'CB-A1', guest_name: 'Ana', isGroup: false, isWalkIn: false,
      slots: [{ court_name: 'Court 1', slot_start: at(6), slot_end: at(8) }], paidWith: 'GCash', amount: 710,
    })
    expect(r.bookingCount).toBe(1)
    expect(r.courtHours).toBe(2)
  })

  it('shows the payment account label (paid_with) over the method label', () => {
    const r = buildDailyBookings([row('a1', { payments: [pay(500, { method: 'account', paid_with: 'BPI Savings' })] })], TZ)
    expect(r.rows[0].paidWith).toBe('BPI Savings')
  })

  it('says "No payment recorded" and counts 0 when there is no approved payment', () => {
    const r = buildDailyBookings([row('a1')], TZ)
    expect(r.rows[0].paidWith).toBe('No payment recorded')
    expect(r.rows[0].amount).toBe(0)
    expect(r.collected).toBe(0)
  })

  it('counts approved payments only: pending and rejected ones add nothing', () => {
    const r = buildDailyBookings([row('a1', {
      payments: [pay(300), pay(200, { review_status: 'pending' }), pay(100, { review_status: 'rejected' })],
    })], TZ)
    expect(r.rows[0].amount).toBe(300)
    expect(r.collected).toBe(300)
  })

  it('folds a booking group into one row led by its earliest-starting booking, slots in start order', () => {
    const r = buildDailyBookings([
      row('g2', { booking_group_id: 'grp', slot_start: at(9), slot_end: at(10), court_name: 'Court 3' }),
      row('g1', { booking_group_id: 'grp', slot_start: at(6), slot_end: at(8), court_name: 'Court 1', booking_fee: 10, payments: [pay(1510)] }),
      row('g3', { booking_group_id: 'grp', slot_start: at(7), slot_end: at(8), court_name: 'Court 2' }),
    ], TZ)
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0]).toMatchObject({ booking_id: 'g1', reference_code: 'CB-G1', isGroup: true, amount: 1510 })
    expect(r.rows[0].slots.map((s) => s.court_name)).toEqual(['Court 1', 'Court 2', 'Court 3'])
    expect(r.bookingCount).toBe(1)
    expect(r.courtHours).toBe(4) // 2 + 1 + 1
    expect(r.fees).toBe(10)
    expect(r.collected).toBe(1510)
  })

  it('folds a moved continuation into its root as an extra slot, and does not count it as a booking', () => {
    const r = buildDailyBookings([
      row('r1', { payments: [pay(700)], slot_start: at(6), slot_end: at(7) }),
      row('c1', { source: 'moved', parent_booking_id: 'r1', slot_start: at(7), slot_end: at(8), court_name: 'Court 2' }),
    ], TZ)
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].booking_id).toBe('r1')
    expect(r.rows[0].slots).toEqual([
      { court_name: 'Court 1', slot_start: at(6), slot_end: at(7) },
      { court_name: 'Court 2', slot_start: at(7), slot_end: at(8) },
    ])
    expect(r.bookingCount).toBe(1)
    expect(r.courtHours).toBe(2)
    expect(r.rows[0].amount).toBe(700)
  })

  it('marks walk-ins, and they add no fee to the receipt', () => {
    const r = buildDailyBookings([row('w1', { source: 'walk_in', payments: [pay(600, { method: 'cash' })] })], TZ)
    expect(r.rows[0]).toMatchObject({ isWalkIn: true, isGroup: false, paidWith: 'Cash' })
    expect(r).toMatchObject({ collected: 600, fees: 0, earnings: 600 })
  })

  it('subtracts settled refunds only (owed and not_refunded do not count)', () => {
    const r = buildDailyBookings([row('a1', {
      booking_fee: 10, payments: [pay(710)],
      refunds: [{ amount: 100.5, status: 'settled' }, { amount: 200, status: 'owed' }, { amount: 50, status: 'not_refunded' }],
    })], TZ)
    expect(r.collected).toBe(710)
    expect(r.refunded).toBe(100.5)
    expect(r.fees).toBe(10)
    expect(r.earnings).toBe(599.5) // 710 - 100.5 - 10
  })

  it('sums the receipt over every row of the day', () => {
    const r = buildDailyBookings([
      row('a1', { booking_fee: 10, payments: [pay(710)] }),
      row('a2', { slot_start: at(10), slot_end: at(12), booking_fee: 10, payments: [pay(1410.5)], refunds: [{ amount: 10, status: 'settled' }] }),
      row('w1', { source: 'walk_in', slot_start: at(13), slot_end: at(14), payments: [pay(500, { method: 'cash' })] }),
    ], TZ)
    expect(r).toMatchObject({ bookingCount: 3, courtHours: 5, collected: 2620.5, refunded: 10, fees: 20, earnings: 2590.5 })
  })

  it('lists rows in the start order of their first slot, whatever order they arrive in', () => {
    const r = buildDailyBookings([
      row('late', { slot_start: at(20), slot_end: at(21) }),
      row('early', { slot_start: at(6), slot_end: at(7) }),
      row('mid', { slot_start: at(12), slot_end: at(13) }),
    ], TZ)
    expect(r.rows.map((x) => x.booking_id)).toEqual(['early', 'mid', 'late'])
  })

  it('counts half hours: a 90-minute slot is 1.5 court-hours', () => {
    const r = buildDailyBookings([row('a1', { slot_start: at(6), slot_end: new Date(Date.parse(at(6)) + 90 * 60_000).toISOString() })], TZ)
    expect(r.courtHours).toBe(1.5)
  })

  it('keeps a late-night 11 PM to midnight booking whole (venue time, not UTC)', () => {
    const r = buildDailyBookings([row('n1', { slot_start: at(23), slot_end: at(24) })], TZ)
    expect(r.rows).toHaveLength(1)
    expect(r.courtHours).toBe(1)
  })

  it('an empty day is no rows and all zeros', () => {
    expect(buildDailyBookings([], TZ)).toEqual({ rows: [], bookingCount: 0, courtHours: 0, collected: 0, refunded: 0, fees: 0, earnings: 0 })
  })

  it('gives every row a unique key', () => {
    const r = buildDailyBookings([row('a1'), row('a2', { slot_start: at(9), slot_end: at(10) })], TZ)
    expect(new Set(r.rows.map((x) => x.key)).size).toBe(2)
  })
})
