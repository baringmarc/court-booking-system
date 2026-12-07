// T30.6, T42.6: Refunded is a row of the earnings receipt, with Refunded by method under it, and the "Refunds owed"
// line that replaced the old "received online but not accepted" note.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  refunded: {
    total: 200, count: 2,
    by_method: [{ method: 'gcash', amount: 150, count: 1 }, { method: 'cash', amount: 50, count: 1 }],
    previous: { from: '2026-10-24', to: '2026-10-24', total: 100, count: 1, by_method: [] },
  },
  net: { total: 1300, previous: { total: 900 } },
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

function renderSection(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin?view=insights${search}`]}><EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" /></MemoryRouter>
    </QueryClientProvider>,
  )
}
const receiptRows = async () => within(await screen.findByRole('list', { name: 'Earnings receipt' })).getAllByRole('listitem')
const FEES = (n: number | string) => new RegExp(`^[-\u2212]\u20B1${n}$`)
const owed = async () => (await screen.findByText(/Refunds owed:/)) as HTMLElement

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }
const NO_REFUNDS = { total: 0, count: 0, by_method: [], previous: { from: '', to: '', total: 0, count: 0, by_method: [] } }

beforeEach(() => {
  vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue([])
  vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
  vi.mocked(fetchEarnings).mockReset().mockResolvedValue(result())
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  vi.mocked(fetchBookingsForExport).mockReset().mockResolvedValue([])
  vi.mocked(fetchPaymentsForExport).mockReset().mockResolvedValue([])
})

describe('EarningsSection Refunded in the receipt (T30.6, T42.6)', () => {
  it('shows the refunded total as a negative amount in the second row, on Today and over a month', async () => {
    renderSection('&period=today')
    const today = await receiptRows()
    expect(within(today[1]).getByText('Refunded')).toBeInTheDocument()
    expect(within(today[1]).getByText(FEES(200))).toBeInTheDocument()
  })

  it('over a month, the Refunded row reads the same', async () => {
    renderSection()
    const rows = await receiptRows()
    expect(within(rows[1]).getByText('Refunded')).toBeInTheDocument()
    expect(within(rows[1]).getByText(FEES(200))).toBeInTheDocument()
    // 1,500 collected - 200 refunded - 20 fees.
    expect(within(rows[3]).getByText('₱1,280')).toBeInTheDocument()
  })

  it('says ₱0 in the row when nothing was refunded, and shows no Refunded by method', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ refunded: NO_REFUNDS, net: { total: 1500, previous: { total: 1000 } } }))
    renderSection('&period=today')
    const rows = await receiptRows()
    expect(within(rows[1]).getByText('₱0')).toBeInTheDocument()
    expect(within(rows[3]).getByText('₱1,480')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Refunded by method' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Refunded by method' })).not.toBeInTheDocument()
  })

  it('reads missing refunded and net as zero', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ refunded: null, net: null }))
    renderSection()
    const rows = await receiptRows()
    expect(within(rows[1]).getByText('₱0')).toBeInTheDocument()
  })

  it('lists the methods it went out by under Refunded by method, on Today and over a month', async () => {
    for (const search of ['&period=today', '']) {
      const { unmount } = renderAndKeep(search)
      await receiptRows()
      const heading = await screen.findByRole('heading', { name: 'Refunded by method', level: 3 })
      const methods = within(heading.closest('section')!).getAllByRole('listitem')
      expect(methods.map((li) => li.textContent), search).toEqual(['GCash (1)₱150', 'Cash (1)₱50'])
      expect(screen.getByRole('list', { name: 'Refunded by method' })).toBeInTheDocument()
      unmount()
    }
  })

  it('shows centavos in the refunded total and the method list', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({
      refunded: { total: 150.5, count: 1, by_method: [{ method: 'maya', amount: 150.5, count: 1 }], previous: { from: '', to: '', total: 0, count: 0, by_method: [] } },
    }))
    renderSection()
    const rows = await receiptRows()
    expect(within(rows[1]).getByText(FEES('150.50'))).toBeInTheDocument()
    const methods = within(screen.getByRole('list', { name: 'Refunded by method' })).getAllByRole('listitem')
    expect(methods.map((li) => li.textContent)).toEqual(['Maya (1)₱150.50'])
  })

  it('has no Refunded or Net heading and no per-figure change lines for them', async () => {
    renderSection('&period=today')
    await receiptRows()
    for (const name of ['Refunded', 'Net']) expect(screen.queryByRole('heading', { name }), name).toBeNull()
    expect(screen.queryByText('Collected minus refunded.')).toBeNull()
  })
})

function renderAndKeep(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin?view=insights${search}`]}><EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('EarningsSection refunds owed line (T30.6, T42.6)', () => {
  const OWED = '/admin/bookings?status=all&refund=owed'

  it('shows what is owed over a range, with a link to settle it, and not the old note', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ refunds_due: { count: 2, total: 700 } }))
    renderSection()
    const line = await owed()
    expect(line).toHaveClass('form-warning')
    expect(line).toHaveAttribute('role', 'status')
    expect(line).toHaveTextContent('Refunds owed: ₱700 (2 refunds). Settle them')
    expect(within(line).getByRole('link', { name: 'Settle them' })).toHaveAttribute('href', OWED)
    expect(screen.queryByText(/received online but not accepted/)).not.toBeInTheDocument()
    expect(screen.queryByText(/refund outside the app/)).not.toBeInTheDocument()
    // Once, not once per figure.
    expect(screen.getAllByText(/Refunds owed:/)).toHaveLength(1)
  })

  it('shows it on Today with the same link', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ refunds_due: { count: 2, total: 700 } }))
    renderSection('&period=today')
    const line = await owed()
    expect(line).toHaveTextContent('Refunds owed: ₱700 (2 refunds). Settle them')
    expect(within(line).getByRole('link', { name: 'Settle them' })).toHaveAttribute('href', OWED)
    expect(screen.getAllByText(/Refunds owed:/)).toHaveLength(1)
  })

  it('says "1 refund" for one', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ refunds_due: { count: 1, total: 300 } }))
    renderSection()
    expect(await owed()).toHaveTextContent('Refunds owed: ₱300 (1 refund). Settle them')
  })

  it('shows nothing when no refund is owed', async () => {
    renderSection()
    await receiptRows()
    expect(screen.queryByText(/Refunds owed/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Settle them' })).not.toBeInTheDocument()
  })
})
