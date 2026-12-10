// T48.1: the day's bookings read: confirmed bookings of the current venue that START in [start, end), with court,
// payments and refunds; and its query key, under allBookings.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'

const h = vi.hoisted(() => ({
  ops: [] as { table: string; select: string; eqs: [string, unknown][]; overlaps: [string, unknown][]; ranges: [number, number][] }[],
  rows: [] as unknown[],
}))

vi.mock('../../lib/supabase', () => {
  const builder = (table: string) => {
    const rec = { table, select: '', eqs: [] as [string, unknown][], overlaps: [] as [string, unknown][], ranges: [] as [number, number][] }
    h.ops.push(rec)
    const chain: Record<string, unknown> = {}
    chain.select = (s: string) => { rec.select = s; return chain }
    chain.eq = (c: string, v: unknown) => { rec.eqs.push([c, v]); return chain }
    chain.overlaps = (c: string, v: unknown) => { rec.overlaps.push([c, v]); return chain }
    chain.range = (from: number, to: number) => { rec.ranges.push([from, to]); return chain }
    for (const m of ['order', 'limit', 'in', 'or', 'gte', 'lt', 'lte', 'gt']) chain[m] = () => chain
    chain.then = (resolve: (v: unknown) => unknown) => {
      const last = rec.ranges[rec.ranges.length - 1]
      const data = last ? h.rows.slice(last[0], last[1] + 1) : h.rows
      return Promise.resolve({ data, error: null }).then(resolve)
    }
    return chain
  }
  return { supabase: { from: builder, rpc: () => Promise.resolve({ data: {}, error: null }) } }
})

import { adminKeys, fetchDailyBookings } from './api'

const VENUE_ID = 'b0000000-0000-4000-8000-0000000000b1'
// The 10th in Manila: 2026-12-10T00:00+08 to 2026-12-11T00:00+08.
const START = '2026-12-09T16:00:00.000Z'
const END = '2026-12-10T16:00:00.000Z'

const db = (over: Record<string, unknown>) => ({
  id: 'b', reference_code: 'CB-AAAAAA', booking_group_id: null, parent_booking_id: null, source: 'online', guest_name: 'Ana',
  booking_fee: '10.00', courts: { name: 'Court 1' }, payments: [], refunds: [], ...over,
})

beforeEach(() => {
  h.ops.length = 0
  h.rows = []
  setCurrentVenue({ id: VENUE_ID, slug: 'bay-courts', status: 'active' })
})

describe('fetchDailyBookings (T48.1)', () => {
  it('reads confirmed bookings of the current venue only, with the court, payments and refunds', async () => {
    await fetchDailyBookings(START, END)
    const op = h.ops.find((o) => o.table === 'bookings')!
    expect(op.eqs).toContainEqual(['venue_id', VENUE_ID])
    expect(op.eqs).toContainEqual(['status', 'confirmed'])
    expect(op.overlaps[0][0]).toBe('during')
    for (const col of ['id', 'reference_code', 'booking_group_id', 'parent_booking_id', 'during', 'source', 'guest_name', 'booking_fee']) {
      expect(op.select).toContain(col)
    }
    expect(op.select).toMatch(/courts\(\s*name\s*\)/)
    expect(op.select).toMatch(/payments\(\s*method,\s*paid_with,\s*amount,\s*review_status\s*\)/)
    expect(op.select).toMatch(/refunds\(\s*amount,\s*status\s*\)/)
  })

  it('keeps a booking by where it STARTS: 11 PM on the day and the first instant are in; one starting the day before and running past midnight, and one starting at the end, are out', async () => {
    h.rows = [
      db({ id: 'before', during: '["2026-12-09 15:00:00+00","2026-12-09 17:00:00+00")' }), // 11 PM the 9th Manila, runs past midnight
      db({ id: 'first', during: '["2026-12-09 16:00:00+00","2026-12-09 17:00:00+00")' }), // 00:00 the 10th
      db({ id: 'late', during: '["2026-12-10 15:00:00+00","2026-12-10 17:00:00+00")' }), // 11 PM the 10th, runs past midnight
      db({ id: 'next', during: '["2026-12-10 16:00:00+00","2026-12-10 17:00:00+00")' }), // 00:00 the 11th
    ]
    const out = await fetchDailyBookings(START, END)
    expect(out.map((b) => b.id)).toEqual(['first', 'late'])
  })

  it('maps rows: slot bounds as ISO, court name, numeric money and the nested payments and refunds', async () => {
    h.rows = [db({
      id: 'x', source: 'moved', parent_booking_id: 'root', booking_group_id: 'g', during: '["2026-12-10 02:00:00+00","2026-12-10 03:00:00+00")',
      payments: [{ method: 'account', paid_with: 'BPI', amount: '710.50', review_status: 'approved' }],
      refunds: [{ amount: '100', status: 'settled' }],
    })]
    const [b] = await fetchDailyBookings(START, END)
    expect(b).toEqual({
      id: 'x', reference_code: 'CB-AAAAAA', booking_group_id: 'g', parent_booking_id: 'root', source: 'moved',
      slot_start: '2026-12-10T02:00:00.000Z', slot_end: '2026-12-10T03:00:00.000Z', court_name: 'Court 1', guest_name: 'Ana',
      booking_fee: 10, payments: [{ method: 'account', paid_with: 'BPI', amount: 710.5, review_status: 'approved' }],
      refunds: [{ amount: 100, status: 'settled' }],
    })
  })

  it('gives a null court name when the court is unreadable', async () => {
    h.rows = [db({ courts: null, during: '["2026-12-10 02:00:00+00","2026-12-10 03:00:00+00")' })]
    expect((await fetchDailyBookings(START, END))[0].court_name).toBeNull()
  })
})

describe('adminKeys.dailyBookings (T48.1)', () => {
  it('is [venue id, "admin-bookings", "daily", start, end], under allBookings so booking changes refresh it', () => {
    expect(adminKeys.dailyBookings(START, END)).toEqual([VENUE_ID, 'admin-bookings', 'daily', START, END])
    expect(adminKeys.dailyBookings(START, END).slice(0, 2)).toEqual([...adminKeys.allBookings()])
  })
})
