// T37.5: the admin booking reads carry the booking's extras: SELECT adds extras_amount and the embedded booking_extras,
// and toAdminBooking maps them (amounts as numbers, extras by created_at then name). Without extras: 0 and [].
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'

const h = vi.hoisted(() => ({ selects: [] as string[], rows: [] as unknown[] }))

vi.mock('../../lib/supabase', () => {
  const builder = () => {
    const chain: Record<string, unknown> = {}
    chain.select = (columns: string) => { h.selects.push(columns); return chain }
    for (const m of ['eq', 'order', 'limit', 'in', 'or', 'overlaps', 'not']) chain[m] = () => chain
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: h.rows, error: null }).then(resolve)
    return chain
  }
  return { supabase: { from: builder, rpc: () => Promise.resolve({ data: null, error: null }) } }
})

import { fetchAdminBookings, toAdminBooking } from './api'
import { DEFAULT_FILTERS } from './bookingFilters'

type Row = Parameters<typeof toAdminBooking>[0]
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'b1', reference_code: 'CB-ONE001', court_id: 'c1', during: '["2030-01-06 23:00:00+00","2030-01-07 00:00:00+00")', status: 'confirmed',
  source: 'online', total_amount: '350.00', booking_fee: '10.00', amount_due: '540.00', expires_at: null, rejection_count: 0,
  guest_name: 'Gina Guest', guest_email: null, guest_phone: null, created_at: '2030-01-06T15:00:00+00:00', cancelled_at: null,
  cancel_reason: null, cancelled_by_venue: false, parent_booking_id: null, booking_group_id: null,
  courts: { name: 'Pickleball 1', sport: 'pickleball' }, payments: [], refunds: [], owed: [], booking_group: null,
  extras_amount: '0.00', booking_extras: [], ...overrides,
}) as unknown as Row

// Deliberately out of order: Paddle was added first, Balls and Cones at the same moment (then by name).
const embedded = [
  { name: 'Cones', quantity: 1, price: '10.00', price_unit: 'per_booking', amount: '10.00', created_at: '2030-01-06T15:00:02+00:00' },
  { name: 'Balls', quantity: 1, price: '80.00', price_unit: 'per_booking', amount: '80.00', created_at: '2030-01-06T15:00:02+00:00' },
  { name: 'Paddle', quantity: 2, price: '50.00', price_unit: 'per_hour', amount: '100.00', created_at: '2030-01-06T15:00:01+00:00' },
]

beforeEach(() => {
  h.selects.length = 0
  h.rows = []
  setCurrentVenue({ id: 'b0000000-0000-4000-8000-0000000000b1', slug: 'bay-courts', status: 'active' })
})

describe('toAdminBooking: extras', () => {
  it('maps extras_amount to a number', () => {
    expect(toAdminBooking(row({ extras_amount: '190.00', booking_extras: embedded })).extras_amount).toBe(190)
  })

  it('maps the extras with numeric amounts, by created_at then name', () => {
    const booking = toAdminBooking(row({ extras_amount: '190.00', booking_extras: embedded }))
    const picked = booking.extras!.map((e) => ({ name: e.name, quantity: e.quantity, price: e.price, price_unit: e.price_unit, amount: e.amount }))
    expect(picked).toEqual([
      { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 },
      { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 },
      { name: 'Cones', quantity: 1, price: 10, price_unit: 'per_booking', amount: 10 },
    ])
  })

  it('has extras_amount 0 and extras [] without extras', () => {
    const booking = toAdminBooking(row())
    expect(booking.extras_amount).toBe(0)
    expect(booking.extras).toEqual([])
  })

  it('has extras_amount 0 and extras [] when the row carries no extras fields', () => {
    const { extras_amount: _a, booking_extras: _e, ...old } = row() as unknown as Record<string, unknown>
    void _a
    void _e
    const booking = toAdminBooking(old as unknown as Row)
    expect(booking.extras_amount).toBe(0)
    expect(booking.extras).toEqual([])
  })

  it('keeps the rest of the mapping as it was', () => {
    expect(toAdminBooking(row({ extras_amount: '190.00', booking_extras: embedded }))).toMatchObject({
      id: 'b1', reference_code: 'CB-ONE001', court_name: 'Pickleball 1', total_amount: 350, booking_fee: 10, amount_due: 540,
    })
  })
})

describe('fetchAdminBookings: extras in the select', () => {
  it('selects extras_amount and booking_extras(name, quantity, price, price_unit, amount, created_at) in the one literal', async () => {
    await fetchAdminBookings(DEFAULT_FILTERS, 'Asia/Manila')
    expect(h.selects).toHaveLength(1)
    expect(h.selects[0]).toContain('extras_amount')
    expect(h.selects[0]).toContain('booking_extras(name, quantity, price, price_unit, amount, created_at)')
  })

  it('returns the extras on the listed bookings', async () => {
    h.rows = [row({ extras_amount: '180.00', booking_extras: embedded.slice(1) })]
    const { bookings } = await fetchAdminBookings(DEFAULT_FILTERS, 'Asia/Manila')
    expect(bookings[0].extras_amount).toBe(180)
    expect(bookings[0].extras?.map((e) => e.name)).toEqual(['Paddle', 'Balls'])
  })
})
