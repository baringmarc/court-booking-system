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
  proofRows: [] as unknown[],
  refundRows: [] as unknown[],
}))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: h.status }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query(h.courts),
  useStaffSchedule: () => query([{ court_id: 'c1', operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }]),
}))
vi.mock('./hooks', () => ({
  // T40.4b: the proof and refund reads (date null) return their own rows.
  useAdminBookings: (filters: { date: string | null; refund?: string }) => query({
    bookings: filters.date === '2030-01-07' ? h.bookings : filters.refund === 'owed' ? h.refundRows : filters.date === null ? h.proofRows : [],
  }),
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
const courtsNow = () => within(screen.getByRole('heading', { level: 2, name: 'Courts now' }).closest('section') as HTMLElement)

describe('DashboardPage live cards (T40.3)', () => {
  beforeEach(() => {
    h.status = 'active'
    h.courts = [courtA, courtB]
    h.bookings = [booking('1', 10, 11, 'Court A', 'Current Guest')]
    h.slots = []
    h.availability = 'ready'
    h.proofs = 0
    h.refunds = 0
    h.proofRows = []
    h.refundRows = []
  })

  it('shows the summary, a card for the court in use and a chip for the court free all day in Courts now, above Today\'s courts (T42.2)', async () => {
    await renderDashboard()
    const s = courtsNow()
    const region = await s.findByRole('region', { name: 'Court status' })
    expect(within(region).getAllByRole('heading', { level: 3 }).map((x) => x.textContent)).toEqual(['Court A'])
    expect(within(region).getByText('In use')).toBeInTheDocument()
    expect(within(region).getByText('Current Guest')).toBeInTheDocument()
    expect(within(region).getByText('10–11 AM · 30 min left · free at 11 AM')).toBeInTheDocument()
    expect(s.getByLabelText('Court B, free for the rest of the day')).toBeInTheDocument()
    expect(s.getByText((_, el) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === '1 in use · 1 free · next free: Court A at 11 AM')).toBeInTheDocument()
    expect(s.getByRole('button', { name: 'Post open slots' })).toBeInTheDocument()
    expect(section().queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    const courtsHeading = screen.getByRole('heading', { level: 2, name: 'Courts now' })
    expect(courtsHeading.compareDocumentPosition(screen.getByRole('heading', { level: 2, name: "Today's courts" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Today at a glance comes last on Today (T42.4), after Courts now and Today's courts.
    const glance = screen.getByRole('heading', { level: 2, name: 'Today at a glance' })
    expect(courtsHeading.compareDocumentPosition(glance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("shows Needs attention as the first block of the Today panel, before Today's courts, with the All clear line when nothing is due", async () => {
    await renderDashboard()
    const panel = within(screen.getByRole('tabpanel', { name: /^Today/ }))
    const needs = await panel.findByRole('region', { name: 'Needs attention' })
    expect(within(needs).getByRole('status')).toHaveTextContent('All clear. No proofs, refunds or holds need you right now.')
    expect(within(needs).queryByRole('heading')).not.toBeInTheDocument()
    expect(section().queryByText('All clear. No proofs, refunds or holds need you right now.')).not.toBeInTheDocument()
    const courts = panel.getByRole('heading', { name: "Today's courts" })
    expect(needs.compareDocumentPosition(courts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('Needs attention shows the proof and refund cards and an unpaid booking in progress', async () => {
    h.proofs = 2
    h.refunds = 1
    h.proofRows = [1, 2].map((n) => ({
      id: `p${n}`, reference_code: `CB-P${n}`, court_name: 'Court B', slot_start: at(17), slot_end: at(18), guest_name: `Pat ${n}`,
      status: 'payment_submitted', expires_at: null, refunds: [], payments: [{ id: `pay${n}`, amount: 350, review_status: 'pending' }],
    }))
    h.refundRows = [{
      id: 'r1', reference_code: 'CB-R1', court_name: 'Court A', slot_start: at(9), slot_end: at(10), guest_name: 'Rae Diaz',
      status: 'cancelled', expires_at: null, payments: [], refunds: [{ id: 'x1', amount: 200, status: 'owed' }],
    }]
    h.bookings = [booking('1', 10, 11, 'Court A', 'Debtor Dan', 'pending_payment')]
    await renderDashboard()
    const s = within(screen.getByRole('tabpanel', { name: /^Today/ }))
    expect(await s.findAllByText('Proof to review', { selector: '.attention-title' })).toHaveLength(2)
    expect(s.getByText('Refund owed ₱200', { selector: '.attention-title' })).toBeInTheDocument()
    expect(s.getByText('Unpaid and playing now', { selector: '.attention-title' })).toBeInTheDocument()
    expect(s.getByRole('link', { name: "Open Debtor Dan's booking" })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=1')
    expect(s.getByRole('heading', { level: 2, name: 'Needs attention 4' })).toBeInTheDocument()
  })

  it('open play and closed slots show on their court cards', async () => {
    h.bookings = []
    h.slots = [
      { court_id: 'c1', slot_start: at(10), slot_end: at(11), price: 1, status: 'open_play', booker_first_name: null, open_play_session_id: 's1', block_key: 'k1' },
      { court_id: 'c2', slot_start: at(10), slot_end: at(12), price: 1, status: 'blackout', booker_first_name: null, open_play_session_id: null, block_key: 'b1' },
    ]
    await renderDashboard()
    const region = await courtsNow().findByRole('region', { name: 'Court status' })
    expect(within(region).getByText('Friday Doubles')).toBeInTheDocument()
    expect(within(region).getByText('Closed')).toBeInTheDocument()
  })

  it('Today at a glance and Today\'s courts are level-2 headings; the three figures are level-3', async () => {
    await renderDashboard()
    for (const name of ['Today at a glance', "Today's courts"]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    for (const name of ['Payments received today', 'Bookings today', 'Occupancy today']) {
      expect(screen.getByRole('heading', { level: 3, name })).toBeInTheDocument()
    }
  })

  it('a venue with no courts shows neither', async () => {
    h.courts = []
    await renderDashboard()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Needs attention/ })).not.toBeInTheDocument()
  })

  it('draft venue: neither is shown', async () => {
    h.status = 'draft'
    const { DashboardPage } = await import('./DashboardPage')
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)
    await screen.findByRole('heading', { name: "Today's courts" })
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Needs attention/ })).not.toBeInTheDocument()
  })

  it('availability loading: a loader and neither section', async () => {
    h.availability = 'loading'
    await renderDashboard()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Needs attention/ })).not.toBeInTheDocument()
  })

  it('availability error: the existing error with retry and neither section', async () => {
    h.availability = 'error'
    await renderDashboard()
    expect(screen.getByText('availability boom')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Needs attention/ })).not.toBeInTheDocument()
  })
})
