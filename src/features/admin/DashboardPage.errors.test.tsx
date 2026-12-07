// T42.8 (F19): when two or more of Today's blocks fail to read, one banner and one Try again; one failed block keeps its own message.
// Blocks: Needs attention (proof/refund counts and rows), Today's courts (availability, schedule, staff hours), Today at a glance.
// Today's bookings (the schedule read) feed both Today's courts and the glance's Bookings figure, so their failure counts as two blocks.
// Manila is UTC+8; now is 10:30 on Monday 2030-01-07.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  fail: new Set<string>(),
  refetch: {} as Record<string, ReturnType<typeof vi.fn>>,
}))
const BANNER = "Some of today's information didn't load."
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })
function read(key: string, data: unknown) {
  if (!h.fail.has(key)) return query(data)
  h.refetch[key] ??= vi.fn()
  return { data: undefined, isPending: false, isError: true, error: new Error(`${key} broke`), refetch: h.refetch[key] }
}

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP' }),
  useCourts: () => query([{ id: 'c1', name: 'Court A', sport: 'tennis', is_active: true }]),
  useStaffSchedule: () => query([{ court_id: 'c1', operating_date: '2030-01-07', period_start: '2030-01-06T22:00:00.000Z', period_end: '2030-01-07T14:00:00.000Z' }]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: (filters: { date: string | null; refund?: string }) => {
    if (filters.date === '2030-01-07') return read('schedule', { bookings: [] })
    if (filters.refund === 'owed') return read('refundRows', { bookings: [] })
    if (filters.date === null) return read('proofRows', { bookings: [] })
    return query({ bookings: [] })
  },
  useProofQueueCount: () => read('proofCount', 0),
  useRefundsOwedCount: () => read('refundCount', 0),
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => read('payments', []),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => read('availability', []) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => <section aria-label="Earnings"><h2>Earnings</h2></section> }))
vi.mock('./DayView', () => ({ DayView: () => <p>day view</p> }))

async function renderDashboard(entry = '/admin') {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[entry]}><DashboardPage /></MemoryRouter>)
  await screen.findByRole('tablist', { name: 'Dashboard sections' })
}
const panel = () => screen.getByRole('tabpanel', { name: 'Today' })

beforeEach(() => {
  h.fail = new Set()
  h.refetch = {}
})

describe('one failed block keeps its own message (T42.8)', () => {
  it.each([
    ['Needs attention', ['proofCount']],
    ['Needs attention with two failed reads (still one block)', ['proofCount', 'refundCount']],
    ["Today's courts", ['availability']],
    ['Today at a glance', ['payments']],
  ])('%s: its own alert and Try again, no banner', async (_name, keys) => {
    keys.forEach((k) => h.fail.add(k))
    await renderDashboard()
    await within(panel()).findByRole('alert')
    expect(within(panel()).getAllByRole('alert')).toHaveLength(1)
    expect(within(panel()).getByRole('alert')).toHaveTextContent(`${keys[0]} broke`)
    expect(within(panel()).getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(within(panel()).queryByText(BANNER)).not.toBeInTheDocument()
    expect(within(panel()).queryByText("Couldn't load")).not.toBeInTheDocument()
  })

  it('its Try again refetches that block\'s failed reads', async () => {
    h.fail.add('availability')
    await renderDashboard()
    await userEvent.click(await within(panel()).findByRole('button', { name: 'Try again' }))
    expect(h.refetch.availability).toHaveBeenCalledTimes(1)
  })
})

describe('two or more failed blocks give one banner and one Try again (T42.8)', () => {
  it('Needs attention and Today\'s courts: one alert (the banner), one Try again, "Couldn\'t load" in each block', async () => {
    h.fail.add('proofCount')
    h.fail.add('availability')
    await renderDashboard()
    const banner = await within(panel()).findByRole('alert')
    expect(within(panel()).getAllByRole('alert')).toHaveLength(1)
    expect(within(banner).getByText(BANNER)).toBeInTheDocument()
    expect(within(panel()).getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(within(banner).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    const notes = within(panel()).getAllByText("Couldn't load")
    expect(notes).toHaveLength(2)
    notes.forEach((n) => { expect(n.closest('.muted')).not.toBeNull(); expect(n.closest('[role="alert"]')).toBeNull() })
    expect(within(panel()).queryByText('proofCount broke')).not.toBeInTheDocument()
    expect(within(panel()).queryByText('availability broke')).not.toBeInTheDocument()
  })

  it('the banner is at the top of the Today panel, before every block', async () => {
    h.fail.add('proofCount')
    h.fail.add('payments')
    await renderDashboard()
    const banner = await within(panel()).findByRole('alert')
    const needs = within(panel()).getByRole('heading', { name: /^Needs attention/ })
    const glance = within(panel()).getByRole('heading', { name: 'Today at a glance' })
    expect(banner.compareDocumentPosition(needs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(banner.compareDocumentPosition(glance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(panel().firstElementChild === banner || panel().firstElementChild?.contains(banner)).toBe(true)
  })

  it('all three blocks failing still gives one alert, one Try again and three "Couldn\'t load"', async () => {
    h.fail.add('proofRows')
    h.fail.add('availability')
    h.fail.add('payments')
    await renderDashboard()
    await within(panel()).findByRole('alert')
    expect(within(panel()).getAllByRole('alert')).toHaveLength(1)
    expect(within(panel()).getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(within(panel()).getAllByText("Couldn't load")).toHaveLength(3)
  })

  it('a failed schedule read fails Today\'s courts and the glance\'s Bookings figure: two blocks, one banner', async () => {
    h.fail.add('schedule')
    await renderDashboard()
    await within(panel()).findByRole('alert')
    expect(within(panel()).getAllByRole('alert')).toHaveLength(1)
    expect(within(panel()).getByText(BANNER)).toBeInTheDocument()
    expect(within(panel()).getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(within(panel()).getAllByText("Couldn't load").length).toBeGreaterThanOrEqual(2)
  })

  it('the one Try again refetches every failed read', async () => {
    h.fail.add('proofCount')
    h.fail.add('refundCount')
    h.fail.add('availability')
    h.fail.add('payments')
    await renderDashboard()
    await userEvent.click(await within(panel()).findByRole('button', { name: 'Try again' }))
    for (const key of ['proofCount', 'refundCount', 'availability', 'payments']) expect(h.refetch[key], key).toHaveBeenCalledTimes(1)
  })

  it('shows no banner on the Insights tab', async () => {
    h.fail.add('proofCount')
    h.fail.add('availability')
    await renderDashboard('/admin?view=insights')
    await screen.findByRole('region', { name: 'Earnings' })
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  })
})
