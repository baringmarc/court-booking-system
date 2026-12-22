// T57.3, from its review: picks belong to one day, also when the day changes through a link rather than the date strip,
// and focus stays on the page when the last pick goes. The api.ts and catalog functions are mocked; the rest is real.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { addDays, todayInZone } from '../../lib/time'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type VenueSettings,
} from '../catalog/api'
import { fetchAvailability, fetchPlatformFee } from './api'
import { BookPage } from './BookPage'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchCourts: vi.fn(), fetchPublicSchedule: vi.fn(), fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchPlatformFee: vi.fn(), fetchFreeSlotCounts: vi.fn(async () => []),
}))

const TZ = 'Asia/Manila'
const today = todayInZone(TZ)
const later = addDays(today, 3)
const at = (date: string, hour: number) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+08:00`).toISOString()

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockResolvedValue({ timezone: TZ, currency: 'PHP', booking_window_days: 30 } as VenueSettings)
  vi.mocked(fetchCourts).mockResolvedValue([
    { id: 'A', name: 'Badminton 1', sport: 'badminton', description: '', is_active: true, court_photos: [] } as unknown as CourtWithPhotos,
  ])
  vi.mocked(fetchPublicSchedule).mockResolvedValue(Array.from({ length: 8 }, (_, i) => addDays(today, i)).map((date) => ({
    court_id: 'A', operating_date: date, period_start: at(date, 0), period_end: at(addDays(date, 1), 0), booking_start: today, booking_end: addDays(today, 7),
  })))
  vi.mocked(fetchPlatformFee).mockResolvedValue(0)
  vi.mocked(fetchAvailability).mockImplementation(async (date: string) => [10, 12].map((h) => ({
    court_id: 'A', slot_start: at(date, h), slot_end: at(date, h + 1), price: 350, status: 'free',
    booker_first_name: null, open_play_session_id: null, block_key: null,
  })))
})

async function pickOnLaterDay() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/book?date=${later}`]}>
        <Link to="/book">Plain link</Link>
        <BookPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /^Badminton 1, 10 AM/ }))
  return { user, bar: screen.getByRole('region', { name: 'Your selection' }) }
}

it('a link that changes the day clears the picks and never says they were taken', async () => {
  const { user } = await pickOnLaterDay()
  await user.click(screen.getByRole('link', { name: 'Plain link' }))
  expect(await screen.findByRole('button', { name: /^Badminton 1, 10 AM/ })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByRole('region', { name: 'Your selection' })).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it.each([['Clear', 'Clear'], ['Remove, on the last time', 'Remove Badminton 1, 10 AM–11 AM']])(
  '%s takes the bar away and moves focus to the court times', async (_, name) => {
    const { user, bar } = await pickOnLaterDay()
    await user.click(within(bar).getByRole('button', { name }))
    expect(bar).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Court times' })).toHaveFocus()
  })
