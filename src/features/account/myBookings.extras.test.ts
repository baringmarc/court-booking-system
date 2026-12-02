// T37.5: collapseGroups sums extras_count over a group's courts into the collapsed row; rows without a group pass through.
import { describe, expect, it } from 'vitest'
import type { MyBooking } from './api'
import { collapseGroups } from './myBookings'

const NOW = new Date('2030-01-06T12:00:00.000Z')
const row = (ref: string, start: string, overrides: Partial<MyBooking> = {}): MyBooking => ({
  id: ref, reference_code: ref, court_name: `Court ${ref}`, sport: 'pickleball', slot_start: start,
  slot_end: new Date(Date.parse(start) + 3_600_000).toISOString(), status: 'confirmed', expires_at: null, amount_due: 100,
  parent_booking_id: null, created_at: '2030-01-01T00:00:00Z', booking_group_id: null, ...overrides,
})

describe('collapseGroups: extras_count', () => {
  it('sums extras_count over the courts of a group', () => {
    const rows = [
      row('B', '2030-01-08T15:00:00.000Z', { booking_group_id: 'g1', extras_count: 1 }),
      row('A', '2030-01-07T23:00:00.000Z', { booking_group_id: 'g1', extras_count: 2 }),
    ]
    const [collapsed] = collapseGroups(rows, NOW)
    expect(collapsed.extras_count).toBe(3)
  })

  it('treats a court without a count as 0 in the sum', () => {
    const rows = [
      row('B', '2030-01-08T15:00:00.000Z', { booking_group_id: 'g1' }),
      row('A', '2030-01-07T23:00:00.000Z', { booking_group_id: 'g1', extras_count: 2 }),
    ]
    expect(collapseGroups(rows, NOW)[0].extras_count).toBe(2)
  })

  it('is 0 for a group whose courts have none', () => {
    const rows = [
      row('B', '2030-01-08T15:00:00.000Z', { booking_group_id: 'g1', extras_count: 0 }),
      row('A', '2030-01-07T23:00:00.000Z', { booking_group_id: 'g1', extras_count: 0 }),
    ]
    expect(collapseGroups(rows, NOW)[0].extras_count ?? 0).toBe(0)
  })

  it('counts cancelled courts of the group too (their extras rows are still the checkout’s)', () => {
    const rows = [
      row('B', '2030-01-08T15:00:00.000Z', { booking_group_id: 'g1', status: 'cancelled', extras_count: 1 }),
      row('A', '2030-01-07T23:00:00.000Z', { booking_group_id: 'g1', extras_count: 1 }),
    ]
    expect(collapseGroups(rows, NOW)[0].extras_count).toBe(2)
  })

  it('leaves a row without a group as it is, with its own count', () => {
    const solo = row('S', '2030-01-09T10:00:00.000Z', { extras_count: 2 })
    expect(collapseGroups([solo], NOW)).toEqual([solo])
  })

  it('keeps each group’s sum apart', () => {
    const rows = [
      row('A1', '2030-01-07T23:00:00.000Z', { booking_group_id: 'g1', extras_count: 1 }),
      row('B1', '2030-01-09T23:00:00.000Z', { booking_group_id: 'g2', extras_count: 4 }),
      row('A2', '2030-01-08T23:00:00.000Z', { booking_group_id: 'g1', extras_count: 1 }),
    ]
    const out = collapseGroups(rows, NOW)
    expect(out.map((r) => [r.reference_code, r.extras_count])).toEqual([['A1', 2], ['B1', 4]])
  })
})
