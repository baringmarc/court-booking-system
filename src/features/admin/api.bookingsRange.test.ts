// T40.4: the light bookings read for the dashboard's trend lines, and the keys that keep it fresh.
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
    for (const m of ['order', 'limit', 'in', 'or', 'gte', 'lt']) chain[m] = () => chain
    chain.then = (resolve: (v: unknown) => unknown) => {
      // Serve the requested page of h.rows, so a short or empty page ends the paging.
      const last = rec.ranges[rec.ranges.length - 1]
      const data = last ? h.rows.slice(last[0], last[1] + 1) : h.rows
      return Promise.resolve({ data, error: null }).then(resolve)
    }
    return chain
  }
  return { supabase: { from: builder, rpc: () => Promise.resolve({ data: {}, error: null }) } }
})

import { adminKeys, fetchBookingsInRange } from './api'

const VENUE_ID = 'b0000000-0000-4000-8000-0000000000b1'

beforeEach(() => {
  h.ops.length = 0
  h.rows = []
  setCurrentVenue({ id: VENUE_ID, slug: 'bay-courts', status: 'active' })
})

describe('fetchBookingsInRange (T40.4)', () => {
  it('reads only court_id, during, status and total_amount (no contact details), for the current venue', async () => {
    await fetchBookingsInRange('2030-01-01T00:00:00Z', '2030-01-08T00:00:00Z')
    const op = h.ops.find((o) => o.table === 'bookings')!
    expect(op.eqs).toContainEqual(['venue_id', VENUE_ID])
    const cols = op.select.split(',').map((c) => c.trim()).sort()
    expect(cols).toEqual(['court_id', 'during', 'status', 'total_amount'])
    expect(op.overlaps[0][0]).toBe('during')
  })

  it('returns slot_start and slot_end from the range, numeric amounts, and only bookings that start in the range', async () => {
    h.rows = [
      { court_id: 'c1', during: '["2030-01-01 02:00:00+00","2030-01-01 03:00:00+00")', status: 'confirmed', total_amount: '150.50' },
      // Starts before the range and overlaps into it: belongs to the range before.
      { court_id: 'c2', during: '["2029-12-31 23:00:00+00","2030-01-01 01:00:00+00")', status: 'confirmed', total_amount: 100 },
      // Starts exactly at the end: excluded.
      { court_id: 'c1', during: '["2030-01-08 00:00:00+00","2030-01-08 01:00:00+00")', status: 'pending_payment', total_amount: 100 },
    ]
    const out = await fetchBookingsInRange('2030-01-01T00:00:00Z', '2030-01-08T00:00:00Z')
    expect(out).toEqual([
      { court_id: 'c1', slot_start: '2030-01-01T02:00:00.000Z', slot_end: '2030-01-01T03:00:00.000Z', status: 'confirmed', total_amount: 150.5 },
    ])
  })

  it('pages with allPages: a full first page asks for the next one', async () => {
    h.rows = Array.from({ length: 1000 }, () => ({ court_id: 'c1', during: '["2030-01-02 02:00:00+00","2030-01-02 03:00:00+00")', status: 'confirmed', total_amount: 1 }))
    await fetchBookingsInRange('2030-01-01T00:00:00Z', '2030-01-08T00:00:00Z')
    const ranges = h.ops.filter((o) => o.table === 'bookings').flatMap((o) => o.ranges)
    expect(ranges.length).toBeGreaterThanOrEqual(2)
    expect(ranges[0]).toEqual([0, 999])
    expect(ranges[1]).toEqual([1000, 1999])
  })
})

describe('range keys (T40.4)', () => {
  it('paymentsRange sits under allEarnings and bookingsRange under allBookings, so invalidations refresh them', () => {
    const e = adminKeys.allEarnings()
    const b = adminKeys.allBookings()
    expect(adminKeys.paymentsRange('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z').slice(0, e.length)).toEqual([...e])
    expect(adminKeys.bookingsRange('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z').slice(0, b.length)).toEqual([...b])
  })
  it('the keys carry the range', () => {
    expect(JSON.stringify(adminKeys.paymentsRange('S1', 'E1'))).toContain('E1')
    expect(JSON.stringify(adminKeys.bookingsRange('S2', 'E2'))).toContain('S2')
  })
  it('bookingsRange does not collide with a bookings list key', () => {
    expect(adminKeys.bookingsRange('a', 'b')).not.toEqual(adminKeys.bookings({ status: 'all', source: 'all', date: 'a', q: '', sort: null }))
  })
})
