// T37.5: the dashboard's "Today's schedule" row shows a muted second line for a booking with extras: "Extras: Paddle × 2,
// Balls × 1" (name × quantity joined by ", "); for a group's lead (group_lead_id === id) "For the checkout: Paddle × 2"
// instead; rows without extras and the other courts of a group show nothing. 10:30 in Manila on Monday 2030-01-07.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ bookings: [] as unknown[] }))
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
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))

const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const dayPeriod = { court_id: 'c1', operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }
const PADDLE = { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 }
const BALLS = { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 }
const booking = (id: string, from: number, to: number, overrides: Record<string, unknown> = {}) => ({
  id, slot_start: at(from), slot_end: at(to), court_name: 'Court A', guest_name: `Guest ${id}`, reference_code: `CB-${id}`,
  status: 'confirmed', expires_at: null, source: 'online', extras_amount: 0, extras: [], ...overrides,
})

async function renderSchedule() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Proofs to review' })
  return within(screen.getByRole('heading', { name: /^Today's schedule/ }).closest('section')!)
}
const rowOf = (schedule: { getAllByRole: (role: string) => HTMLElement[] }, ref: string) =>
  schedule.getAllByRole('listitem').find((li: HTMLElement) => li.textContent?.includes(ref))!

describe('DashboardPage: extras in Today’s schedule', () => {
  beforeEach(() => { h.bookings = [] })

  it('shows "Extras: Paddle × 2, Balls × 1" on a booking with extras', async () => {
    h.bookings = [booking('SOLO01', 14, 15, { extras_amount: 180, extras: [PADDLE, BALLS] })]
    const schedule = await renderSchedule()
    expect(within(rowOf(schedule, 'CB-SOLO01')).getByText('Extras: Paddle × 2, Balls × 1')).toBeInTheDocument()
  })

  it('keeps the booker line as it was', async () => {
    h.bookings = [booking('SOLO01', 14, 15, { extras_amount: 180, extras: [PADDLE, BALLS] })]
    const schedule = await renderSchedule()
    expect(within(rowOf(schedule, 'CB-SOLO01')).getByText('Guest SOLO01 · CB-SOLO01')).toBeInTheDocument()
  })

  it('shows nothing about extras on a row without extras (empty, or no fields)', async () => {
    h.bookings = [
      booking('PLAIN1', 14, 15),
      booking('OLD002', 16, 17, { extras_amount: undefined, extras: undefined }),
      booking('SOLO03', 18, 19, { extras_amount: 100, extras: [PADDLE] }),
    ]
    const schedule = await renderSchedule()
    expect(within(rowOf(schedule, 'CB-PLAIN1')).queryByText(/Extras|checkout/)).not.toBeInTheDocument()
    expect(within(rowOf(schedule, 'CB-OLD002')).queryByText(/Extras|checkout/)).not.toBeInTheDocument()
    expect(within(rowOf(schedule, 'CB-SOLO03')).getByText('Extras: Paddle × 2')).toBeInTheDocument()
  })

  it('reads "For the checkout: Paddle × 2" on a group’s lead, and nothing on its other courts', async () => {
    h.bookings = [
      booking('LEAD01', 14, 15, { booking_group_id: 'g1', group_lead_id: 'LEAD01', extras_amount: 100, extras: [PADDLE] }),
      booking('PART02', 16, 17, { booking_group_id: 'g1', group_lead_id: 'LEAD01', extras_amount: 0, extras: [] }),
    ]
    const schedule = await renderSchedule()
    expect(within(rowOf(schedule, 'CB-LEAD01')).getByText('For the checkout: Paddle × 2')).toBeInTheDocument()
    expect(within(rowOf(schedule, 'CB-LEAD01')).queryByText(/^Extras:/)).not.toBeInTheDocument()
    expect(within(rowOf(schedule, 'CB-PART02')).queryByText(/Extras|checkout/)).not.toBeInTheDocument()
  })

  it('lists every extra of a group’s lead, joined by ", "', async () => {
    h.bookings = [booking('LEAD01', 14, 15, { booking_group_id: 'g1', group_lead_id: 'LEAD01', extras_amount: 180, extras: [PADDLE, BALLS] })]
    const schedule = await renderSchedule()
    expect(within(rowOf(schedule, 'CB-LEAD01')).getByText('For the checkout: Paddle × 2, Balls × 1')).toBeInTheDocument()
  })
})
