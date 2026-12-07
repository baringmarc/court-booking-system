// T40.4: the range reads behind the headline numbers, and that they refresh with the data they show.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'
import { adminKeys, fetchBookingsInRange, fetchPaymentsForExport } from './api'
import { useBookingsInRange, usePaymentsInRange } from './hooks'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchBookingsInRange: vi.fn(), fetchPaymentsForExport: vi.fn() }))

const S = '2030-01-06T16:00:00.000Z'
const E = '2030-01-07T08:00:00.000Z'

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, wrapper }
}

describe('range hooks (T40.4)', () => {
  beforeEach(() => {
    setCurrentVenue({ id: 'venue-a', slug: 'a-venue', status: 'active' })
    vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue([])
    vi.mocked(fetchPaymentsForExport).mockReset().mockResolvedValue([])
  })

  it('usePaymentsInRange reads payments for the range', async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => usePaymentsInRange(S, E), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fetchPaymentsForExport).toHaveBeenCalledWith(S, E)
  })

  it('useBookingsInRange reads bookings for the range', async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useBookingsInRange(S, E), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fetchBookingsInRange).toHaveBeenCalledWith(S, E)
  })

  it('enabled = false reads nothing', async () => {
    const { wrapper } = setup()
    renderHook(() => usePaymentsInRange(S, E, false), { wrapper })
    renderHook(() => useBookingsInRange(S, E, false), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchPaymentsForExport).not.toHaveBeenCalled()
    expect(fetchBookingsInRange).not.toHaveBeenCalled()
  })

  it('both reads are fresh for 30 seconds', async () => {
    const { client, wrapper } = setup()
    const { result } = renderHook(() => usePaymentsInRange(S, E), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(client.getQueryCache().find({ queryKey: adminKeys.paymentsRange(S, E) })?.isStale()).toBe(false)
    const b = renderHook(() => useBookingsInRange(S, E), { wrapper })
    await waitFor(() => expect(b.result.current.isSuccess).toBe(true))
    expect(client.getQueryCache().find({ queryKey: adminKeys.bookingsRange(S, E) })?.isStale()).toBe(false)
  })

  it('invalidating allEarnings refreshes the payments read and allBookings the bookings read', async () => {
    const { client, wrapper } = setup()
    const p = renderHook(() => usePaymentsInRange(S, E), { wrapper })
    const b = renderHook(() => useBookingsInRange(S, E), { wrapper })
    await waitFor(() => expect(p.result.current.isSuccess && b.result.current.isSuccess).toBe(true))
    await client.invalidateQueries({ queryKey: adminKeys.allEarnings() })
    await waitFor(() => expect(fetchPaymentsForExport).toHaveBeenCalledTimes(2))
    await client.invalidateQueries({ queryKey: adminKeys.allBookings() })
    await waitFor(() => expect(fetchBookingsInRange).toHaveBeenCalledTimes(2))
  })
})
