// T42.4: Today at a glance is the last block of the Today tab, after Today's courts, and not on Insights.
// Manila is UTC+8; now is 10:30 on Monday 2030-01-07.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })
const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query([{ id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }]),
  useStaffSchedule: () => query([{ court_id: 'c1', operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: () => query({ bookings: [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))
vi.mock('./PostOpenSlotsDialog', () => ({ PostOpenSlotsDialog: () => null }))

async function renderDashboard(url: string) {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[url]}><DashboardPage /></MemoryRouter>)
}

describe('DashboardPage Today at a glance (T42.4)', () => {
  it("is the last level-2 block on Today: Courts now, Today's courts, then Today at a glance", async () => {
    await renderDashboard('/admin')
    await screen.findByRole('heading', { level: 2, name: 'Today at a glance' })
    const names = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)
    expect(names).toEqual(['Courts now', "Today's courts", 'Today at a glance'])
  })

  it("comes after Today's courts in the page", async () => {
    await renderDashboard('/admin')
    const glance = await screen.findByRole('heading', { level: 2, name: 'Today at a glance' })
    const day = screen.getByRole('heading', { level: 2, name: "Today's courts" })
    expect(day.compareDocumentPosition(glance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('the old headline cards are not on the page', async () => {
    await renderDashboard('/admin')
    await screen.findByRole('heading', { level: 2, name: 'Today at a glance' })
    for (const name of ['Collected so far today', 'Collected this month']) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
  })

  it('the Insights tab shows no Today at a glance', async () => {
    await renderDashboard('/admin?view=insights')
    expect(await screen.findByRole('tab', { name: 'Insights', selected: true })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Today at a glance' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Payments received today' })).not.toBeInTheDocument()
  })
})
