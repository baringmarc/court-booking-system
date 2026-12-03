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

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEarnings: vi.fn(),
  fetchBookingsForExport: vi.fn(),
  fetchPaymentsForExport: vi.fn(),
  fetchBookingsInRange: vi.fn(),
  fetchSchedule: vi.fn(),
}))
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))

// Sunday 2026-10-25: this week is Oct 19-25 (7 days; the week before Oct 12-18), this month Oct 1-31 (31 days; the
// 31 days before Aug 31 - Sep 30).
const TODAY = '2026-10-25'

/** n daily rows from `from`: collected 100 × (i + 1), i + 1 hours sold. */
const dailyRows = (from: string, n: number, scale = 1): Json[] =>
  Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), collected: 100 * (i + 1) * scale, sold_hours: i + 1 }))

const base = (patch: Record<string, Json>): Json => ({
  from: TODAY, to: TODAY, timezone: 'Asia/Manila',
  collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1000, count: 2 }, { method: 'paymongo', amount: 500, count: 1 }] },
  previous: { from: '2026-10-24', to: '2026-10-24', total: 1000, count: 2, by_method: [] },
  refunds_due: { count: 0, total: 0 },
  daily: [],
  courts: [{ court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
  sports: [{ sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
  coming_up: { count: 2, value: 1300 },
  split: {
    total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480,
    previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 },
  },
  ...patch,
})

const WEEK = { from: '2026-10-19', to: '2026-10-25' }
const WEEK_BEFORE = { from: '2026-10-12', to: '2026-10-18' }
const MONTH = { from: '2026-10-01', to: '2026-10-31' }
const MONTH_BEFORE = { from: '2026-08-31', to: '2026-09-30' }

const weekResult = (daily: Json[] = dailyRows(WEEK.from, 7)) =>
  base({ ...WEEK, daily, previous: { ...WEEK_BEFORE, total: 1000, count: 2, by_method: [] } })
const weekBefore = () => base({ ...WEEK_BEFORE, daily: dailyRows(WEEK_BEFORE.from, 7, 2) })
const monthResult = () =>
  base({ ...MONTH, daily: dailyRows(MONTH.from, 31), previous: { ...MONTH_BEFORE, total: 1000, count: 2, by_method: [] } })
const monthBefore = () => base({ ...MONTH_BEFORE, daily: dailyRows(MONTH_BEFORE.from, 31, 2) })

/** The mock answers by the `from` it is asked for: the period, then the one before. */
function serve(answers: Record<string, () => Json | Promise<Json>>) {
  // T40.9: Earnings opens on This month, so the month and the 31 days before it are always served.
  const all = { [MONTH.from]: monthResult, [MONTH_BEFORE.from]: monthBefore, ...answers }
  vi.mocked(fetchEarnings).mockImplementation(async (from: string) => {
    const answer = all[from]
    if (!answer) throw new Error(`unexpected range ${from}`)
    return answer()
  })
}

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }

beforeAll(async () => {
  await import('../../components/Calendar')
})

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" /></MemoryRouter></QueryClientProvider>)
}

const card = (name: string) => screen.getByRole('heading', { name }).closest('section')!
const tableRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1)
const headers = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((h) => h.textContent)

describe('EarningsSection revenue chart (T40.5)', () => {
  beforeEach(() => {
    vi.mocked(fetchEarnings).mockReset()
    vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue([])
    vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
    vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  })

  it('this week: the chart group, a closed "Show as table" disclosure and a table of 7 days against the week before', async () => {
    const user = userEvent.setup()
    serve({ [TODAY]: () => base({}), [WEEK.from]: weekResult, [WEEK_BEFORE.from]: weekBefore })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This week' }))

    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    // The previous range is fetched once the first has loaded, from earnings.previous.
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
    expect(rows).toHaveLength(7)
    const cells = rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
    expect(cells[0]).toEqual(['Mon, Oct 19', '₱100', '₱200', '1 h'])
    expect(cells[6]).toEqual(['Sun, Oct 25', '₱700', '₱1,400', '7 h'])
  })

  it('this month: 31 days in the table, against the 31 days before', async () => {
    const user = userEvent.setup()
    serve({ [TODAY]: () => base({}), [MONTH.from]: monthResult, [MONTH_BEFORE.from]: monthBefore })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This month' }))

    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    const details = screen.getByText('Show as table').closest('details')!
    expect(details).not.toHaveAttribute('open')
    await user.click(screen.getByText('Show as table'))
    const table = within(details).getByRole('table', { name: 'Collected per day' })
    await waitFor(() => expect(headers(table)).toContain('Previous period'))
    const rows = tableRows(table)
    expect(rows).toHaveLength(31)
    expect(within(rows[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Thu, Oct 1', '₱100', '₱200', '1 h'])
    expect(within(rows[30]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Sat, Oct 31', '₱3,100', '₱6,200', '31 h'])
  })

  it('shows the side figures: average per day and your earnings after fees against the period before', async () => {
    const user = userEvent.setup()
    serve({ [TODAY]: () => base({}), [WEEK.from]: weekResult, [WEEK_BEFORE.from]: weekBefore })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This week' }))
    await screen.findByRole('group', { name: 'Collected per day chart' })

    // ₱1,500 collected over the week's 7 days.
    expect(within(card('Average per day')).getByText('₱214.29')).toBeInTheDocument()
    const after = within(card('Your earnings after fees'))
    expect(after.getByText('₱1,480')).toBeInTheDocument()
    expect(after.getByText('49% vs last week')).toBeInTheDocument()
    // The headline Collected card still leads with the total and its change line.
    expect(within(card('Collected')).getByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
    // T40.9: the revenue split is no longer inside the Collected section, so its change line is the only one there.
    expect(within(card('Collected')).getAllByText('50% vs last week')).toHaveLength(1)
    expect(card('Collected')).not.toContainElement(screen.getByRole('list', { name: 'Revenue split' }))
    for (const name of ['Refunded', 'Net', 'Coming up']) expect(screen.getByRole('heading', { name })).toBeInTheDocument()
  })

  it('the average per day divides by the 31 days of the month', async () => {
    const user = userEvent.setup()
    serve({ [TODAY]: () => base({}), [MONTH.from]: monthResult, [MONTH_BEFORE.from]: monthBefore })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This month' }))
    await screen.findByRole('group', { name: 'Collected per day chart' })
    expect(within(card('Average per day')).getByText('₱48.39')).toBeInTheDocument()
    expect(within(card('Your earnings after fees')).getByText('49% vs the previous 31 days')).toBeInTheDocument()
  })

  it('today shows no chart, no table, no average and no earnings-after-fees card', async () => {
    const user = userEvent.setup()
    serve({ [TODAY]: () => base({ daily: dailyRows(TODAY, 1) }) })
    renderSection()
    await screen.findByRole('group', { name: 'Collected per day chart' })
    await user.click(screen.getByRole('button', { name: 'Today' }))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Collected per day chart' })).toBeNull())
    await screen.findByText('₱1,500', { selector: '.big-number' })
    expect(screen.queryByRole('group', { name: 'Collected per day chart' })).toBeNull()
    expect(screen.queryByText('Show as table')).toBeNull()
    expect(screen.queryByRole('table', { name: 'Collected per day', hidden: true })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Average per day' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Your earnings after fees' })).toBeNull()
  })

  it('still shows the chart for the period alone when the previous period fails to load, with no error for it', async () => {
    const user = userEvent.setup()
    serve({
      [TODAY]: () => base({}), [WEEK.from]: weekResult,
      [WEEK_BEFORE.from]: () => Promise.reject(new TypeError('Failed to fetch')),
    })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This week' }))
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    await waitFor(() => expect(fetchEarnings).toHaveBeenCalledWith(WEEK_BEFORE.from, WEEK_BEFORE.to))
    await user.click(screen.getByText('Show as table'))
    const table = screen.getByRole('table', { name: 'Collected per day' })
    expect(headers(table)).toEqual(['Day', 'Collected', 'Booked hours'])
    expect(tableRows(table)).toHaveLength(7)
    expect(screen.queryByText(/Could not reach the server/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('shows the chart for the period alone while the previous period loads', async () => {
    const user = userEvent.setup()
    serve({ [TODAY]: () => base({}), [WEEK.from]: weekResult, [WEEK_BEFORE.from]: () => new Promise<Json>(() => {}) })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This week' }))
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    await user.click(screen.getByText('Show as table'))
    expect(headers(screen.getByRole('table', { name: 'Collected per day' }))).toEqual(['Day', 'Collected', 'Booked hours'])
  })

  it('zero earnings: the chart is still drawn and says no payments came in', async () => {
    const user = userEvent.setup()
    const zeros = Array.from({ length: 7 }, (_, i) => ({ date: addDays(WEEK.from, i), collected: 0, sold_hours: 0 }))
    const zeroBefore = Array.from({ length: 7 }, (_, i) => ({ date: addDays(WEEK_BEFORE.from, i), collected: 0, sold_hours: 0 }))
    serve({
      [TODAY]: () => base({}), [WEEK.from]: () => weekResult(zeros),
      [WEEK_BEFORE.from]: () => base({ ...WEEK_BEFORE, daily: zeroBefore }),
    })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'This week' }))
    const chart = await screen.findByRole('group', { name: 'Collected per day chart' })
    expect(within(chart).getByText('No payments in this period yet.')).toBeVisible()
    expect(chart.querySelector('svg')).not.toBeNull()
  })

  it('the Collected by method list keeps its text and each row gains an aria-hidden bar sized against the largest method', async () => {
    serve({ [TODAY]: () => base({}) })
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    const rows = within(screen.getByRole('list', { name: 'Collected by method' })).getAllByRole('listitem')
    expect(rows.map((li) => li.textContent)).toEqual(['Cash (2)₱1,000', 'PayMongo (1)₱500'])
    const widths = (li: HTMLElement) => [...li.querySelectorAll<HTMLElement>('[aria-hidden="true"], [aria-hidden="true"] *')].map((e) => e.style.width).filter(Boolean)
    expect(widths(rows[0])).toContain('100%')
    expect(widths(rows[1])).toContain('50%')
  })
})
