// T42.3: the empty day's message moved into the timeline (DayView): "No bookings today yet. <today's hours>", through the
// real DayView. The separate "No bookings today." paragraph under the grid is gone.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  courts: [] as unknown[],
  bookings: [] as unknown[],
  periods: [] as unknown[],
  bookingsError: null as Error | null,
  refetch: undefined as unknown as ReturnType<typeof vi.fn>,
}))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query(h.courts),
  useStaffSchedule: (date: string) => query(date === '2030-01-07' ? h.periods : []),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string }) => h.bookingsError
    ? { data: undefined, isPending: false, isError: true, error: h.bookingsError, refetch: h.refetch }
    : query({ bookings: filters.date === '2030-01-07' ? h.bookings : [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  // T40.4: the headline numbers read these.
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
// Court c1 is open 6 AM-10 PM (16 hourly slots) so the real DayView has a day to draw.
vi.mock('../booking/hooks', () => ({
  useAvailability: () => query(Array.from({ length: 16 }, (_, i) => ({
    court_id: 'c1', slot_start: new Date(Date.UTC(2030, 0, 7, 6 + i - 8)).toISOString(), slot_end: new Date(Date.UTC(2030, 0, 7, 7 + i - 8)).toISOString(),
    price: 350, status: 'free', booker_first_name: null, open_play_session_id: null, block_key: null,
  }))),
}))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
// 10:30 in Manila on Monday 2030-01-07.
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))

const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const booking = (id: string, from: number, to: number, court: string, guest: string) => ({
  id, slot_start: at(from), slot_end: at(to), court_name: court, guest_name: guest, reference_code: `CB-${id}`,
  status: 'confirmed', expires_at: null, source: 'online',
})
const court = { id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }
const dayPeriod = { court_id: 'c1', operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: "Today's courts" })
}
const paragraph = (text: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === text
const courtsCard = () => within(document.querySelector('section[aria-labelledby="day-view-heading"]') as HTMLElement)

describe('DashboardPage empty day (T42.3)', () => {
  beforeEach(() => {
    h.courts = [court]
    h.periods = [dayPeriod]
    h.bookings = []
    h.bookingsError = null
    h.refetch = vi.fn()
  })

  it('the empty day says "No bookings today yet." with today\'s hours, inside the Today\'s courts card', async () => {
    await renderDashboard()
    expect(await courtsCard().findByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))).toBeInTheDocument()
  })

  it('says Closed today when no court is open', async () => {
    h.periods = []
    await renderDashboard()
    expect(await courtsCard().findByText(paragraph('No bookings today yet. Closed today'))).toBeInTheDocument()
  })

  it('shows exactly one such paragraph, and the old "No bookings today." paragraph is gone', async () => {
    await renderDashboard()
    await courtsCard().findByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))
    expect(screen.getAllByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))).toHaveLength(1)
    expect(screen.queryByText(paragraph('No bookings today. Open 6 AM – 10 PM'))).not.toBeInTheDocument()
    expect(screen.queryByText(/No bookings today\./)).not.toBeInTheDocument()
  })

  it('the empty grid is collapsed behind Show full day', async () => {
    await renderDashboard()
    await courtsCard().findByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))
    expect(courtsCard().queryByRole('region', { name: 'Courts by hour' })).not.toBeInTheDocument()
    expect(courtsCard().getByRole('button', { name: 'Show full day' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('a day with bookings shows the windowed timeline and no empty message', async () => {
    h.bookings = [booking('2', 10, 11, 'Court A', 'Current Guest')]
    await renderDashboard()
    expect(await courtsCard().findByRole('region', { name: 'Courts by hour' })).toHaveClass('timeline-windowed')
    expect(screen.queryByText(/No bookings today/)).not.toBeInTheDocument()
  })
})
