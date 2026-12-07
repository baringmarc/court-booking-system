// T43.1: the venues where the user's own venue_members row has role 'owner'.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  rows: [] as { venue_id: string }[],
  error: null as { message: string } | null,
  tables: [] as string[],
  eqs: [] as [string, unknown][],
}))

vi.mock('../../lib/supabase', () => {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit']) chain[m] = () => chain
  chain.eq = (column: string, value: unknown) => { h.eqs.push([column, value]); return chain }
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: h.error ? null : h.rows, error: h.error }).then(resolve)
  return { supabase: { from: (table: string) => { h.tables.push(table); return chain } } }
})

import { fetchOwnerVenueIds } from './api'

beforeEach(() => {
  h.rows = []
  h.error = null
  h.tables.length = 0
  h.eqs.length = 0
})

describe('fetchOwnerVenueIds (T43.1)', () => {
  it("returns the venue ids of the user's owner rows, filtered to that user and the owner role", async () => {
    h.rows = [{ venue_id: 'venue-a' }, { venue_id: 'venue-b' }]
    await expect(fetchOwnerVenueIds('u1')).resolves.toEqual(['venue-a', 'venue-b'])
    expect(h.tables).toEqual(['venue_members'])
    expect(h.eqs).toContainEqual(['user_id', 'u1'])
    expect(h.eqs).toContainEqual(['role', 'owner'])
  })

  it('returns an empty list when the user owns nothing', async () => {
    await expect(fetchOwnerVenueIds('u1')).resolves.toEqual([])
  })

  it('throws when the query fails', async () => {
    h.error = { message: 'boom' }
    await expect(fetchOwnerVenueIds('u1')).rejects.toBeTruthy()
  })
})
