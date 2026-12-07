// T37.5 / T40.2: the extras line ("Extras: Paddle × 2, Balls × 1", "For the checkout: …" on a group lead) now lives in
// DayView (see DayView.test.tsx). The dashboard hands DayView the day's bookings with their extras fields intact,
// passes `now`, and no longer has a "Today's schedule" section. 10:30 in Manila on Monday 2030-01-07.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ bookings: [] as unknown[], dayView: undefined as undefined | { bookings: Record<string, unknown>[]; now?: Date } }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

// T43.1: these pages read the user's role; render them as an owner.
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query([{ id: 'c1', name: 'Court A', sport: 'pickleball', is_active: true }]),
  useStaffSchedule: (date: string) => query(date === '2030-01-07' ? [dayPeriod] : []),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string }) => query({ bookings: filters.date === '2030-01-07' ? h.bookings : [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  // T40.4: the headline numbers read these.
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))
vi.mock('./DayView', () => ({
  DayView: (props: { bookings: Record<string, unknown>[]; now?: Date }) => { h.dayView = props; return <p>day view</p> },
}))

const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const dayPeriod = { court_id: 'c1', operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }
const PADDLE = { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 }
const BALLS = { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 }
const booking = (id: string, from: number, to: number, overrides: Record<string, unknown> = {}) => ({
  id, slot_start: at(from), slot_end: at(to), court_name: 'Court A', guest_name: `Guest ${id}`, reference_code: `CB-${id}`,
  status: 'confirmed', expires_at: null, source: 'online', extras_amount: 0, extras: [], ...overrides,
})

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Bookings today' })
  await screen.findByText('day view')
}

describe('DashboardPage: extras reach the courts timeline', () => {
  beforeEach(() => { h.bookings = []; h.dayView = undefined })

  it('passes DayView the day\'s bookings with their extras and group fields', async () => {
    h.bookings = [
      booking('SOLO01', 14, 15, { extras_amount: 180, extras: [PADDLE, BALLS] }),
      booking('LEAD01', 16, 17, { booking_group_id: 'g1', group_lead_id: 'LEAD01', extras_amount: 100, extras: [PADDLE] }),
    ]
    await renderDashboard()
    const rows = h.dayView!.bookings
    expect(rows.map((b) => b.id).sort()).toEqual(['LEAD01', 'SOLO01'])
    expect(rows.find((b) => b.id === 'SOLO01')).toMatchObject({ reference_code: 'CB-SOLO01', extras: [PADDLE, BALLS] })
    expect(rows.find((b) => b.id === 'LEAD01')).toMatchObject({ booking_group_id: 'g1', group_lead_id: 'LEAD01', extras: [PADDLE], status: 'confirmed', source: 'online' })
  })

  it('passes DayView the current time as now (10:30 in Manila)', async () => {
    h.bookings = [booking('SOLO01', 14, 15)]
    await renderDashboard()
    expect(h.dayView!.now).toEqual(new Date('2030-01-07T02:30:00.000Z'))
  })

  it('has no "Today\'s schedule" section and no extras lines of its own', async () => {
    h.bookings = [booking('SOLO01', 14, 15, { extras_amount: 180, extras: [PADDLE, BALLS] })]
    await renderDashboard()
    expect(screen.queryByRole('heading', { name: /Today's schedule/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Extras:/)).not.toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })
})
