// T42.1: Needs attention first on Today, the tab badge, the day and time line and the page head's "+ Walk-in".
// Manila is UTC+8; now is 10:30 on Monday 2030-01-07 (02:30Z).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ proof: 0, refund: 0, walkIns: true }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('../venue/useVenue', () => ({ useVenue: () => ({ id: 'venue-a', slug: 'a-venue', status: 'active' }) }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: true, isPending: false }) }))
vi.mock('../catalog/hooks', () => ({
  useVenueSettings: () => query({ timezone: 'Asia/Manila', currency: 'PHP', walk_ins_enabled: h.walkIns }),
  useCourts: () => query([]),
  useStaffSchedule: () => query([]),
}))
vi.mock('./hooks', () => ({
  useAdminBookings: () => query({ bookings: [], truncated: false }),
  useProofQueueCount: () => query(h.proof),
  useRefundsOwedCount: () => query(h.refund),
  useEarnings: () => query({ collected: { total: 0, count: 0, byMethod: [] }, previous: { total: 0, count: 0, byMethod: [] }, daily: [], courts: [], sports: [] }),
  usePaymentsInRange: () => query([]),
  useBookingsInRange: () => query([]),
}))
vi.mock('../booking/hooks', () => ({ useAvailability: () => query([]) }))
vi.mock('../openPlay/hooks', () => ({ useUpcomingOpenPlay: () => query([]) }))
vi.mock('../booking/useNow', () => ({ useNow: () => new Date('2030-01-07T02:30:00.000Z') }))
vi.mock('./DayView', () => ({ DayView: () => null }))
vi.mock('./WalkInSection', () => ({
  WalkInSection: ({ open }: { open: boolean }) => (open ? <section aria-label="Walk-in panel">walk-in open</section> : null),
}))
vi.mock('./EarningsSection', () => ({ EarningsSection: () => <section aria-label="Earnings"><h2>Earnings</h2></section> }))

async function renderDashboard(entry = '/admin') {
  const { DashboardPage } = await import('./DashboardPage')
  render(<MemoryRouter initialEntries={[entry]}><DashboardPage /></MemoryRouter>)
  await screen.findByRole('tablist', { name: 'Dashboard sections' })
}
const pageHead = () => document.querySelector('.page-head') as HTMLElement

beforeEach(() => { h.proof = 0; h.refund = 0; h.walkIns = true })

describe('Today: Needs attention comes first (T42.1)', () => {
  it('is the first block in the Today panel, before the headline numbers and Today\'s courts', async () => {
    await renderDashboard()
    const panel = screen.getByRole('tabpanel', { name: 'Today' })
    const needs = await within(panel).findByRole('region', { name: /^Needs attention/ })
    const bookings = await within(panel).findByRole('heading', { name: 'Bookings today' })
    const courts = await within(panel).findByRole('heading', { name: "Today's courts" })
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(before(needs, bookings)).toBe(true)
    expect(before(needs, courts)).toBe(true)
    expect(panel.querySelector('.today-layout')).toBeNull()
  })

  it('with nothing due it shows the all-clear line first', async () => {
    await renderDashboard()
    const panel = screen.getByRole('tabpanel', { name: 'Today' })
    const line = await within(panel).findByText('All clear. No proofs, refunds or holds need you right now.')
    const bookings = await within(panel).findByRole('heading', { name: 'Bookings today' })
    expect(line.compareDocumentPosition(bookings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Today tab attention badge (T42.1)', () => {
  it('2 proofs + 1 refund: "Today, 3 need attention" on Today, with 3 in the badge', async () => {
    h.proof = 2; h.refund = 1
    await renderDashboard()
    const tab = await screen.findByRole('tab', { name: 'Today, 3 need attention' })
    expect(tab).toHaveTextContent('3')
    expect(screen.getByRole('tab', { name: 'Insights' }).textContent).toBe('Insights')
  })

  it('the badge also shows on the Insights view', async () => {
    h.proof = 2; h.refund = 1
    await renderDashboard('/admin?view=insights')
    expect(await screen.findByRole('tab', { name: 'Today, 3 need attention' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Earnings' })).toBeVisible()
  })

  it('1 proof: "Today, 1 needs attention"', async () => {
    h.proof = 1
    await renderDashboard()
    expect(await screen.findByRole('tab', { name: 'Today, 1 needs attention' })).toBeInTheDocument()
  })

  it('0 and 0: plain "Today" with no badge', async () => {
    await renderDashboard()
    const tab = await screen.findByRole('tab', { name: 'Today' })
    expect(tab.textContent).toBe('Today')
  })
})

describe('Page head (T42.1)', () => {
  it('shows the operating day and venue clock time under the Dashboard heading', async () => {
    await renderDashboard()
    const head = pageHead()
    expect(within(head).getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(await within(head).findByText('Monday, January 7 · 10:30 AM')).toBeInTheDocument()
  })

  it('T42.8: the owner manual link is no longer in the page head (it is in the Account panel)', async () => {
    await renderDashboard()
    expect(within(pageHead()).queryByRole('link', { name: 'Download owner manual (PDF)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Download owner manual (PDF)' })).not.toBeInTheDocument()
  })

  it.each([['Today', '/admin'], ['Insights', '/admin?view=insights']])('"+ Walk-in" is in the page head on %s and its aria-expanded flips on click', async (_tab, entry) => {
    await renderDashboard(entry)
    const button = within(pageHead()).getByRole('button', { name: '+ Walk-in' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: 'Walk-in panel' })).not.toBeInTheDocument()
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByRole('region', { name: 'Walk-in panel' })).toBeInTheDocument()
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: 'Walk-in panel' })).not.toBeInTheDocument()
  })

  it('the walk-in section sits outside the tab panel (above the tabs)', async () => {
    await renderDashboard()
    await userEvent.click(within(pageHead()).getByRole('button', { name: '+ Walk-in' }))
    const panelSection = await screen.findByRole('region', { name: 'Walk-in panel' })
    expect(screen.getByRole('tabpanel', { name: 'Today' })).not.toContainElement(panelSection)
    expect(panelSection.compareDocumentPosition(screen.getByRole('tablist', { name: 'Dashboard sections' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([['Today', '/admin'], ['Insights', '/admin?view=insights']])('walk-ins off: no "+ Walk-in" button on %s', async (_tab, entry) => {
    h.walkIns = false
    await renderDashboard(entry)
    await screen.findByRole('tab', { name: /^Today/ })
    expect(screen.queryByRole('button', { name: '+ Walk-in' })).not.toBeInTheDocument()
  })
})
