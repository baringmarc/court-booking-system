// T43.1: Earnings and the setup checklist are for owners; staff keep the day's operations blocks.
// Since the 2026-12-07 merge with M42, Earnings is the Insights tab: staff get no tab list and Today only, and no
// Today at a glance (its payments and earnings figures are the owner's, the user's call on 2026-12-07).
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ isOwner: false, status: 'draft' as string, earnings: vi.fn(), moneyReads: [] as boolean[] }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: h.isOwner, isPending: false }) }))
vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: h.status }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP', walk_ins_enabled: false }),
  useCourts: () => query([]),
  useStaffSchedule: () => query([]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: () => query({ bookings: [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  // The `enabled` argument of every earnings and payments read, so a test can see staff read none (2026-12-07).
  useEarnings: (_from: string, _to: string, enabled = true) => {
    h.moneyReads.push(enabled)
    return query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] })
  },
  usePaymentsInRange: (_start: string, _end: string, enabled = true) => {
    h.moneyReads.push(enabled)
    return query([])
  },
  useBookingsInRange: () => query([]),
  useSetupStatus: () => query({ items: [], ready: false }),
  usePublishVenue: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false, error: null }),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({
  EarningsSection: () => {
    h.earnings()
    return <h2>Earnings</h2>
  },
}))
vi.mock('./DayView', () => ({ DayView: () => null }))
vi.mock('./WalkInSection', () => ({ WalkInSection: () => null }))
vi.mock('./SetupChecklist', () => ({ SetupChecklist: () => <h2>Set up your venue</h2> }))

async function renderDashboard(entry = '/admin') {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[entry]}><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: "Today's courts" })
}

beforeEach(() => {
  h.status = 'draft'
  h.isOwner = false
  h.earnings.mockReset()
  h.moneyReads = []
})

describe('DashboardPage by role (T43.1)', () => {
  it('staff: no Insights tab, no Earnings, no setup checklist on a draft venue, still the operations blocks', async () => {
    await renderDashboard()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Insights' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Earnings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set up your venue' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: "Today's courts" })).toBeInTheDocument()
  })

  it('staff: no Today at a glance, and no earnings or payments read runs (2026-12-07)', async () => {
    h.status = 'active'
    await renderDashboard()
    expect(screen.queryByRole('heading', { name: 'Today at a glance' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Payments received today' })).not.toBeInTheDocument()
    expect(h.moneyReads).not.toContain(true)
  })

  it('owner: Today at a glance on Today', async () => {
    h.isOwner = true
    h.status = 'active'
    await renderDashboard()
    expect(screen.getByRole('heading', { name: 'Today at a glance' })).toBeInTheDocument()
    expect(h.moneyReads).toContain(true)
  })

  it('staff opening ?view=insights get Today, and EarningsSection is never rendered', async () => {
    h.status = 'active'
    await renderDashboard('/admin?view=insights')
    expect(screen.getByRole('heading', { name: "Today's courts" })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Earnings' })).not.toBeInTheDocument()
    expect(h.earnings).not.toHaveBeenCalled()
  })

  it('owner: the Insights tab and the setup checklist on a draft venue', async () => {
    h.isOwner = true
    await renderDashboard()
    expect(screen.getByRole('tab', { name: 'Insights' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Set up your venue' })).toBeInTheDocument()
  })

  it('owner opening ?view=insights: Earnings', async () => {
    h.isOwner = true
    h.status = 'active'
    const { DashboardPage } = await import('./DashboardPage')
    render(<MemoryRouter initialEntries={['/admin?view=insights']}><DashboardPage /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Earnings' })).toBeInTheDocument()
  })

  it('owner of an active venue: the Insights tab but no checklist', async () => {
    h.isOwner = true
    h.status = 'active'
    await renderDashboard()
    expect(screen.getByRole('tab', { name: 'Insights' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set up your venue' })).not.toBeInTheDocument()
  })
})
