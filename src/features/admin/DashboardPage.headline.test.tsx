// T40.4/T42.4: the Today view carries Today at a glance (three figures) last, where the four summary cards were; Insights shows none.
// Asia/Manila, Monday 2030-01-07, 10:30.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ stage: 'ready' as 'ready' | 'loading' | 'error', bookings: [] as unknown[] }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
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

const GLANCE = 'Today at a glance'
const FIGURES = ['Payments received today', 'Bookings today', 'Occupancy today']
const T40_CARDS = ['Collected so far today', 'Collected this month']
const OLD_CARDS = ['Proofs to review', "Today's bookings", 'Next booking', 'Refunds owed']

async function renderDashboard(entry = '/admin') {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[entry]}><DashboardPage /></MemoryRouter>)
}

describe('DashboardPage headline numbers (T40.4)', () => {
  beforeEach(() => { h.stage = 'ready'; h.bookings = [] })

  it('the Today view shows Today at a glance with its three figures and none of the old cards', async () => {
    await renderDashboard()
    expect(await screen.findByRole('heading', { level: 2, name: GLANCE })).toBeInTheDocument()
    for (const name of FIGURES) expect(await screen.findByRole('heading', { level: 3, name })).toBeInTheDocument()
    for (const name of T40_CARDS) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
    for (const name of OLD_CARDS) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
  })

  it('shows Courts now, then Today\'s courts, then Today at a glance last', async () => {
    await renderDashboard()
    await screen.findByRole('heading', { level: 3, name: 'Bookings today' })
    const names = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)
    expect(names).toEqual(['Courts now', "Today's courts", GLANCE])
  })

  it('while the schedule loads, the page shows Today at a glance with its three figure titles as placeholders', async () => {
    h.stage = 'loading'
    await renderDashboard()
    expect(await screen.findByRole('heading', { level: 2, name: GLANCE })).toBeInTheDocument()
    for (const name of FIGURES) expect(await screen.findByRole('heading', { level: 3, name })).toBeInTheDocument()
    for (const name of OLD_CARDS) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
  })

  it('the Insights view shows no headline cards', async () => {
    await renderDashboard('/admin?view=insights')
    expect(await screen.findByRole('heading', { name: 'Earnings' })).toBeInTheDocument()
    for (const name of [GLANCE, ...FIGURES, ...T40_CARDS, ...OLD_CARDS]) expect(screen.queryByRole('heading', { name, hidden: false })).not.toBeInTheDocument()
  })
})
