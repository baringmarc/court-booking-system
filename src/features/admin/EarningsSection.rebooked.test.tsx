// T30.4, T42.6: the earnings section shows how many bookings came back through "Same time next week" in the period,
// as the labelled figure Rebooked weekly with a toggletip (F21, F25).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../lib/database.types'
import { fetchBookingsForExport, fetchBookingsInRange, fetchEarnings, fetchPaymentsForExport, fetchSchedule, type ScheduleData } from './api'
import { fetchPlatformFee } from '../booking/api'
import { EarningsSection } from './EarningsSection'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEarnings: vi.fn(),
  fetchBookingsForExport: vi.fn(),
  fetchPaymentsForExport: vi.fn(),
  fetchBookingsInRange: vi.fn(),
  fetchSchedule: vi.fn(),
}))
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))

// Sunday 2026-10-25.
const TODAY = '2026-10-25'

const result = (patch: Record<string, Json> = {}): Json => ({
  from: TODAY, to: TODAY, timezone: 'Asia/Manila',
  collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1500, count: 3 }] },
  previous: { from: '2026-10-24', to: '2026-10-24', total: 1000, count: 2, by_method: [] },
  refunds_due: { count: 0, total: 0 },
  daily: [{ date: TODAY, collected: 1500, sold_hours: 5 }],
  courts: [{ court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
  sports: [{ sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
  coming_up: { count: 2, value: 1300 },
  split: {
    total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480,
    previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 },
  },
  ...patch,
})

beforeAll(async () => {
  await import('../../components/Calendar')
})

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/admin?view=insights']}><EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" /></MemoryRouter></QueryClientProvider>)
}

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }

beforeEach(() => {
  vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue([])
  vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
  vi.mocked(fetchEarnings).mockReset().mockResolvedValue(result({ rebooked: { count: 3 } }))
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  vi.mocked(fetchBookingsForExport).mockReset()
  vi.mocked(fetchPaymentsForExport).mockReset()
})

const rebooked = async () => (await screen.findByRole('heading', { name: 'Rebooked weekly', level: 3 })).closest('section')!

describe('EarningsSection: Rebooked weekly (T30.4, T42.6)', () => {
  it('is an h3 heading with the count for the period as its big number', async () => {
    renderSection()
    const card = within(await rebooked())
    expect(card.getByText('3')).toHaveClass('big-number')
  })

  it('shows 0 too', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ rebooked: { count: 0 } }))
    renderSection()
    expect(within(await rebooked()).getByText('0')).toHaveClass('big-number')
  })

  it('reads a result without rebooked as 0', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result())
    renderSection()
    expect(within(await rebooked()).getByText('0')).toHaveClass('big-number')
  })

  it('replaces the old "Booked again with Same time next week" line', async () => {
    renderSection()
    await rebooked()
    expect(screen.queryByText(/Booked again with Same time next week/)).toBeNull()
  })

  it('explains itself in a toggletip named "About Rebooked weekly", with the text in the DOM and the button in the same figure', async () => {
    const user = userEvent.setup()
    renderSection()
    const card = within(await rebooked())
    const button = card.getByRole('button', { name: 'About Rebooked weekly' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(card.getByText(/Same time next week/)).toBeInTheDocument()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('follows the selected period', async () => {
    const user = userEvent.setup()
    vi.mocked(fetchEarnings).mockImplementation(async (from: string, to: string) =>
      result({ from, to, rebooked: { count: from === '2026-10-19' ? 7 : 3 } }))
    renderSection()
    expect(within(await rebooked()).getByText('3')).toHaveClass('big-number')
    await user.click(screen.getByRole('button', { name: 'This week' }))
    await waitFor(async () => expect(within(await rebooked()).getByText('7')).toHaveClass('big-number'))
    expect(fetchEarnings).toHaveBeenCalledWith('2026-10-19', TODAY)
  })
})
