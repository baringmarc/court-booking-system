// T37.5: fetchMyBookings selects booking_extras(id) and returns extras_count = the booking's number of distinct extras.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'

const h = vi.hoisted(() => ({ selects: [] as string[], rows: [] as unknown[] }))

vi.mock('../../lib/supabase', () => {
  const builder = () => {
    const chain: Record<string, unknown> = {}
    chain.select = (columns: string) => { h.selects.push(columns); return chain }
    for (const m of ['eq', 'order', 'limit']) chain[m] = () => chain
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: h.rows, error: null }).then(resolve)
    return chain
  }
  return { supabase: { from: builder } }
})

import { fetchMyBookings } from './api'

const row = (id: string, extras: { id: string }[]) => ({
  id, reference_code: `CB-${id}`, during: '["2030-01-06 23:00:00+00","2030-01-07 00:00:00+00")', status: 'confirmed', expires_at: null,
  amount_due: '540.00', parent_booking_id: null, created_at: '2030-01-01T00:00:00+00:00', booking_group_id: null,
  courts: { name: 'Pickleball 1', sport: 'pickleball' }, booking_extras: extras,
})

beforeEach(() => {
  h.selects.length = 0
  h.rows = [row('TWO001', [{ id: 'x1' }, { id: 'x2' }]), row('ONE002', [{ id: 'x3' }]), row('NONE03', [])]
  setCurrentVenue({ id: 'venue-a', slug: 'a-venue', status: 'active' })
})

describe('fetchMyBookings: extras_count (T37.5)', () => {
  it('selects the embedded booking_extras(id)', async () => {
    await fetchMyBookings('u1')
    expect(h.selects[0]).toContain('booking_extras(id)')
  })

  it('returns the number of extras rows on each booking, 0 for none', async () => {
    const rows = await fetchMyBookings('u1')
    expect(rows.map((r) => [r.reference_code, r.extras_count])).toEqual([['CB-TWO001', 2], ['CB-ONE002', 1], ['CB-NONE03', 0]])
  })

  it('keeps the other fields as they were', async () => {
    const [first] = await fetchMyBookings('u1')
    expect(first).toMatchObject({ court_name: 'Pickleball 1', amount_due: 540, status: 'confirmed', booking_group_id: null })
  })
})
