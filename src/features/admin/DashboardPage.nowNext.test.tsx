// T42.5: on a phone (matchMedia (max-width: 640px)) the Today's courts card shows Now & next, and the full-day
// timeline behind "Open full-day timeline". Otherwise the page is as before. Now: 10:30 Manila, Monday 2030-01-07.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ courts: [] as unknown[], bookings: [] as unknown[], periods: [] as unknown[] }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query(h.courts),
  useStaffSchedule: (date: string) => query(date === '2030-01-07' ? h.periods : []),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string }) => query({ bookings: filters.date === '2030-01-07' ? h.bookings : [] }),
  useProofQueueCount: () => query(0),
  useRefundsOwedCount: () => query(0),
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({
  useAvailability: () => query(['c1', 'c2'].flatMap((court) => Array.from({ length: 16 }, (_, i) => ({
    court_id: court, slot_start: new Date(Date.UTC(2030, 0, 7, 6 + i - 8)).toISOString(), slot_end: new Date(Date.UTC(2030, 0, 7, 7 + i - 8)).toISOString(),
    price: 350, status: 'free', booker_first_name: null, open_play_session_id: null, block_key: null,
  })))),
}))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => null }))

const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const booking = (id: string, from: number, to: number, court: string, guest: string) => ({
  id, slot_start: at(from), slot_end: at(to), court_name: court, guest_name: guest, reference_code: `CB-${id}`,
  status: 'confirmed', expires_at: null, source: 'online',
})
const courtA = { id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }
const courtB = { id: 'c2', name: 'Court B', sport: 'tennis', is_active: true }
const periods = ['c1', 'c2'].map((court_id) => ({ court_id, operating_date: '2030-01-07', period_start: at(6), period_end: at(22) }))

function stubPhone(matches: boolean | undefined) {
  if (matches === undefined) { vi.stubGlobal('matchMedia', undefined); return }
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query === '(max-width: 640px)' ? matches : false, media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  })))
}
async function renderDashboard() {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)
  await screen.findByRole('heading', { name: "Today's courts" })
  return within(document.querySelector('section[aria-labelledby="day-view-heading"]') as HTMLElement)
}

describe('DashboardPage Now & next on a phone (T42.5)', () => {
  beforeEach(() => {
    h.courts = [courtA, courtB]
    h.periods = periods
    h.bookings = [booking('1', 10, 11, 'Court A', 'Current Guest'), booking('2', 14, 15, 'Court B', 'Evening Guest')]
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('on a phone shows Now & next and the open button, not the timeline', async () => {
    stubPhone(true)
    const card = await renderDashboard()
    expect(await card.findByRole('heading', { name: 'Playing now', level: 3 })).toBeInTheDocument()
    expect(card.getByRole('heading', { name: 'Later today', level: 3 })).toBeInTheDocument()
    expect(card.getByRole('link', { name: /Current Guest/ })).toBeInTheDocument()
    expect(card.getByRole('button', { name: 'Open full-day timeline' })).toBeInTheDocument()
    expect(card.queryByRole('region', { name: 'Courts by hour' })).not.toBeInTheDocument()
    expect(card.queryByRole('group', { name: /^Court$/ })).not.toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Show full day' })).not.toBeInTheDocument()
  })

  it('Open full-day timeline shows the DayView with its Court switcher, and Show Now & next goes back', async () => {
    stubPhone(true)
    const card = await renderDashboard()
    await userEvent.click(await card.findByRole('button', { name: 'Open full-day timeline' }))
    expect(await card.findByRole('region', { name: 'Courts by hour' })).toBeInTheDocument()
    expect(card.getByRole('group', { name: /^Court$/ })).toBeInTheDocument()
    expect(card.queryByRole('heading', { name: 'Playing now' })).not.toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Open full-day timeline' })).not.toBeInTheDocument()

    await userEvent.click(card.getByRole('button', { name: 'Show Now & next' }))
    expect(await card.findByRole('heading', { name: 'Playing now' })).toBeInTheDocument()
    expect(card.queryByRole('region', { name: 'Courts by hour' })).not.toBeInTheDocument()
    expect(card.getByRole('button', { name: 'Open full-day timeline' })).toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Show Now & next' })).not.toBeInTheDocument()
  })

  it.each([['not matching', false], ['matchMedia undefined', undefined]] as const)('%s: exactly as today, DayView and no Now & next', async (_label, matches) => {
    stubPhone(matches)
    const card = await renderDashboard()
    expect(await card.findByRole('region', { name: 'Courts by hour' })).toBeInTheDocument()
    expect(card.queryByRole('heading', { name: 'Playing now' })).not.toBeInTheDocument()
    expect(card.queryByRole('heading', { name: 'Later today' })).not.toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Open full-day timeline' })).not.toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Show Now & next' })).not.toBeInTheDocument()
  })
})
