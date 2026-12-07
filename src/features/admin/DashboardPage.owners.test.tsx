// T43.1: Earnings and the setup checklist are for owners; staff keep the day's operations cards.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ isOwner: false, status: 'draft' as string }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: h.isOwner }) }))
vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: h.status }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query([]),
  useStaffSchedule: () => query([]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: () => query({ bookings: [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  useSetupStatus: () => query({ items: [], ready: false }),
  usePublishVenue: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false, error: null }),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => <h2>Earnings</h2> }))
vi.mock('./DayView', () => ({ DayView: () => null }))
vi.mock('./SetupChecklist', () => ({ SetupChecklist: () => <h2>Set up your venue</h2> }))

async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Proofs to review' })
}

beforeEach(() => {
  h.status = 'draft'
  h.isOwner = false
})

describe('DashboardPage by role (T43.1)', () => {
  it('staff: no Earnings, no setup checklist on a draft venue, still the operations cards', async () => {
    await renderDashboard()
    expect(screen.queryByRole('heading', { name: 'Earnings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set up your venue' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Proofs to review' })).toBeInTheDocument()
  })

  it('owner: Earnings and the setup checklist on a draft venue', async () => {
    h.isOwner = true
    await renderDashboard()
    expect(screen.getByRole('heading', { name: 'Earnings' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Set up your venue' })).toBeInTheDocument()
  })

  it('owner of an active venue: Earnings but no checklist', async () => {
    h.isOwner = true
    h.status = 'active'
    await renderDashboard()
    expect(screen.getByRole('heading', { name: 'Earnings' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set up your venue' })).not.toBeInTheDocument()
  })
})
