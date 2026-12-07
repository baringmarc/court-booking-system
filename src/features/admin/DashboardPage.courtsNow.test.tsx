// T42.2: Courts now is its own section before Today's courts, and Post open slots lives in its heading.
// Manila is UTC+8; now is 10:30 on Monday 2030-01-07.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ courts: [] as unknown[], availabilityPending: false }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query(h.courts),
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
vi.mock('../booking/hooks', () => ({
  useAvailability: () => (h.availabilityPending
    ? { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    : query([])),
}))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))
vi.mock('./PostOpenSlotsDialog', () => ({
  PostOpenSlotsDialog: (props: { onClose: () => void }) => (
    <div role="dialog" aria-label="Post your open courts"><button type="button" onClick={props.onClose}>stub close</button></div>
  ),
}))

const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const court = { id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Bookings today' })
}

describe('DashboardPage Courts now (T42.2)', () => {
  beforeEach(() => {
    h.courts = [court]
    h.availabilityPending = false
  })

  it("has a Courts now heading, with Post open slots inside its section and not in Today's courts", async () => {
    await renderDashboard()
    const now = (await screen.findByRole('heading', { level: 2, name: 'Courts now' })).closest('section') as HTMLElement
    const day = screen.getByRole('heading', { level: 2, name: "Today's courts" }).closest('section') as HTMLElement
    expect(now).not.toBe(day)
    expect(within(now).getByRole('button', { name: 'Post open slots' })).toBeInTheDocument()
    expect(within(day).queryByRole('button', { name: 'Post open slots' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Post open slots' })).toHaveLength(1)
  })

  it("Courts now comes before Today's courts in the page", async () => {
    await renderDashboard()
    const now = await screen.findByRole('heading', { level: 2, name: 'Courts now' })
    const day = screen.getByRole('heading', { level: 2, name: "Today's courts" })
    expect(now.compareDocumentPosition(day) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('the Post open slots button in Courts now opens the dialog', async () => {
    await renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: 'Post open slots' }))
    expect(screen.getByRole('dialog', { name: 'Post your open courts' })).toBeInTheDocument()
  })

  it('no Post open slots button while the grid is loading', async () => {
    h.availabilityPending = true
    await renderDashboard()
    expect(screen.queryByRole('button', { name: 'Post open slots' })).not.toBeInTheDocument()
  })
})
