// T17.30: the dashboard's bookings card, the no-courts empty state and the hours line in the empty schedule.
// T40.4: the Today's bookings card is now Bookings today (with played and to come); Next booking is gone.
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

// T43.1: these pages read the user's role; render them as an owner.
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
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
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
// 10:30 in Manila on Monday 2030-01-07.
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))
// The mock renders DayView's empty-day line from its props, so these tests prove DashboardPage passes
// todayHoursLabel(...) as `hoursLabel` (and today's bookings as `bookings`).
vi.mock('./DayView', () => ({
  DayView: ({ bookings, hoursLabel }: { bookings: unknown[]; hoursLabel?: string }) => (
    <>
      <p>day view</p>
      {bookings.length === 0 && <p>No bookings today yet.{hoursLabel ? ` ${hoursLabel}` : ''}</p>}
    </>
  ),
}))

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
  await screen.findByRole('heading', { name: 'Bookings today' })
}
const paragraph = (text: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === text
const courtsCard = () => within(document.querySelector('section[aria-labelledby="day-view-heading"]') as HTMLElement)
const card = (name: string) => within(screen.getByRole('heading', { name }).closest('section')!)

describe('DashboardPage cards (T17.30)', () => {
  beforeEach(() => {
    h.courts = [court]
    h.periods = [dayPeriod]
    h.bookings = [booking('1', 8, 9, 'Court A', 'Past Guest'), booking('2', 10, 11, 'Court A', 'Current Guest'), booking('3', 14, 15, 'Court B', 'Later Guest')]
    h.bookingsError = null
    h.refetch = vi.fn()
  })

  it('the Bookings today card counts today\'s active bookings and links to the bookings page', async () => {
    await renderDashboard()
    const c = card('Bookings today')
    const link = c.getByRole('link', { name: 'Open bookings: 3 today' })
    expect(link).toHaveTextContent('3')
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07')
  })

  it('the Bookings today card splits played (ended by now) from to come (in progress counts as to come)', async () => {
    await renderDashboard()
    expect(card('Bookings today').getByText(/1 played · 2 to come/)).toBeInTheDocument()
  })

  it('when every booking has ended, all are played and none to come', async () => {
    h.bookings = [booking('1', 8, 9, 'Court A', 'Past Guest')]
    await renderDashboard()
    const c = card('Bookings today')
    expect(c.getByText('1')).toBeInTheDocument()
    expect(c.getByText(/1 played · 0 to come/)).toBeInTheDocument()
  })

  // T42.8: every bookings read failing fails several Today blocks, so the card says "Couldn't load" and the one banner
  // at the top of the panel carries the retry.
  it('the card says it couldn\'t load when the bookings fail to load, and the banner\'s retry refetches', async () => {
    h.bookingsError = new Error('boom')
    await renderDashboard()
    expect(card('Bookings today').getByText("Couldn't load")).toBeInTheDocument()
    expect(card('Bookings today').queryByRole('button', { name: /retry|try again/i })).not.toBeInTheDocument()
    const banner = screen.getByRole('alert')
    expect(banner).toHaveTextContent("Some of today's information didn't load.")
    const retry = within(banner).getByRole('button', { name: /retry|try again/i })
    expect(retry).toBeInTheDocument()
    retry.click()
    expect(h.refetch).toHaveBeenCalled()
  })

  it('there is no Next booking card any more', async () => {
    await renderDashboard()
    expect(screen.queryByRole('heading', { name: 'Next booking' })).not.toBeInTheDocument()
  })

  it('a venue without courts sees "No courts yet." and an Add court link instead of the day view', async () => {
    h.courts = []
    await renderDashboard()
    expect(screen.getByText('No courts yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add court' })).toHaveAttribute('href', '/admin/courts/new')
    expect(screen.queryByText('day view')).not.toBeInTheDocument()
  })

  it('a venue with courts still shows the day view', async () => {
    await renderDashboard()
    expect(await screen.findByText('day view')).toBeInTheDocument()
    expect(screen.queryByText('No courts yet.')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Add court' })).not.toBeInTheDocument()
  })

  it("the empty schedule says no bookings and today's hours", async () => {
    h.bookings = []
    await renderDashboard()
    expect(await screen.findByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))).toBeInTheDocument()
  })

  it('the empty schedule says Closed today when no court is open', async () => {
    h.bookings = []
    h.periods = []
    await renderDashboard()
    expect(await screen.findByText(paragraph('No bookings today yet. Closed today'))).toBeInTheDocument()
  })

  it("T40.2: the empty-day text sits in the Today's courts card under the day view, and nowhere else", async () => {
    h.bookings = []
    await renderDashboard()
    expect(await courtsCard().findByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))).toBeInTheDocument()
    expect(screen.getAllByText(paragraph('No bookings today yet. Open 6 AM – 10 PM'))).toHaveLength(1)
    expect(courtsCard().getByText('day view')).toBeInTheDocument()
  })

  it("T40.2: no empty-day text in the courts card when the day has bookings, and no Today's schedule section", async () => {
    h.bookings = [booking('1', 10, 11, 'Court A', 'Ana')]
    await renderDashboard()
    expect(await courtsCard().findByText('day view')).toBeInTheDocument()
    expect(screen.queryByText(/No bookings today/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Today's schedule/ })).not.toBeInTheDocument()
  })
})
