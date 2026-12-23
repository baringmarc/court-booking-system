// T57.4a: on /book, today reads "Closed" once its last slot has started. The api and catalog functions are mocked; hooks,
// React Query and the router are real. Only the clock is faked: Tuesday 2026-12-22 in Manila.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../lib/time'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../catalog/api'
import { fetchAvailability, fetchFreeSlotCounts, fetchPlatformFee, type FreeSlotCount, type Slot } from './api'
import { BookPage } from './BookPage'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchPublicSchedule: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchPlatformFee: vi.fn(), fetchFreeSlotCounts: vi.fn(),
}))

const TODAY = '2026-12-22'
const TOMORROW = '2026-12-23'
const mk = (id: string, name: string, sport: string) =>
  ({ id, name, sport, description: '', default_hourly_rate: 350, is_active: true, court_photos: [] }) as unknown as CourtWithPhotos
const COURTS = [mk('A', 'Badminton 1', 'badminton'), mk('B', 'Badminton 2', 'badminton'), mk('C', 'Pickleball 1', 'pickleball')]

/** A court's periods each day, as [first hour, closing hour]; an hour past 24 is after midnight. */
type Hours = Record<string, [number, number][]>
const USUAL: Hours = { A: [[6, 22]], B: [[6, 22]], C: [[6, 22]] }

const HOUR = 3_600_000
const at = (date: string, hour: number) => new Date(Date.parse(`${date}T00:00:00+08:00`) + hour * HOUR).toISOString()
const time = (clock: string, date = TODAY) => new Date(`${date}T${clock}+08:00`)

function schedule(hours: Hours): PublicSchedulePeriod[] {
  return COURTS.flatMap((c) => Array.from({ length: 31 }, (_, i) => addDays(TODAY, i)).flatMap((date) =>
    (hours[c.id] ?? []).map(([open, close]) => ({
      court_id: c.id, operating_date: date, period_start: at(date, open), period_end: at(date, close),
      booking_start: TODAY, booking_end: addDays(TODAY, 30),
    }))))
}

/** Today everything is taken (ended slots are past, the rest booked); other days everything is free. */
function slotsOn(hours: Hours, date: string): Slot[] {
  return COURTS.flatMap((c) => (hours[c.id] ?? []).flatMap(([open, close]) =>
    Array.from({ length: close - open }, (_, i): Slot => ({
      court_id: c.id, slot_start: at(date, open + i), slot_end: at(date, open + i + 1), price: 350,
      status: date !== TODAY ? 'free' : Date.parse(at(date, open + i + 1)) <= Date.now() ? 'past' : 'booked',
      booker_first_name: null, open_play_session_id: null, block_key: null,
    }))))
}

/** Nothing free today or tomorrow; 5 on later days. */
function countRows(from: string, to: string): FreeSlotCount[] {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
  return days.flatMap((operating_date) => ['badminton', 'pickleball'].map((sport): FreeSlotCount =>
    ({ operating_date, sport: sport as FreeSlotCount['sport'], free_slots: operating_date <= TOMORROW ? 0 : 5 })))
}

function renderPage(now: Date, hours: Hours = USUAL, search = '') {
  vi.setSystemTime(now)
  vi.mocked(fetchPublicSchedule).mockResolvedValue(schedule(hours))
  vi.mocked(fetchAvailability).mockImplementation(async (date: string) => slotsOn(hours, date))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/book${search}`]}><BookPage /></MemoryRouter>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const strip = () => screen.getByRole('group', { name: 'Date' })
const tile = (name: string) => within(strip()).getByRole('button', { name })
const findTile = async (name: string) => within(await screen.findByRole('group', { name: 'Date' })).findByRole('button', { name })
const grid = () => screen.findByRole('region', { name: 'Court times' })
const findHeader = async (name: string) => within(await grid()).findByRole('columnheader', { name })
const header = (name: string) => within(screen.getByRole('region', { name: 'Court times' })).getByRole('columnheader', { name })
const pickSport = (user: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  user.click(within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.mocked(fetchVenueSettings).mockReset()
    .mockResolvedValue({ timezone: 'Asia/Manila', currency: 'PHP', booking_window_days: 30 } as VenueSettings)
  vi.mocked(fetchCourts).mockReset().mockResolvedValue(COURTS)
  vi.mocked(fetchPublicSchedule).mockReset()
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(0)
  vi.mocked(fetchAvailability).mockReset()
  vi.mocked(fetchFreeSlotCounts).mockReset().mockImplementation(async (from: string, to: string) => countRows(from, to))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('BookPage today after its last start (T57.4a)', () => {
  // Hours end at 10 PM, so the last slot starts at 9 PM.
  it('reads Full, on the tile and the courts, when fully booked before the last start', async () => {
    renderPage(time('20:59:59'))
    expect(await findTile('Tuesday, December 22, today, full')).toBeInTheDocument()
    expect(await findHeader('Badminton 1 Full')).toBeInTheDocument()
    expect(header('Badminton 2 Full')).toBeInTheDocument()
  })

  it('reads Closed, on the tile and the courts, exactly at the last start; the tile can still be picked', async () => {
    renderPage(time('21:00:00'))
    const today = await findTile('Tuesday, December 22, today, closed')
    expect(today).toBeEnabled()
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(today.querySelector('.date-tile-count')?.textContent).toBe('Closed')
    expect(await findHeader('Badminton 1 Closed')).toBeInTheDocument()
    expect(header('Badminton 2 Closed')).toBeInTheDocument()
    // Only today: tomorrow is fully booked, not closed.
    expect(tile('Wednesday, December 23, full')).toBeInTheDocument()
  })

  it('after the hours end, the tile reads Closed from the schedule while another day’s grid is shown', async () => {
    renderPage(time('22:30:00'), USUAL, `?date=${TOMORROW}`)
    expect(await findTile('Tuesday, December 22, today, closed')).toBeEnabled()
    // Tomorrow's grid: its courts count their free slots as before.
    expect(await findHeader('Badminton 1 16 slots')).toBeInTheDocument()
  })

  it('goes by the latest court of the sport for the day, and by each court’s own last slot in the grid', async () => {
    // Badminton 1 ends at 10 PM, Badminton 2 at 8 PM (last start 7 PM).
    renderPage(time('19:30:00'), { A: [[6, 22]], B: [[6, 20]], C: [[6, 22]] })
    expect(await findTile('Tuesday, December 22, today, full')).toBeInTheDocument()
    expect(await findHeader('Badminton 2 Closed')).toBeInTheDocument()
    expect(header('Badminton 1 Full')).toBeInTheDocument()
  })

  it('a sport that ends earlier reads Closed while the other still reads Full', async () => {
    const user = renderPage(time('19:30:00'), { A: [[6, 22]], B: [[6, 22]], C: [[6, 20]] })
    expect(await findTile('Tuesday, December 22, today, full')).toBeInTheDocument()
    await pickSport(user, /^Pickleball/)
    expect(await findTile('Tuesday, December 22, today, closed')).toBeInTheDocument()
    expect(await findHeader('Pickleball 1 Closed')).toBeInTheDocument()
  })

  it('a later-ending court of another sport does not keep the day Full', async () => {
    renderPage(time('21:15:00'), { A: [[6, 22]], B: [[6, 22]], C: [[6, 24]] })
    expect(await findTile('Tuesday, December 22, today, closed')).toBeInTheDocument()
  })

  it('a day split in two periods is not over between them', async () => {
    renderPage(time('12:00:00'), { A: [[6, 10], [18, 22]], B: [[6, 10], [18, 22]], C: [[6, 22]] })
    expect(await findTile('Tuesday, December 22, today, full')).toBeInTheDocument()
    expect(await findHeader('Badminton 1 Full')).toBeInTheDocument()
  })

  // 6 AM to 2 AM: the last slot starts at 1 AM on the 23rd, still the 22nd's operating day.
  const LATE: Hours = { A: [[6, 26]], B: [[6, 26]], C: [[6, 26]] }

  it('hours past midnight: 11:30 PM is before the 1 AM last start, so Full', async () => {
    renderPage(time('23:30:00'), LATE)
    expect(await findTile('Tuesday, December 22, today, full')).toBeInTheDocument()
    expect(await findHeader('Badminton 1 Full')).toBeInTheDocument()
  })

  it('hours past midnight: from 1 AM the next morning today reads Closed', async () => {
    renderPage(time('01:00:00', TOMORROW), LATE)
    expect(await findTile('Tuesday, December 22, today, closed')).toBeInTheDocument()
    expect(await findHeader('Badminton 1 Closed')).toBeInTheDocument()
  })

  it('turns from Full to Closed within a minute while the page is open', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    renderPage(time('20:59:30'))
    expect(await findTile('Tuesday, December 22, today, full')).toBeInTheDocument()
    expect(await findHeader('Badminton 1 Full')).toBeInTheDocument()
    // No new data arrives: only the clock moves.
    vi.mocked(fetchAvailability).mockImplementation(() => new Promise(() => {}))
    vi.mocked(fetchFreeSlotCounts).mockImplementation(() => new Promise(() => {}))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(tile('Tuesday, December 22, today, closed')).toBeInTheDocument()
    expect(header('Badminton 1 Closed')).toBeInTheDocument()
  })
})
