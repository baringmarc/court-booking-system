// T57.4: the day counts come from get_free_slot_counts, asked for the current venue's slug; an error is an ApiError.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'
import { ApiError } from '../../lib/queryClient'

const h = vi.hoisted(() => ({
  calls: [] as { fn: string; args: unknown }[],
  result: { data: [] as unknown, error: null as null | { message: string; code: string; hint: string } },
}))
vi.mock('../../lib/supabase', () => ({
  supabase: { rpc: (fn: string, args: unknown) => { h.calls.push({ fn, args }); return Promise.resolve(h.result) } },
}))

import { fetchFreeSlotCounts, type FreeSlotCount } from './api'

const VENUE = { id: 'b0000000-0000-4000-8000-0000000000b1', slug: 'bay-courts', status: 'active' as const }
const rows: FreeSlotCount[] = [
  { operating_date: '2030-05-01', sport: 'badminton', free_slots: 12 },
  { operating_date: '2030-05-01', sport: 'tennis', free_slots: 0 },
]

beforeEach(() => {
  h.calls.length = 0
  h.result = { data: rows, error: null }
  setCurrentVenue(VENUE)
})

describe('fetchFreeSlotCounts (T57.4)', () => {
  it('asks get_free_slot_counts for the range with the current venue slug and returns the rows', async () => {
    await expect(fetchFreeSlotCounts('2030-05-01', '2030-05-10')).resolves.toEqual(rows)
    expect(h.calls).toEqual([
      { fn: 'get_free_slot_counts', args: { p_from: '2030-05-01', p_to: '2030-05-10', p_venue_slug: 'bay-courts' } },
    ])
  })

  it('throws an ApiError with the code and hint when the RPC fails', async () => {
    h.result = { data: null, error: { message: 'Choose 1 to 10 dates, in order.', code: 'P0001', hint: 'invalid_input' } }
    const error = await fetchFreeSlotCounts('2030-05-10', '2030-05-01').then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'P0001', hint: 'invalid_input' })
  })
})
