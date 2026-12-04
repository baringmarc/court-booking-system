// T40.4: the Today view carries the four headline cards where the four summary cards were; Insights shows none.
// Asia/Manila, Monday 2030-01-07, 10:30.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ stage: 'ready' as 'ready' | 'loading' | 'error', bookings: [] as unknown[] }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query([{ id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }]),
  useStaffSchedule: () => h.stage === 'loading'
    ? { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    : query([{ court_id: 'c1', operating_date: '2030-01-07', period_start: new Date(Date.UTC(2030, 0, 6, 22)).toISOString(), period_end: new Date(Date.UTC(2030, 0, 7, 14)).toISOString() }]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string }) => query({ bookings: filters.date === '2030-01-07' ? h.bookings : [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => <h2>Earnings</h2> }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))

const NEW_CARDS = ['Collected so far today', 'Bookings today', 'Occupancy today', 'Collected this month']
const OLD_CARDS = ['Proofs to review', "Today's bookings", 'Next booking', 'Refunds owed']

async function renderDashboard(entry = '/admin') {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[entry]}><DashboardPage /></MemoryRouter>)
}

describe('DashboardPage headline numbers (T40.4)', () => {
  beforeEach(() => { h.stage = 'ready'; h.bookings = [] })

  it('the Today view shows the four headline cards and none of the old four', async () => {
    await renderDashboard()
    for (const name of NEW_CARDS) expect(await screen.findByRole('heading', { level: 2, name })).toBeInTheDocument()
    for (const name of OLD_CARDS) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
  })

  it('shows the headline cards, then Courts now, then Today\'s courts', async () => {
    await renderDashboard()
    await screen.findByRole('heading', { name: 'Bookings today' })
    const names = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)
    expect(names).toEqual([...NEW_CARDS, 'Courts now', "Today's courts"])
  })

  it('while the schedule loads, the page shows the four new card titles as placeholders', async () => {
    h.stage = 'loading'
    await renderDashboard()
    for (const name of NEW_CARDS) expect(await screen.findByRole('heading', { level: 2, name })).toBeInTheDocument()
    for (const name of OLD_CARDS) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
  })

  it('the Insights view shows no headline cards', async () => {
    await renderDashboard('/admin?view=insights')
    expect(await screen.findByRole('heading', { name: 'Earnings' })).toBeInTheDocument()
    for (const name of [...NEW_CARDS, ...OLD_CARDS]) expect(screen.queryByRole('heading', { name, hidden: false })).not.toBeInTheDocument()
  })
})
