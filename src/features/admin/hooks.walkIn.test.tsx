// T49.2: useCreateWalkIn sends a group input (has `items`) to createWalkInGroup, anything else to createWalkIn, and
// still refreshes bookings and earnings afterwards.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import * as api from './api'
import { adminKeys } from './api'
import { useCreateWalkIn } from './hooks'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), createWalkIn: vi.fn(), createWalkInGroup: vi.fn() }))
const createWalkIn = api.createWalkIn as unknown as Mock
const createWalkInGroup = (api as unknown as { createWalkInGroup: Mock }).createWalkInGroup

const base = { name: 'Wendy', phone: '', method: 'cash', amount: 800, referenceNumber: '' }
const single = { ...base, courtId: 'c1', start: '2030-01-07T03:00:00.000Z', slots: 1 }
const group = { ...base, items: [{ courtId: 'c1', start: '2030-01-07T03:00:00.000Z', slots: 1 }, { courtId: 'c2', start: '2030-01-07T03:00:00.000Z', slots: 1 }] }

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { invalidate, wrapper }
}

describe('useCreateWalkIn', () => {
  beforeEach(() => {
    createWalkIn.mockReset().mockResolvedValue({ id: 'b1', referenceCode: 'CB-AAA111', courts: 1 })
    createWalkInGroup.mockReset().mockResolvedValue({ id: 'b1', referenceCode: 'CB-GGG111', courts: 2 })
  })

  it('a single-court input calls createWalkIn only', async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useCreateWalkIn(), { wrapper })
    await act(async () => { await result.current.mutateAsync(single as never) })
    expect(createWalkIn).toHaveBeenCalledWith(single)
    expect(createWalkInGroup).not.toHaveBeenCalled()
  })

  it('an input with items calls createWalkInGroup only, and returns its result', async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useCreateWalkIn(), { wrapper })
    let out: unknown
    await act(async () => { out = await result.current.mutateAsync(group as never) })
    expect(createWalkInGroup).toHaveBeenCalledWith(group)
    expect(createWalkIn).not.toHaveBeenCalled()
    expect(out).toEqual({ id: 'b1', referenceCode: 'CB-GGG111', courts: 2 })
  })

  it('refreshes bookings and earnings after a group walk-in', async () => {
    const { wrapper, invalidate } = setup()
    const { result } = renderHook(() => useCreateWalkIn(), { wrapper })
    await act(async () => { await result.current.mutateAsync(group as never) })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.allBookings() })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.allEarnings() })
  })
})
