// T40.1: the dashboard's Today and Insights tabs. Today is the default; the open tab is URL state (?view=insights);
// Earnings lives on Insights and is mounted only while that tab is open.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ earnings: vi.fn() }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP', walk_ins_enabled: false }),
  useCourts: () => query([]),
  useStaffSchedule: () => query([]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: () => query({ bookings: [] }),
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
vi.mock('./DayView', () => ({ DayView: () => null }))
vi.mock('./WalkInSection', () => ({ WalkInSection: () => null }))
vi.mock('./EarningsSection', () => ({
  EarningsSection: () => {
    h.earnings()
    return <section aria-label="Earnings"><h2>Earnings</h2></section>
  },
}))

function Probe() {
  const location = useLocation()
  return <output data-testid="loc">{location.pathname + location.search}</output>
}

async function renderDashboard(entry = '/admin') {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[entry]}><DashboardPage /><Probe /></MemoryRouter>)
  await screen.findByRole('tablist', { name: 'Dashboard sections' })
}
const tab = (name: string) => screen.getByRole('tab', { name })
const search = () => new URLSearchParams(screen.getByTestId('loc').textContent!.split('?')[1] ?? '')

describe('DashboardPage tabs (T40.1)', () => {
  beforeEach(() => { h.earnings.mockReset() })

  it('has Today and Insights tabs, Today selected by default, with the headline cards and no Earnings', async () => {
    await renderDashboard()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Today', 'Insights'])
    expect(tab('Today')).toHaveAttribute('aria-selected', 'true')
    expect(tab('Insights')).toHaveAttribute('aria-selected', 'false')
    expect(tab('Today')).toHaveAttribute('tabindex', '0')
    expect(tab('Insights')).toHaveAttribute('tabindex', '-1')
    expect(await screen.findByRole('heading', { name: 'Bookings today' })).toBeVisible()
    expect(screen.getByRole('tabpanel', { name: 'Today' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Earnings' })).not.toBeInTheDocument()
  })

  it('does not render (or call) EarningsSection while Today is shown', async () => {
    await renderDashboard()
    await screen.findByRole('heading', { name: 'Bookings today' })
    expect(h.earnings).not.toHaveBeenCalled()
  })

  it('an unknown ?view value opens Today', async () => {
    await renderDashboard('/admin?view=bogus')
    expect(tab('Today')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('heading', { name: 'Bookings today' })).toBeVisible()
  })

  it('clicking Insights sets view=insights and shows Earnings instead of the Today cards', async () => {
    await renderDashboard()
    await userEvent.click(tab('Insights'))
    expect(await screen.findByRole('region', { name: 'Earnings' })).toBeVisible()
    expect(search().get('view')).toBe('insights')
    expect(tab('Insights')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('heading', { name: 'Bookings today', hidden: false })).not.toBeInTheDocument()
    expect(h.earnings).toHaveBeenCalled()
  })

  it('loading ?view=insights opens Insights and hides the Today cards', async () => {
    await renderDashboard('/admin?view=insights')
    expect(tab('Insights')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('region', { name: 'Earnings' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Bookings today', hidden: false })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Collected so far today', hidden: false })).not.toBeInTheDocument()
  })

  it('choosing Today again leaves no view=insights and brings the cards back', async () => {
    await renderDashboard('/admin?view=insights')
    await userEvent.click(tab('Today'))
    expect(await screen.findByRole('heading', { name: 'Bookings today' })).toBeVisible()
    expect(search().get('view')).not.toBe('insights')
    expect(screen.queryByRole('region', { name: 'Earnings' })).not.toBeInTheDocument()
  })

  it('ArrowRight and ArrowLeft move between the tabs, wrapping, and select automatically', async () => {
    await renderDashboard()
    tab('Today').focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(tab('Insights')).toHaveFocus()
    expect(tab('Insights')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('region', { name: 'Earnings' })).toBeVisible()
    await userEvent.keyboard('{ArrowRight}') // wraps to Today
    expect(tab('Today')).toHaveFocus()
    expect(tab('Today')).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowLeft}') // wraps back to Insights
    expect(tab('Insights')).toHaveFocus()
    expect(tab('Insights')).toHaveAttribute('aria-selected', 'true')
  })

  it('End goes to Insights and Home goes back to Today', async () => {
    await renderDashboard()
    tab('Today').focus()
    await userEvent.keyboard('{End}')
    expect(tab('Insights')).toHaveFocus()
    expect(tab('Insights')).toHaveAttribute('aria-selected', 'true')
    expect(search().get('view')).toBe('insights')
    await userEvent.keyboard('{Home}')
    expect(tab('Today')).toHaveFocus()
    expect(tab('Today')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('heading', { name: 'Bookings today' })).toBeVisible()
  })
})
