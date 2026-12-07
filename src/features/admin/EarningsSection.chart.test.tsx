import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../lib/database.types'
import { addDays } from '../../lib/time'
import { fetchBookingsInRange, fetchEarnings, fetchSchedule, type ScheduleData } from './api'
import { fetchPlatformFee } from '../booking/api'
import { EarningsSection } from './EarningsSection'
import { rangeDays } from './earnings'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEarnings: vi.fn(),
  fetchBookingsForExport: vi.fn(),
  fetchPaymentsForExport: vi.fn(),
  fetchBookingsInRange: vi.fn(),
  fetchSchedule: vi.fn(),
}))
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))

// Wednesday 2026-10-28: This week is Oct 26-28 (3 days so far; Oct 29 - Nov 1 to come), compared with Oct 19-21.
// This month is Oct 1-28 (28 days; Oct 29-31 to come), compared with Sep 1-28. Last month is Sep 1-30, compared with Aug 1-31.
const TODAY = '2026-10-28'

/** n daily rows from `from`: collected 100 × (i + 1) × scale, i + 1 hours sold. */
const dailyRows = (from: string, n: number, scale = 1): Json[] =>
  Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), collected: 100 * (i + 1) * scale, sold_hours: i + 1 }))

/** get_earnings for from-to: daily rows for every day of the range (scale 1 for the period, 2 for the days compared with). */
const answer = (from: string, to: string, scale = 1, patch: Record<string, Json> = {}): Json => ({
  from, to, timezone: 'Asia/Manila',
  collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1000, count: 2 }, { method: 'paymongo', amount: 500, count: 1 }] },
  previous: { from: '2026-08-31', to: '2026-09-30', total: 1000, count: 2, by_method: [] },
  refunds_due: { count: 0, total: 0 },
  daily: dailyRows(from, rangeDays({ from, to }), scale),
  courts: [{ court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
  sports: [{ sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
  coming_up: { count: 2, value: 1300 },
  split: {
    total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480,
    previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 },
  },
  ...patch,
})

// The periods and the ranges they are compared with.
const WEEK = { from: '2026-10-26', to: TODAY }
const WEEK_BEFORE = { from: '2026-10-19', to: '2026-10-21' }
const MONTH = { from: '2026-10-01', to: TODAY }
const MONTH_BEFORE = { from: '2026-09-01', to: '2026-09-28' }
const LAST_MONTH = { from: '2026-09-01', to: '2026-09-30' }
const LAST_MONTH_BEFORE = { from: '2026-08-01', to: '2026-08-31' }
const COMPARED = new Set([WEEK_BEFORE.from, MONTH_BEFORE.from, LAST_MONTH_BEFORE.from])

/** The mock answers by the `from` it is asked for; `overrides[from]` replaces that range's answer. */
function serve(overrides: Record<string, (to: string) => Json | Promise<Json>> = {}) {
  vi.mocked(fetchEarnings).mockImplementation(async (from: string, to: string) => {
    const custom = overrides[from]
    return custom ? custom(to) : answer(from, to, COMPARED.has(from) ? 2 : 1)
  })
}

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }

beforeAll(async () => {
  await import('../../components/Calendar')
})

function renderSection(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin?view=insights${search}`]}>
        <EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const card = (name: string) => screen.getByRole('heading', { name }).closest('section')!
const tableRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1)
const headers = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((h) => h.textContent)
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent)

describe('EarningsSection revenue chart (T40.5, T42.6)', () => {
  beforeEach(() => {
    vi.mocked(fetchEarnings).mockReset()
    serve()
    vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue([])
    vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
    vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  })

  it('this week: a closed "Show as table" and a table of the days up to today (3) against the same days of the week before', async () => {
    const user = userEvent.setup()
    renderSection('&period=week')
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    expect(fetchEarnings).toHaveBeenCalledWith(WEEK.from, WEEK.to)
    // The comparison is the same number of days of the week before, not its whole seven days.
    await waitFor(() => expect(fetchEarnings).toHaveBeenCalledWith(WEEK_BEFORE.from, WEEK_BEFORE.to))
    expect(document.querySelector('.bar-chart')).toBeNull()

    const summary = screen.getByText('Show as table')
    const details = summary.closest('details')!
    expect(details).not.toHaveAttribute('open')
    expect(summary.tagName).toBe('SUMMARY')
    await user.click(summary)
    expect(details).toHaveAttribute('open')

    const table = within(details).getByRole('table', { name: 'Collected per day' })
    await waitFor(() => expect(headers(table)).toEqual(['Day', 'Collected', 'Previous period', 'Booked hours']))
    const rows = tableRows(table)
    expect(rows, 'only the days up to today, none of the days to come').toHaveLength(3)
    expect(cellsOf(rows[0])).toEqual(['Mon, Oct 26', '₱100', '₱200', '1 h'])
    expect(cellsOf(rows[2])).toEqual(['Wed, Oct 28', '₱300', '₱600', '3 h'])
  })

  it('this week: the days after today are shaded "To come", and each is named "<date>: to come"', async () => {
    renderSection('&period=week')
    const chart = await screen.findByRole('group', { name: 'Collected per day chart' })
    expect(within(chart).getByText('To come')).toBeVisible()
    for (const name of ['Thu, Oct 29: to come', 'Fri, Oct 30: to come', 'Sat, Oct 31: to come', 'Sun, Nov 1: to come']) {
      expect(within(chart).getByRole('img', { name })).toBeInTheDocument()
    }
    expect(chart.querySelector('.chart-today-marker')).not.toBeNull()
    expect(within(chart).getByRole('img', { name: /^Mon, Oct 26: ₱100 collected/ })).toBeInTheDocument()
  })

  it('this month: 28 days in the table (up to today), against the same 28 days of last month; Oct 29-31 are to come', async () => {
    const user = userEvent.setup()
    renderSection()
    const chart = await screen.findByRole('group', { name: 'Collected per day chart' })
    await waitFor(() => expect(fetchEarnings).toHaveBeenCalledWith(MONTH_BEFORE.from, MONTH_BEFORE.to))
    expect(fetchEarnings).toHaveBeenCalledWith(MONTH.from, MONTH.to)
    expect(within(chart).getByText('To come')).toBeVisible()
    expect(within(chart).getByRole('img', { name: 'Sat, Oct 31: to come' })).toBeInTheDocument()
    const details = screen.getByText('Show as table').closest('details')!
    expect(details).not.toHaveAttribute('open')
    await user.click(screen.getByText('Show as table'))
    const table = within(details).getByRole('table', { name: 'Collected per day' })
    await waitFor(() => expect(headers(table)).toContain('Previous period'))
    const rows = tableRows(table)
    expect(rows).toHaveLength(28)
    expect(cellsOf(rows[0])).toEqual(['Thu, Oct 1', '₱100', '₱200', '1 h'])
    expect(cellsOf(rows[27])).toEqual(['Wed, Oct 28', '₱2,800', '₱5,600', '28 h'])
  })

  it('last month: the whole month with no days to come, against the month before it', async () => {
    const user = userEvent.setup()
    renderSection('&period=last-month')
    const chart = await screen.findByRole('group', { name: 'Collected per day chart' })
    expect(fetchEarnings).toHaveBeenCalledWith(LAST_MONTH.from, LAST_MONTH.to)
    await waitFor(() => expect(fetchEarnings).toHaveBeenCalledWith(LAST_MONTH_BEFORE.from, LAST_MONTH_BEFORE.to))
    expect(within(chart).queryByText('To come')).toBeNull()
    expect(chart.querySelector('.chart-today-marker')).toBeNull()
    await user.click(screen.getByText('Show as table'))
    const table = screen.getByRole('table', { name: 'Collected per day' })
    expect(tableRows(table)).toHaveLength(30)
    expect(cellsOf(tableRows(table)[0])[0]).toBe('Tue, Sep 1')
    expect(cellsOf(tableRows(table)[29])[0]).toBe('Wed, Sep 30')
  })

  it('the average per day divides by the days so far: 1,500 over this week\'s 3 days and this month\'s 28', async () => {
    const user = userEvent.setup()
    renderSection('&period=week')
    await screen.findByRole('group', { name: 'Collected per day chart' })
    expect(within(card('Average per day')).getByText('₱500')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'This month' }))
    await waitFor(() => expect(within(card('Average per day')).getByText('₱53.57')).toBeInTheDocument())
  })

  it('today shows no chart, no table and no average', async () => {
    renderSection('&period=today')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(screen.queryByRole('group', { name: 'Collected per day chart' })).toBeNull()
    expect(screen.queryByText('Show as table')).toBeNull()
    expect(screen.queryByRole('table', { name: 'Collected per day', hidden: true })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Average per day' })).toBeNull()
  })

  it('still shows the chart for the period alone when the comparison range fails to load, with no error for it', async () => {
    const user = userEvent.setup()
    serve({ [WEEK_BEFORE.from]: () => Promise.reject(new TypeError('Failed to fetch')) })
    renderSection('&period=week')
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    await waitFor(() => expect(fetchEarnings).toHaveBeenCalledWith(WEEK_BEFORE.from, WEEK_BEFORE.to))
    await user.click(screen.getByText('Show as table'))
    const table = screen.getByRole('table', { name: 'Collected per day' })
    expect(headers(table)).toEqual(['Day', 'Collected', 'Booked hours'])
    expect(tableRows(table)).toHaveLength(3)
    expect(screen.queryByText(/Could not reach the server/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('shows the chart for the period alone while the comparison range loads', async () => {
    const user = userEvent.setup()
    serve({ [WEEK_BEFORE.from]: () => new Promise<Json>(() => {}) })
    renderSection('&period=week')
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    await user.click(screen.getByText('Show as table'))
    expect(headers(screen.getByRole('table', { name: 'Collected per day' }))).toEqual(['Day', 'Collected', 'Booked hours'])
  })

  it('zero earnings: the chart is still drawn and says no payments came in', async () => {
    const zeros = (from: string, to: string) => Array.from({ length: rangeDays({ from, to }) }, (_, i) => ({ date: addDays(from, i), collected: 0, sold_hours: 0 }))
    serve({
      [WEEK.from]: (to) => answer(WEEK.from, to, 1, { daily: zeros(WEEK.from, to) }),
      [WEEK_BEFORE.from]: (to) => answer(WEEK_BEFORE.from, to, 1, { daily: zeros(WEEK_BEFORE.from, to) }),
    })
    renderSection('&period=week')
    const chart = await screen.findByRole('group', { name: 'Collected per day chart' })
    expect(within(chart).getByText('No payments in this period yet.')).toBeVisible()
    expect(chart.querySelector('svg')).not.toBeNull()
  })

  it('the Collected by method list keeps its text and each row gains an aria-hidden bar sized against the largest method', async () => {
    renderSection()
    const list = await screen.findByRole('list', { name: 'Collected by method' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((li) => li.textContent)).toEqual(['Cash (2)₱1,000', 'PayMongo (1)₱500'])
    const widths = (li: HTMLElement) => [...li.querySelectorAll<HTMLElement>('[aria-hidden="true"], [aria-hidden="true"] *')].map((e) => e.style.width).filter(Boolean)
    expect(widths(rows[0])).toContain('100%')
    expect(widths(rows[1])).toContain('50%')
  })
})
