// T49.2: createWalkInGroup sends one create_walk_in_group call for several courts/times; both walk-in functions
// return { id, referenceCode, courts } (the group: the number of distinct courts in the returned rows, lead first).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }))
import * as api from './api'

type Group = (input: unknown) => Promise<{ id: string; referenceCode: string; courts: number }>
const createWalkInGroup = (api as unknown as { createWalkInGroup: Group }).createWalkInGroup

const single = {
  courtId: 'c1', start: '2030-01-07T03:00:00.000Z', slots: 2, name: 'Wendy', phone: '09171234567', method: 'cash' as const, amount: 800, referenceNumber: 'R1',
}
const group = {
  items: [{ courtId: 'c1', start: '2030-01-07T03:00:00.000Z', slots: 2 }, { courtId: 'c2', start: '2030-01-07T04:00:00.000Z', slots: 1 }],
  name: 'Wendy', phone: '', method: 'gcash' as const, amount: 800, referenceNumber: '',
}
const row = (id: string, court: string, code: string) => ({ booking_group_id: 'g1', court_id: court, id, reference_code: code })

beforeEach(() => { mocks.rpc.mockReset() })

describe('createWalkIn', () => {
  it('returns the booking with courts: 1', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ id: 'b1', reference_code: 'CB-AAA111' }], error: null })
    expect(await api.createWalkIn(single)).toEqual({ id: 'b1', referenceCode: 'CB-AAA111', courts: 1 })
    expect(mocks.rpc).toHaveBeenCalledWith('create_walk_in', expect.objectContaining({ p_court_id: 'c1', p_slots: 2, p_phone: '09171234567' }))
  })
})

describe('createWalkInGroup', () => {
  it('calls create_walk_in_group with the items as court_id/start/slots, and no phone or reference when blank', async () => {
    mocks.rpc.mockResolvedValue({ data: [row('b1', 'c1', 'CB-AAA111'), row('b2', 'c2', 'CB-BBB222')], error: null })
    await createWalkInGroup(group)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith('create_walk_in_group', {
      p_items: [{ court_id: 'c1', start: '2030-01-07T03:00:00.000Z', slots: 2 }, { court_id: 'c2', start: '2030-01-07T04:00:00.000Z', slots: 1 }],
      p_name: 'Wendy', p_phone: undefined, p_method: 'gcash', p_amount: 800, p_reference_number: undefined,
    })
  })

  it('sends a phone and reference when given', async () => {
    mocks.rpc.mockResolvedValue({ data: [row('b1', 'c1', 'CB-AAA111')], error: null })
    await createWalkInGroup({ ...group, phone: '09171234567', referenceNumber: 'R9' })
    expect(mocks.rpc).toHaveBeenCalledWith('create_walk_in_group', expect.objectContaining({ p_phone: '09171234567', p_reference_number: 'R9' }))
  })

  it('returns the lead (first row) and counts distinct courts', async () => {
    mocks.rpc.mockResolvedValue({ data: [row('b1', 'c1', 'CB-AAA111'), row('b2', 'c2', 'CB-BBB222'), row('b3', 'c1', 'CB-CCC333')], error: null })
    expect(await createWalkInGroup(group)).toEqual({ id: 'b1', referenceCode: 'CB-AAA111', courts: 2 })
  })

  it('counts one court when every row is on the same court', async () => {
    mocks.rpc.mockResolvedValue({ data: [row('b1', 'c1', 'CB-AAA111'), row('b2', 'c1', 'CB-BBB222')], error: null })
    expect((await createWalkInGroup(group)).courts).toBe(1)
  })

  it('throws when no rows come back', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null })
    await expect(createWalkInGroup(group)).rejects.toThrow('The walk-in could not be recorded.')
  })

  it('keeps the RPC error and its hint', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Badminton 2: that time is taken.', code: 'P0001', hint: 'slot_unavailable' } })
    await expect(createWalkInGroup(group)).rejects.toMatchObject({ message: 'Badminton 2: that time is taken.', hint: 'slot_unavailable' })
  })
})
