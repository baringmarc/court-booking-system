// T57.4: free slots under each day of the strip, for the chosen sport. The api and catalog functions are mocked; hooks,
// React Query and the router are real. Only Date is faked: Tuesday 2026-12-22, 10 AM in Manila.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../catalog/api'
import { addDays } from '../../lib/time'
import { fetchAvailability, fetchFreeSlotCounts, fetchPlatformFee, type FreeSlotCount, type Slot } from './api'
import { BookPage } from './BookPage'
import { bookingKeys } from './hooks'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchPublicSchedule: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchPlatformFee: vi.fn(), fetchFreeSlotCounts: vi.fn(),
}))

const TZ = 'Asia/Manila'
const TODAY = '2026-12-22'
const NOW = new Date(`${TODAY}T10:00:00+08:00`)
const mk = (id: string, name: string, sport: string) =>
  ({ id, name, sport, description: '', default_hourly_rate: 350, is_active: true, court_photos: [] }) as unknown as CourtWithPhotos
const COURTS = [mk('A', 'Badminton 1', 'badminton'), mk('B', 'Badminton 2', 'badminton'), mk('C', 'Pickleball 1', 'pickleball')]

/** Hours for every court on the 31 days from today, except where `shut` says the court has none. */
function schedule(shut: (courtId: string, date: string) => boolean = () => false): PublicSchedulePeriod[] {
  return COURTS.flatMap((c) => Array.from({ length: 31 }, (_, i) => addDays(TODAY, i)).filter((d) => !shut(c.id, d)).map((date) => ({
    court_id: c.id, operating_date: date,
    period_start: new Date(`${date}T06:00:00+08:00`).toISOString(), period_end: new Date(`${date}T22:00:00+08:00`).toISOString(),
    booking_start: TODAY, booking_end: addDays(TODAY, 30),
  })))
}

const at = (date: string, hour: number) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+08:00`).toISOString()
/** 11 AM and 12 PM for each court: Badminton 2 is booked, the others are free. */
const slotsOn = (date: string, courtIds = ['A', 'B', 'C']): Slot[] => courtIds.flatMap((court_id) => [11, 12].map((h) => ({
  court_id, slot_start: at(date, h), slot_end: at(date, h + 1), price: 350, status: court_id === 'B' ? 'booked' : 'free',
  booker_first_name: null, open_play_session_id: null, block_key: null,
})))

// Badminton: the 22nd has 12, the 23rd none, the 24th 1, later days 5. Pickleball: 7 every day.
const BADMINTON: Record<string, number> = { '2026-12-22': 12, '2026-12-23': 0, '2026-12-24': 1 }
function countRows(from: string, to: string): FreeSlotCount[] {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
  return days.flatMap((operating_date): FreeSlotCount[] => [
    { operating_date, sport: 'badminton', free_slots: BADMINTON[operating_date] ?? 5 },
    { operating_date, sport: 'pickleball', free_slots: 7 },
  ])
}

let client: QueryClient
function renderPage(search = '') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/book${search}`]}><BookPage /></MemoryRouter>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const strip = () => screen.getByRole('group', { name: 'Date' })
const tiles = () => within(strip()).getAllByRole('button').filter((b) => b.classList.contains('date-tile'))
const countLines = () => tiles().map((t) => t.querySelector('.date-tile-count')?.textContent)
const tile = (name: string) => within(strip()).getByRole('button', { name })
const findTile = async (name: string) => within(await screen.findByRole('group', { name: 'Date' })).findByRole('button', { name })
const grid = () => screen.findByRole('region', { name: 'Court times' })
const countCalls = () => vi.mocked(fetchFreeSlotCounts).mock.calls
const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue({ timezone: TZ, currency: 'PHP', booking_window_days: 30 } as VenueSettings)
  vi.mocked(fetchCourts).mockReset().mockResolvedValue(COURTS)
  vi.mocked(fetchPublicSchedule).mockReset().mockResolvedValue(schedule())
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(0)
  vi.mocked(fetchAvailability).mockReset().mockImplementation(async (date: string) => slotsOn(date))
  vi.mocked(fetchFreeSlotCounts).mockReset().mockImplementation(async (from: string, to: string) => countRows(from, to))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('BookPage free slot counts (T57.4)', () => {
  it('shows 12 slots, Full and 1 slot under the days, and each tile’s name ends with its count', async () => {
    renderPage()
    const today = await findTile('Tuesday, December 22, today, 12 slots')
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(tile('Wednesday, December 23, full')).toBeEnabled()
    expect(tile('Thursday, December 24, 1 slot')).toBeEnabled()
    expect(tile('Friday, December 25, 5 slots')).toBeEnabled()
    expect(countLines().slice(0, 4)).toEqual(['12 slots', 'Full', '1 slot', '5 slots'])
    for (const t of tiles()) expect(t.querySelector('.date-tile-count')).toHaveAttribute('aria-hidden', 'true')
    // One request, for the days on the strip.
    expect(countCalls()).toEqual([['2026-12-22', '2026-12-31']])
  })

  it('shows the chosen sport’s counts, and switching sport does not ask again', async () => {
    const user = renderPage()
    await findTile('Tuesday, December 22, today, 12 slots')
    await user.click(within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name: /^Pickleball/ }))
    expect(await findTile('Tuesday, December 22, today, 7 slots')).toBeInTheDocument()
    expect(tile('Wednesday, December 23, 7 slots')).toBeInTheDocument()
    expect(countCalls()).toHaveLength(1)
  })

  it('sends the counts request only after the grid has loaded its day', async () => {
    let deliver: (slots: Slot[]) => void = () => {}
    vi.mocked(fetchAvailability).mockImplementation(() => new Promise((resolve) => { deliver = resolve }))
    renderPage()
    await screen.findByRole('group', { name: 'Date' })
    await waitFor(() => expect(fetchAvailability).toHaveBeenCalled())
    await settled()
    expect(countCalls()).toHaveLength(0)
    await act(async () => deliver(slotsOn(TODAY)))
    await waitFor(() => expect(countCalls()).toEqual([['2026-12-22', '2026-12-31']]))
  })

  it('while the counts load the days have no count, keep the line and still work', async () => {
    vi.mocked(fetchFreeSlotCounts).mockImplementation(() => new Promise(() => {}))
    const user = renderPage()
    await grid()
    await waitFor(() => expect(countCalls()).toHaveLength(1))
    expect(countLines()).toEqual(Array(10).fill(''))
    expect(tile('Tuesday, December 22, today')).toHaveAttribute('aria-pressed', 'true')
    await user.click(tile('Wednesday, December 23'))
    expect(tile('Wednesday, December 23')).toHaveAttribute('aria-pressed', 'true')
  })

  it('when the counts fail there is no message and the days still work', async () => {
    vi.mocked(fetchFreeSlotCounts).mockRejectedValue(new Error('boom'))
    const user = renderPage()
    await grid()
    await waitFor(() => expect(countCalls()).toHaveLength(1))
    await settled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/boom|try again/i)).not.toBeInTheDocument()
    expect(countLines()).toEqual(Array(10).fill(''))
    await user.click(tile('Wednesday, December 23'))
    expect(tile('Wednesday, December 23')).toHaveAttribute('aria-pressed', 'true')
    expect(await grid()).toBeInTheDocument()
  })

  it('a failed refresh takes the old counts away, with no message; the next good read brings them back', async () => {
    renderPage()
    await findTile('Tuesday, December 22, today, 12 slots')
    const refreshCounts = () => act(() => client.refetchQueries({ queryKey: bookingKeys.freeSlotCounts('2026-12-22', '2026-12-31'), exact: true }))

    vi.mocked(fetchFreeSlotCounts).mockRejectedValue(new Error('boom'))
    await refreshCounts()
    await waitFor(() => expect(countLines()).toEqual(Array(10).fill('')))
    expect(tile('Tuesday, December 22, today')).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    vi.mocked(fetchFreeSlotCounts).mockImplementation(async (from: string, to: string) => countRows(from, to))
    await refreshCounts()
    expect(await findTile('Tuesday, December 22, today, 12 slots')).toBeInTheDocument()
  })

  it('a closed day stays closed with no count', async () => {
    // Sunday December 27 has no hours on any court (nor do the later Sundays).
    vi.mocked(fetchPublicSchedule).mockResolvedValue(schedule((_, date) => new Date(`${date}T12:00Z`).getUTCDay() === 0))
    renderPage()
    await findTile('Tuesday, December 22, today, 12 slots')
    const sunday = tile('Sunday, December 27, closed')
    expect(sunday).toBeDisabled()
    expect(sunday.querySelector('.date-tile-count')?.textContent).toBe('')
  })

  it('a day the chosen sport has no hours shows no count, not Full; the other sport shows its own', async () => {
    const noBadminton = (courtId: string, date: string) => date === '2026-12-23' && courtId !== 'C'
    vi.mocked(fetchPublicSchedule).mockResolvedValue(schedule(noBadminton))
    vi.mocked(fetchAvailability).mockImplementation(async (date: string) => slotsOn(date, date === '2026-12-23' ? ['C'] : ['A', 'B', 'C']))
    const user = renderPage()
    await findTile('Tuesday, December 22, today, 12 slots')
    const wednesday = tile('Wednesday, December 23')
    expect(wednesday).toBeEnabled()
    expect(wednesday.querySelector('.date-tile-count')?.textContent).toBe('')
    await user.click(wednesday)
    expect(await screen.findByText("We're closed on this day. Please pick another date.")).toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name: /^Pickleball/ }))
    expect(await findTile('Wednesday, December 23, 7 slots')).toBeInTheDocument()
  })

  it('picking another day on the same strip keeps the counts while its grid loads, and does not ask again', async () => {
    vi.mocked(fetchAvailability).mockImplementation((date: string) =>
      date === TODAY ? Promise.resolve(slotsOn(date)) : new Promise(() => {}))
    const user = renderPage()
    await findTile('Tuesday, December 22, today, 12 slots')
    await user.click(tile('Thursday, December 24, 1 slot'))
    await settled()
    expect(countLines().slice(0, 3)).toEqual(['12 slots', 'Full', '1 slot'])
    expect(countCalls()).toHaveLength(1)
  })

  it('when the strip moves it asks again, and the days still shown keep their count meanwhile', async () => {
    vi.mocked(fetchFreeSlotCounts).mockImplementation((from: string, to: string) =>
      from === TODAY ? Promise.resolve(countRows(from, to)) : new Promise(() => {}))
    const user = renderPage('?date=2026-12-31')
    await findTile('Thursday, December 31, 5 slots')
    await user.click(within(strip()).getByRole('button', { name: 'Next day' }))
    await waitFor(() => expect(countCalls().at(-1)).toEqual(['2026-12-23', '2027-01-01']))
    await settled()
    expect(tile('Wednesday, December 23, full')).toBeInTheDocument()
    expect(tile('Thursday, December 24, 1 slot')).toBeInTheDocument()
    expect(tile('Thursday, December 31, 5 slots')).toBeInTheDocument()
    // The day that just came in has none yet.
    expect(tile('Friday, January 1').querySelector('.date-tile-count')?.textContent).toBe('')
  })

  it('reloads with the grid’s refresh 15 seconds on, not with a refresh sooner than that', async () => {
    renderPage()
    await findTile('Tuesday, December 22, today, 12 slots')
    const refreshGrid = () => act(() => client.refetchQueries({ queryKey: bookingKeys.availability(TODAY), exact: true }))

    vi.setSystemTime(new Date(NOW.getTime() + 5_000))
    await refreshGrid()
    await settled()
    expect(countCalls()).toHaveLength(1)

    vi.mocked(fetchFreeSlotCounts).mockImplementation(async (from: string, to: string) =>
      countRows(from, to).map((r) => ({ ...r, free_slots: 3 })))
    vi.setSystemTime(new Date(NOW.getTime() + 61_000))
    await refreshGrid()
    expect(await findTile('Tuesday, December 22, today, 3 slots')).toBeInTheDocument()
    expect(countCalls()).toHaveLength(2)
  })

  it('each court’s header counts its free slots, a picked one included', async () => {
    const user = renderPage()
    const region = await grid()
    const header = (name: string) => within(region).getByRole('columnheader', { name })
    expect(header('Badminton 1 2 slots')).toBeInTheDocument()
    expect(header('Badminton 2 Full')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, ₱350' }))
    expect(header('Badminton 1 2 slots')).toBeInTheDocument()
  })
})
