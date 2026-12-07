// T27.7: the owner dashboard puts today first (fixed section order) and its cards link to the filtered bookings page.
// T40.4/T42.4: Today at a glance (last on Today) replaces the old summary cards; proofs and refunds link from Needs attention.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  bookings: [] as unknown[],
  queue: 0,
  proofRows: [] as unknown[],
  walkIns: false,
}))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

// T43.1: these pages read the user's role; render them as an owner.
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP', walk_ins_enabled: h.walkIns }),
  useCourts: () => query([{ id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }]),
  useStaffSchedule: (date: string) => query(date === '2030-01-07'
    ? [{ court_id: 'c1', operating_date: '2030-01-07', period_start: new Date(Date.UTC(2030, 0, 6, 22)).toISOString(), period_end: new Date(Date.UTC(2030, 0, 7, 14)).toISOString() }]
    : []),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string | null; refund?: string }) => query({
    bookings: filters.date === '2030-01-07' ? h.bookings : filters.date === null && !filters.refund ? h.proofRows : [],
  }),
  useProofQueueCount: () => query(h.queue),
  useRefundsOwedCount: () => query(0),
  // T40.4: the headline numbers read these.
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
// 10:30 in Manila on Monday 2030-01-07.
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => <h2>Earnings</h2> }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))
vi.mock('./WalkInSection', () => ({
  WalkInSection: ({ open }: { open: boolean }) => (open ? <section aria-label="Walk-in panel"><h2>Walk-in booking</h2></section> : null),
}))

const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const booking = (id: string, from: number, to: number) => ({
  id, slot_start: at(from), slot_end: at(to), court_name: 'Court A', guest_name: `Guest ${id}`, reference_code: `CB-${id}`,
  status: 'confirmed', expires_at: null, source: 'online',
})

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Bookings today' })
}
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent ?? '')
const GLANCE = 'Today at a glance'

describe('DashboardPage today-first order and links (T27.7, T40.4)', () => {
  beforeEach(() => {
    h.bookings = [booking('2', 10, 11), booking('3', 14, 15)]
    h.queue = 0
    h.proofRows = []
    h.walkIns = false
  })

  it('shows Courts now, the courts timeline, then Today at a glance last on Today (no separate schedule list, T40.2) (Earnings moved to Insights, T40.1)', async () => {
    await renderDashboard()
    await screen.findByRole('heading', { level: 3, name: 'Bookings today' })
    expect(headings()).toEqual(['Courts now', "Today's courts", GLANCE])
  })

  it("puts \"+ Walk-in\" in the page head, the flow above the tabs, and Needs attention, Today's courts and Today at a glance (last) inside the Today panel when walk-ins are on", async () => {
    h.walkIns = true
    h.queue = 1
    h.proofRows = [{
      id: 'p1', reference_code: 'CB-P1', court_name: 'Court A', slot_start: at(17), slot_end: at(18), guest_name: 'Pat 1',
      status: 'payment_submitted', expires_at: null, refunds: [], payments: [{ id: 'pay1', amount: 350, review_status: 'pending' }],
    }]
    await renderDashboard()
    const user = userEvent.setup()
    const title = screen.getByRole('heading', { level: 1, name: 'Dashboard' })
    const button = within(title.closest('.page-head') as HTMLElement).getByRole('button', { name: '+ Walk-in' })
    expect(screen.queryByRole('heading', { name: 'Walk-in booking' })).not.toBeInTheDocument()
    await user.click(button)
    const walkIn = await screen.findByRole('heading', { name: 'Walk-in booking' })
    const panel = screen.getByRole('tabpanel', { name: /^Today/ })
    expect(panel.contains(walkIn)).toBe(false)
    const tablist = screen.getByRole('tablist')
    expect(Boolean(walkIn.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    const needs = await within(panel).findByRole('heading', { level: 2, name: /^Needs attention/ })
    const glance = await within(panel).findByRole('heading', { level: 2, name: GLANCE })
    const courts = within(panel).getByRole('heading', { name: "Today's courts" })
    const before = (x: Element, y: Element) => Boolean(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(before(needs, courts)).toBe(true)
    expect(before(courts, glance)).toBe(true)
  })

  it('the Bookings today link opens all of today\'s bookings (status=all, the operating date)', async () => {
    await renderDashboard()
    const glance = within((await screen.findByRole('heading', { level: 2, name: GLANCE })).closest('section')!)
    expect(await glance.findByRole('link', { name: /^Open bookings: \d+ today$/ }))
      .toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07')
  })

  it('Today at a glance links to Insights on the Today period', async () => {
    await renderDashboard()
    const glance = within((await screen.findByRole('heading', { level: 2, name: GLANCE })).closest('section')!)
    expect(glance.getByRole('link', { name: 'See earnings in Insights' })).toHaveAttribute('href', '/admin?view=insights&period=today')
  })

  it('the old summary cards are gone: no Next booking, Proofs to review or Refunds owed heading', async () => {
    await renderDashboard()
    for (const name of ['Proofs to review', "Today's bookings", 'Next booking', 'Refunds owed']) {
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
    }
  })

  it('proofs to review link to the default queue from Needs attention (was the Proofs to review card)', async () => {
    h.queue = 3
    h.proofRows = [1, 2, 3].map((n) => ({
      id: `p${n}`, reference_code: `CB-P${n}`, court_name: 'Court A', slot_start: at(17), slot_end: at(18), guest_name: `Pat ${n}`,
      status: 'payment_submitted', expires_at: null, refunds: [], payments: [{ id: `pay${n}`, amount: 350, review_status: 'pending' }],
    }))
    await renderDashboard()
    const needs = within(await screen.findByRole('heading', { name: /^Needs attention/ }).then((el) => el.closest('section')!))
    expect(await needs.findAllByText('Proof to review', { selector: '.attention-title' })).toHaveLength(3)
    expect(needs.getByRole('link', { name: "Review Pat 1's proof" })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=p1')
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention 3' })).toBeInTheDocument()
    expect(needs.queryByText(/more proofs? to review/)).not.toBeInTheDocument()
  })
})
