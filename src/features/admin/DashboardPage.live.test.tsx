// T40.3: the dashboard's Today's courts section carries the live court cards and Needs attention above and beside the timeline.
// Manila is UTC+8; now is 10:30 on Monday 2030-01-07.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  status: 'active' as string,
  courts: [] as unknown[],
  bookings: [] as unknown[],
  slots: [] as unknown[],
  availability: 'ready' as 'ready' | 'loading' | 'error',
  proofs: 0,
  refunds: 0,
}))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: h.status }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query(h.courts),
  useStaffSchedule: () => query([{ court_id: 'c1', operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string }) => query({ bookings: filters.date === '2030-01-07' ? h.bookings : [] }),
  useProofQueueCount: () => query(h.proofs),
  useRefundsOwedCount: () => query(h.refunds),
  // T40.4: the headline numbers read these.
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({
  useAvailability: () => h.availability === 'loading'
    ? { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    : h.availability === 'error'
      ? { data: undefined, isPending: false, isError: true, error: new Error('availability boom'), refetch: vi.fn() }
      : query(h.slots),
}))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([{ id: 's1', title: 'Friday Doubles' }]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))
vi.mock('./SetupChecklist', () => ({ SetupChecklist: () => <h2>Set up your venue</h2> }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))

function at(hour: number) { return new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString() }
const booking = (id: string, from: number, to: number, court: string, guest: string, status = 'confirmed') => ({
  id, slot_start: at(from), slot_end: at(to), court_name: court, guest_name: guest, reference_code: `CB-${id}`,
  status, expires_at: null, source: 'online',
})
const courtA = { id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }
const courtB = { id: 'c2', name: 'Court B', sport: 'tennis', is_active: true }

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Bookings today' })
}
const section = () => within(document.querySelector('section[aria-labelledby="day-view-heading"]') as HTMLElement)

describe('DashboardPage live cards (T40.3)', () => {
  beforeEach(() => {
    h.status = 'active'
    h.courts = [courtA, courtB]
    h.bookings = [booking('1', 10, 11, 'Court A', 'Current Guest')]
    h.slots = []
    h.availability = 'ready'
    h.proofs = 0
    h.refunds = 0
  })

  it('shows the summary and a card per court in the Court status region, above the day view', async () => {
    await renderDashboard()
    const s = section()
    const region = await s.findByRole('region', { name: 'Court status' })
    expect(within(region).getAllByRole('heading', { level: 3 }).map((x) => x.textContent)).toEqual(['Court A', 'Court B'])
    expect(within(region).getByText('In use')).toBeInTheDocument()
    expect(within(region).getByText('Current Guest')).toBeInTheDocument()
    expect(within(region).getByText('Free now')).toBeInTheDocument()
    expect(s.getByText((_, el) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === '1 in use · 1 free · next free: Court A at 11 AM')).toBeInTheDocument()
    expect(region.compareDocumentPosition(s.getByText('day view')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows Needs attention (h3) inside Today\'s courts with the empty state', async () => {
    await renderDashboard()
    expect(await section().findByRole('heading', { level: 3, name: 'Needs attention' })).toBeInTheDocument()
    expect(section().getByText('Nothing needs you right now.')).toBeInTheDocument()
  })

  it('Needs attention lists the proofs and refunds counts and an unpaid booking in progress', async () => {
    h.proofs = 2
    h.refunds = 1
    h.bookings = [booking('1', 10, 11, 'Court A', 'Debtor Dan', 'pending_payment')]
    await renderDashboard()
    const s = section()
    expect(await s.findByText('2 proofs to review')).toBeInTheDocument()
    expect(s.getByText('1 refund owed')).toBeInTheDocument()
    expect(s.getByText('Debtor Dan is unpaid and playing now')).toBeInTheDocument()
    expect(s.getByRole('link', { name: 'Open booking' })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=1')
  })

  it('open play and closed slots show on their court cards', async () => {
    h.bookings = []
    h.slots = [
      { court_id: 'c1', slot_start: at(10), slot_end: at(11), price: 1, status: 'open_play', booker_first_name: null, open_play_session_id: 's1', block_key: 'k1' },
      { court_id: 'c2', slot_start: at(10), slot_end: at(12), price: 1, status: 'blackout', booker_first_name: null, open_play_session_id: null, block_key: 'b1' },
    ]
    await renderDashboard()
    const region = await section().findByRole('region', { name: 'Court status' })
    expect(within(region).getByText('Friday Doubles')).toBeInTheDocument()
    expect(within(region).getByText('Closed')).toBeInTheDocument()
  })

  it('the four headline cards (T40.4) and Today\'s courts are level-2 headings', async () => {
    await renderDashboard()
    for (const name of ['Collected so far today', 'Bookings today', 'Occupancy today', 'Collected this month', "Today's courts"]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
  })

  it('a venue with no courts shows neither', async () => {
    h.courts = []
    await renderDashboard()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).not.toBeInTheDocument()
  })

  it('draft venue: neither is shown', async () => {
    h.status = 'draft'
    const { DashboardPage } = await import('./DashboardPage')
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)
    await screen.findByRole('heading', { name: "Today's courts" })
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).not.toBeInTheDocument()
  })

  it('availability loading: a loader and neither section', async () => {
    h.availability = 'loading'
    await renderDashboard()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).not.toBeInTheDocument()
  })

  it('availability error: the existing error with retry and neither section', async () => {
    h.availability = 'error'
    await renderDashboard()
    expect(screen.getByText('availability boom')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).not.toBeInTheDocument()
  })
})
