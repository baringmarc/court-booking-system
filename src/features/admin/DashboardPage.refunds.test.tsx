// T30.6: refunds owed on the dashboard: the count, a link to the filtered bookings, and the loading and error states.
// T40.4: the Refunds owed card is gone; the same behavior lives in Needs attention's refunds row.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  owed: { data: 0 as number | undefined, isPending: false, isError: false, error: null as Error | null },
  refetch: undefined as unknown as ReturnType<typeof vi.fn>,
}))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query([{ id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }]),
  useStaffSchedule: () => query([]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: () => query({ bookings: [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => ({ ...h.owed, refetch: h.refetch }),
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
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Bookings today' })
}
const needs = async () => within((await screen.findByRole('heading', { name: 'Needs attention' })).closest('section')!)

describe('DashboardPage refunds owed in Needs attention (T30.6, T40.4)', () => {
  beforeEach(() => {
    h.owed = { data: 0, isPending: false, isError: false, error: null }
    h.refetch = vi.fn()
  })

  it('shows the number of refunds owed and links to the bookings that owe one', async () => {
    h.owed = { data: 3, isPending: false, isError: false, error: null }
    await renderDashboard()
    const n = await needs()
    expect(n.getByText('3 refunds owed')).toBeInTheDocument()
    expect(n.getByRole('link', { name: 'Open refunds' })).toHaveAttribute('href', '/admin/bookings?status=all&refund=owed')
  })

  it('says so in the singular for one', async () => {
    h.owed = { data: 1, isPending: false, isError: false, error: null }
    await renderDashboard()
    expect((await needs()).getByText('1 refund owed')).toBeInTheDocument()
  })

  it('has no refunds row when none are owed', async () => {
    await renderDashboard()
    const n = await needs()
    expect(n.queryByRole('link', { name: 'Open refunds' })).not.toBeInTheDocument()
    expect(n.getByText('Nothing needs you right now.')).toBeInTheDocument()
  })

  it('there is no separate Refunds owed card any more', async () => {
    h.owed = { data: 3, isPending: false, isError: false, error: null }
    await renderDashboard()
    expect(screen.queryByRole('heading', { name: 'Refunds owed' })).not.toBeInTheDocument()
  })

  it('shows a loader while the count loads', async () => {
    h.owed = { data: undefined, isPending: true, isError: false, error: null }
    await renderDashboard()
    const n = await needs()
    expect(n.getByRole('status')).toHaveTextContent('Loading…')
    expect(n.queryByRole('link', { name: 'Open refunds' })).not.toBeInTheDocument()
  })

  it('shows the error with a retry when the count fails', async () => {
    h.owed = { data: undefined, isPending: false, isError: true, error: new Error('boom') }
    await renderDashboard()
    await userEvent.click((await needs()).getByRole('button', { name: 'Try again' }))
    expect(h.refetch).toHaveBeenCalledOnce()
  })
})
