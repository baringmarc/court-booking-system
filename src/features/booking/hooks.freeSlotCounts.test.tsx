// T57.4: when the strip's counts are asked for. Never before the grid has loaded its day; again when the range changes,
// and when the grid's data is newer than the counts by 15 seconds or more. Only Date is faked, so "newer by" is exact.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchFreeSlotCounts } from './api'
import { bookingKeys, useFreeSlotCounts } from './hooks'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchFreeSlotCounts: vi.fn() }))

const T = Date.parse('2030-01-07T10:00:00+08:00')
const FROM = '2030-01-07'
const TO = '2030-01-16'
type Props = { from: string; to: string; gridUpdatedAt: number }

function setup(initialProps: Props) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const hook = renderHook(({ from, to, gridUpdatedAt }: Props) => useFreeSlotCounts(from, to, gridUpdatedAt), { wrapper, initialProps })
  return { client, ...hook }
}

/** Long enough for a request that was going to be sent to be sent. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 80))
const calls = () => vi.mocked(fetchFreeSlotCounts).mock.calls

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T)
  vi.mocked(fetchFreeSlotCounts).mockReset().mockResolvedValue([])
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useFreeSlotCounts (T57.4)', () => {
  it('its key starts with all availability, so what reloads availability reloads the counts', () => {
    const all = bookingKeys.allAvailability()
    const key = bookingKeys.freeSlotCounts(FROM, TO)
    expect(key.slice(0, all.length)).toEqual([...all])
    expect(JSON.stringify(key)).toContain(FROM)
    expect(JSON.stringify(key)).toContain(TO)
    expect(key).not.toEqual(bookingKeys.availability(FROM))
  })

  it('asks nothing while the grid has no data, then asks once for the range', async () => {
    const { rerender } = setup({ from: FROM, to: TO, gridUpdatedAt: 0 })
    await settled()
    expect(calls()).toHaveLength(0)
    rerender({ from: FROM, to: TO, gridUpdatedAt: T })
    await waitFor(() => expect(calls()).toEqual([[FROM, TO]]))
  })

  it('asks again when the first day of the range changes', async () => {
    const { rerender } = setup({ from: FROM, to: TO, gridUpdatedAt: T })
    await waitFor(() => expect(calls()).toHaveLength(1))
    rerender({ from: '2030-01-08', to: '2030-01-17', gridUpdatedAt: T })
    await waitFor(() => expect(calls()).toEqual([[FROM, TO], ['2030-01-08', '2030-01-17']]))
  })

  it('does not ask again for grid data less than 15 seconds newer, and does at 15 seconds', async () => {
    const { rerender } = setup({ from: FROM, to: TO, gridUpdatedAt: T })
    await waitFor(() => expect(calls()).toHaveLength(1))
    await settled()

    vi.setSystemTime(T + 14_999)
    rerender({ from: FROM, to: TO, gridUpdatedAt: T + 14_999 })
    await settled()
    expect(calls()).toHaveLength(1)

    vi.setSystemTime(T + 15_000)
    rerender({ from: FROM, to: TO, gridUpdatedAt: T + 15_000 })
    await waitFor(() => expect(calls()).toHaveLength(2))
    await settled()
    expect(calls(), 'one request per refresh of the grid').toHaveLength(2)
  })

  it('reloads when availability is invalidated, as after a booking', async () => {
    const { client } = setup({ from: FROM, to: TO, gridUpdatedAt: T })
    await waitFor(() => expect(calls()).toHaveLength(1))
    await client.invalidateQueries({ queryKey: bookingKeys.allAvailability() })
    await waitFor(() => expect(calls()).toHaveLength(2))
  })
})
