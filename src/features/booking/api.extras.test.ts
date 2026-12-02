// T37.3: the checkout reads the venue's active extras and sends the chosen ones (extra id and quantity, never a price)
// to create_booking / create_booking_group as p_extras; with no extras the calls are unchanged (SPEC §5 rule 11, §6).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'

const h = vi.hoisted(() => ({
  chain: [] as [string, unknown[]][],
  rpcs: [] as [string, Record<string, unknown>][],
  rows: [] as unknown[],
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.chain.push(['from', [table]])
      const chain: Record<string, unknown> = {}
      for (const name of ['select', 'eq', 'order', 'neq', 'in', 'is', 'limit']) {
        chain[name] = (...args: unknown[]) => { h.chain.push([name, args]); return chain }
      }
      chain.then = (resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: h.rows, error: null }).then(resolve, reject)
      return chain
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      h.rpcs.push([name, args])
      const data = name === 'create_booking_group'
        ? [{ booking_group_id: 'g1', id: 'b1', reference_code: 'CB-LEAD01', court_id: 'c1', guest_token: 'tok' }]
        : [{ id: 'b1', reference_code: 'CB-ONE001', guest_token: 'tok' }]
      return Promise.resolve({ data, error: null })
    },
  },
}))

import { createBooking, createBookingGroup, fetchPublicExtras } from './api'

const VENUE = { id: 'b0000000-0000-4000-8000-0000000000b1', slug: 'bay-courts', status: 'active' as const }

beforeEach(() => {
  h.chain.length = 0
  h.rpcs.length = 0
  h.rows = []
  setCurrentVenue(VENUE)
})

describe('fetchPublicExtras', () => {
  it("reads the current venue's active venue_extras in sort order, then created_at, then id", async () => {
    const row = { id: 'e1', name: 'Paddle', price: 50, price_unit: 'per_hour', stock: 4, sports: null, active: true, sort_order: 0, venue_id: VENUE.id }
    h.rows = [row]
    await expect(fetchPublicExtras()).resolves.toEqual([row])
    expect(h.chain[0]).toEqual(['from', ['venue_extras']])
    expect(h.chain).toContainEqual(['eq', ['venue_id', VENUE.id]])
    expect(h.chain).toContainEqual(['eq', ['active', true]])
    const orders = h.chain.filter(([name]) => name === 'order').map(([, args]) => args[0])
    expect(orders).toEqual(['sort_order', 'created_at', 'id'])
  })
})

describe('createBooking with extras', () => {
  const base = { courtId: 'c1', start: '2030-01-06T23:00:00.000Z', slots: 2, contact: { name: 'Gina', email: 'g@example.com' } }

  it('sends the chosen extras as p_extras [{extra_id, quantity}] and no price', async () => {
    await createBooking({ ...base, extras: [{ extraId: 'e1', quantity: 2 }, { extraId: 'e2', quantity: 1 }] })
    expect(h.rpcs[0][0]).toBe('create_booking')
    expect(h.rpcs[0][1].p_extras).toEqual([{ extra_id: 'e1', quantity: 2 }, { extra_id: 'e2', quantity: 1 }])
    expect(JSON.stringify(h.rpcs[0][1])).not.toMatch(/price|amount/)
    expect(h.rpcs[0][1]).toMatchObject({ p_court_id: 'c1', p_slots: 2, p_guest_name: 'Gina' })
  })

  it('omits p_extras when there are no extras (missing or empty list)', async () => {
    await createBooking(base)
    await createBooking({ ...base, extras: [] })
    expect(h.rpcs).toHaveLength(2)
    for (const [, args] of h.rpcs) expect(Object.keys(args)).not.toContain('p_extras')
  })
})

describe('createBookingGroup with extras', () => {
  const items = [
    { courtId: 'c1', start: '2030-01-06T23:00:00.000Z', slots: 2 },
    { courtId: 'c2', start: '2030-01-07T06:00:00.000Z', slots: 1 },
  ]

  it('sends the chosen extras as p_extras [{extra_id, quantity}] and no price', async () => {
    await createBookingGroup({ items, extras: [{ extraId: 'e1', quantity: 3 }] })
    expect(h.rpcs[0][0]).toBe('create_booking_group')
    expect(h.rpcs[0][1].p_extras).toEqual([{ extra_id: 'e1', quantity: 3 }])
    expect(JSON.stringify(h.rpcs[0][1])).not.toMatch(/"price|amount/)
    expect(h.rpcs[0][1].p_items).toHaveLength(2)
  })

  it('omits p_extras when there are no extras (missing or empty list)', async () => {
    await createBookingGroup({ items })
    await createBookingGroup({ items, extras: [] })
    expect(h.rpcs).toHaveLength(2)
    for (const [, args] of h.rpcs) expect(Object.keys(args)).not.toContain('p_extras')
  })
})
