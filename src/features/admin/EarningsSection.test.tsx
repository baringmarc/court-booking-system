import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../lib/database.types'
import {
  fetchBookingsForExport, fetchBookingsInRange, fetchEarnings, fetchPaymentsForExport, fetchSchedule, type ExportBooking, type RangeBooking,
  type ScheduleData,
} from './api'
import { fetchPlatformFee } from '../booking/api'
import { downloadCsv } from './csv'
import { EarningsSection } from './EarningsSection'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEarnings: vi.fn(),
  fetchBookingsForExport: vi.fn(),
  fetchPaymentsForExport: vi.fn(),
  fetchBookingsInRange: vi.fn(),
  fetchSchedule: vi.fn(),
}))
// The fee note reads the current fee (T11.14).
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))
vi.mock('./csv', async (importOriginal) => ({ ...(await importOriginal<object>()), downloadCsv: vi.fn() }))

// Sunday 2026-10-25.
const TODAY = '2026-10-25'

const result = (patch: Record<string, Json> = {}): Json => ({
  from: TODAY, to: TODAY, timezone: 'Asia/Manila',
  collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1000, count: 2 }, { method: 'paymongo', amount: 500, count: 1 }] },
  previous: { from: '2026-10-24', to: '2026-10-24', total: 1000, count: 2, by_method: [] },
  refunds_due: { count: 0, total: 0 },
  daily: [{ date: TODAY, collected: 1500, sold_hours: 5 }],
  courts: [
    { court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 },
    { court_id: 'B', name: 'Tennis Court', sport: 'tennis', open_hours: 16, blackout_hours: 14, sold_hours: 3, open_play_hours: 0 },
  ],
  sports: [
    { sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 },
    { sport: 'tennis', open_hours: 16, blackout_hours: 14, sold_hours: 3, open_play_hours: 0 },
  ],
  coming_up: { count: 2, value: 1300 },
  // T11.12: total revenue is what was collected; two online bookings paid today carry the ₱10 fee, one yesterday.
  split: {
    total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480,
    previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 },
  },
  ...patch,
})

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }

// T40.6: today's bookings by court (A: 350 + 350, B: 500, all confirmed; a cancelled one on A is ignored).
const at = (hour: number) => `2026-10-25T${String(hour).padStart(2, '0')}:00:00.000Z`
const booking = (court_id: string, hour: number, total_amount: number, status: RangeBooking['status'] = 'confirmed'): RangeBooking =>
  ({ court_id, slot_start: at(hour), slot_end: at(hour + 1), status, total_amount })
const TODAYS_BOOKINGS: RangeBooking[] = [booking('A', 1, 350), booking('A', 2, 350), booking('B', 3, 500), booking('A', 4, 999, 'cancelled')]

const ZERO_SPLIT = { total_revenue: 0, plotline_fees: 0, owner_earnings: 0, previous: { total_revenue: 0, plotline_fees: 0, owner_earnings: 0 } }

/** The rows of the revenue split, in order (T11.14). */
const splitRows = async () => within(await screen.findByRole('list', { name: 'Revenue split' })).getAllByRole('listitem')

/**
 * Elements with this text in the Collected section outside the revenue split (T40.9 moved the split out of that
 * section, so the filter is a no-op there; the Collected line repeats the total revenue's change). Scoped to the
 * section since T30.6: the Refunded and Net sections have change lines of their own.
 */
function outsideSplit(text: string) {
  const collected = screen.getByRole('heading', { name: 'Collected' }).closest('section')!
  const split = screen.queryByRole('list', { name: 'Revenue split' })
  return within(collected).getAllByText(text).filter((el) => !split?.contains(el))
}

/** A split row: its label, its amount for the period (its own text) and, when given, its change line. */
function expectRow(row: HTMLElement, label: string, amount: string | RegExp, sentence?: string) {
  expect(within(row).getByText(label)).toBeInTheDocument()
  expect(within(row).getByText(amount)).toBeInTheDocument()
  if (sentence) expect(within(row).getByText(sentence)).toBeInTheDocument()
}

const FEE_NOTE = /per confirmed online booking, paid by the player/

beforeAll(async () => {
  await import('../../components/Calendar')
})

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" /></MemoryRouter></QueryClientProvider>)
}

/** T40.9: Earnings opens on This month; the tests that read "yesterday" press Today first and wait for its figures. */
async function renderToday() {
  const user = userEvent.setup()
  renderSection()
  await user.click(await screen.findByRole('button', { name: 'Today' }))
  await waitFor(() => expect(document.querySelector('.earnings-figures')).not.toBeNull())
  return user
}

const headingsOf = (el: Element | null) => within(el as HTMLElement).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)

describe('EarningsSection', () => {
  beforeEach(() => {
    vi.mocked(fetchEarnings).mockReset().mockResolvedValue(result())
    vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue(TODAYS_BOOKINGS)
    vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
    vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  })

  it('shows a loader while the figures load', () => {
    vi.mocked(fetchEarnings).mockReturnValue(new Promise(() => {}))
    renderSection()
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('T40.9: opens on This month, the whole calendar month, with the chart', async () => {
    renderSection()
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    expect(fetchEarnings).toHaveBeenCalledWith('2026-10-01', '2026-10-31')
    expect(fetchEarnings).not.toHaveBeenCalledWith(TODAY, TODAY)
    const periods = within(screen.getByRole('group', { name: 'Period' }))
    expect(periods.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true')
    expect(periods.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText('50% vs yesterday')).toBeNull()
    expect(within(screen.getByRole('heading', { name: 'Collected' }).closest('section')!).getByText('50% vs the previous 31 days')).toBeInTheDocument()
  })

  it('T40.9: over one day the Collected section holds only the total and its change, the chart follows, then the breakdown', async () => {
    renderSection()
    await screen.findByRole('group', { name: 'Collected per day chart' })
    const main = document.querySelector('.revenue-main')!
    expect(headingsOf(main)).toEqual(['Collected', 'Collected per day', 'Paid with', 'After Plotline fees'])
    expect(main.firstElementChild).toBe(screen.getByRole('heading', { name: 'Collected' }).closest('section'))
    expect(main.lastElementChild).toHaveClass('earnings-breakdown')
    const collected = within(main.firstElementChild as HTMLElement)
    expect(collected.getByText('₱1,500')).toHaveClass('big-number')
    expect(collected.queryByRole('list')).toBeNull()
    expect(collected.queryByText(FEE_NOTE)).toBeNull()
    const breakdown = main.querySelector('.earnings-breakdown')!
    expect(within(breakdown as HTMLElement).getByRole('list', { name: 'Collected by method' })).toBeInTheDocument()
    expect(within(breakdown as HTMLElement).getByRole('list', { name: 'Revenue split' })).toBeInTheDocument()
    // No refunds by method in this fixture: no such section.
    expect(within(breakdown as HTMLElement).queryByRole('list', { name: 'Refunded by method' })).toBeNull()
    expect(headingsOf(document.querySelector('.revenue-side'))).toEqual(
      ['Average per day', 'Refunded', 'Net', 'Your earnings after fees', 'Coming up'])
    expect(document.querySelector('.dash-cards')).toBeNull()
  })

  it('T40.9: with nothing collected the Paid with section says so', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({ collected: { total: 0, count: 0, by_method: [] } }))
    renderSection()
    await screen.findByRole('group', { name: 'Collected per day chart' })
    const breakdown = document.querySelector('.earnings-breakdown') as HTMLElement
    expect(within(breakdown).getByRole('heading', { name: 'Paid with' })).toBeInTheDocument()
    expect(within(breakdown).getByText('Nothing collected in this period.')).toBeInTheDocument()
  })

  it('T40.9: Today shows four figures, no chart, average or earnings-after-fees, then the breakdown', async () => {
    await renderToday()
    const figures = document.querySelector('.earnings-figures')!
    expect(headingsOf(figures)).toEqual(['Collected', 'Refunded', 'Net', 'Coming up'])
    for (const s of figures.querySelectorAll('section')) expect(s.querySelector('.big-number')).not.toBeNull()
    expect(document.querySelector('.dash-cards')).toBeNull()
    expect(document.querySelector('.revenue-layout')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Average per day' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Your earnings after fees' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Collected per day chart' })).toBeNull()
    const breakdown = document.querySelector('.earnings-breakdown') as HTMLElement
    expect(figures.compareDocumentPosition(breakdown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(headingsOf(breakdown)).toEqual(['Paid with', 'After Plotline fees'])
    expect(figures).not.toContainElement(screen.getByRole('list', { name: 'Revenue split' }))
    expect(within(breakdown).getByRole('list', { name: 'Revenue split' })).toBeInTheDocument()
    expect(within(breakdown).getByRole('list', { name: 'Collected by method' })).toBeInTheDocument()
    // The rebooked line stays after the figures and the breakdown.
    const rebooked = screen.getByText(/Booked again with Same time next week/)
    expect(breakdown.compareDocumentPosition(rebooked) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('T40.9: Today stays selectable and asks for today alone', async () => {
    await renderToday()
    expect(fetchEarnings).toHaveBeenCalledWith(TODAY, TODAY)
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'false')
  })

  it("shows today's money by method, the change since yesterday, hours and what's coming up", async () => {
    await renderToday()
    expect(await screen.findByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
    expect(fetchEarnings).toHaveBeenCalledWith(TODAY, TODAY)
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
    expect(outsideSplit('50% vs yesterday')).toHaveLength(1)
    const methods = within(screen.getByRole('list', { name: 'Collected by method' })).getAllByRole('listitem')
    expect(methods.map((li) => li.textContent)).toEqual(['Cash (2)₱1,000', 'PayMongo (1)₱500'])
    expect(screen.getByText('confirmed bookings not played yet, worth ₱1,300.')).toBeInTheDocument()

    // T40.6: courts ranked replaces the split bars (T11.5): Tennis Court (100%, capped) before Badminton 1 (25%).
    expect(fetchBookingsInRange).toHaveBeenCalledWith('2026-10-24T16:00:00.000Z', '2026-10-25T16:00:00.000Z')
    const ranked = await screen.findByRole('table', { name: 'Courts ranked by occupancy' })
    expect(within(ranked).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      ['Court', 'Sport', 'Occupancy', 'Booked', 'Open play', 'Court revenue'])
    const rows = within(ranked).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows).toEqual([
      'Tennis CourtTennis100%3 h0 h₱500',
      'Badminton 1Badminton25%4 h2 h₱700',
      'All courts39%7 h2 h₱1,200',
    ])
    // Today is one day: no heatmap.
    expect(screen.queryByRole('table', { name: 'Booked hours by day and time' })).toBeNull()
    // One day: no chart.
    expect(screen.queryByRole('table', { name: 'Collected per day', hidden: true })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Collected per day chart' })).toBeNull()
  })

  it('with one court, the ranking has that court and an All courts row with the same figures', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({
      courts: [{ court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 10, blackout_hours: 0, sold_hours: 5, open_play_hours: 0 }],
      sports: [{ sport: 'badminton', open_hours: 10, blackout_hours: 0, sold_hours: 5, open_play_hours: 0 }],
    }))
    renderSection()
    const ranked = await screen.findByRole('table', { name: 'Courts ranked by occupancy' })
    const rows = within(ranked).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(/^Badminton 1Badminton50%5 h0 h₱700$/)
    expect(rows[1]).toHaveTextContent(/^All courts50%5 h0 h₱700$/)
  })

  it('switches to this week (Monday to Sunday) and lists each day in the table', async () => {
    const user = userEvent.setup()
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    vi.mocked(fetchEarnings).mockResolvedValue(result({
      from: '2026-10-19', to: TODAY,
      daily: [{ date: '2026-10-19', collected: 400, sold_hours: 2 }, { date: '2026-10-20', collected: 0, sold_hours: 0 }],
      previous: { from: '2026-10-12', to: '2026-10-18', total: 2000, count: 4, by_method: [] },
    }))
    await user.click(screen.getByRole('button', { name: 'This week' }))
    expect(fetchEarnings).toHaveBeenCalledWith('2026-10-19', TODAY)
    expect(await screen.findByText('25% vs last week')).toBeInTheDocument()
    // T40.5: the chart is drawn and the same days are in the table behind "Show as table".
    expect(screen.getByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    await user.click(screen.getByText('Show as table'))
    const table = screen.getByRole('table', { name: 'Collected per day' })
    const rows = within(table).getAllByRole('row').slice(1)
    const cells = rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
    expect(cells.map((c) => [c[0], c[1], c[c.length - 1]])).toEqual([['Mon, Oct 19', '₱400', '2 h'], ['Tue, Oct 20', '₱0', '0 h']])
  })

  it('asks for valid dates on a custom range before loading', async () => {
    const user = userEvent.setup()
    renderSection()
    await screen.findByText('₱1,500', { selector: '.big-number' })
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    expect(fetchEarnings).toHaveBeenCalledWith('2026-09-26', TODAY) // the last 30 days by default
    const to = screen.getByRole('group', { name: 'To' })
    await user.click(within(to).getByRole('button', { name: 'Choose a date, Sun, Oct 25' }))
    const dialog = await screen.findByRole('dialog', { name: 'To' })
    await user.click(await within(dialog).findByRole('button', { name: 'Go to the Previous Month' }))
    await user.click(within(dialog).getByRole('button', { name: /September 1st, 2026/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('The end date is before the start date.')
  })

  it('says when nothing came in, and shows the refunds owed apart', async () => {
    vi.mocked(fetchEarnings).mockResolvedValue(result({
      collected: { total: 0, count: 0, by_method: [] },
      previous: { from: '2026-10-24', to: '2026-10-24', total: 0, count: 0, by_method: [] },
      refunds_due: { count: 1, total: 300 },
      coming_up: { count: 1, value: 300 },
      split: ZERO_SPLIT,
    }))
    await renderToday()
    expect(await screen.findByText('Nothing collected in this period.')).toBeInTheDocument()
    // The Collected total says it once, outside the split; each split row (T11.14) says it itself.
    expect(outsideSplit('the same as yesterday')).toHaveLength(1)
    const rows = await splitRows()
    expectRow(rows[0], 'Total revenue', '₱0', 'the same as yesterday')
    expectRow(rows[1], 'Plotline fees', /^-?₱0$/, 'the same as yesterday')
    expectRow(rows[2], 'Your earnings', '₱0', 'the same as yesterday')
    expect(screen.getByRole('status')).toHaveTextContent('Refunds owed: ₱300 (1 refund). Settle them')
    // T40.9: on Today the warning sits after the figures, outside every figure section.
    expect(screen.getByRole('status').closest('.earnings-figures > section')).toBeNull()
    expect(document.querySelector('.earnings-figures')!.compareDocumentPosition(screen.getByRole('status')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText(/received online but not accepted/)).not.toBeInTheDocument()
    expect(screen.getByText('confirmed booking not played yet, worth ₱300.')).toBeInTheDocument()
  })

  describe('revenue split (T11.14)', () => {
    it('shows total revenue, your earnings and Plotline fees under After Plotline fees, each against yesterday', async () => {
      await renderToday()
      const rows = await splitRows()
      expect(rows).toHaveLength(3)
      expectRow(rows[0], 'Total revenue', '₱1,500', '50% vs yesterday')
      expectRow(rows[1], 'Plotline fees', '-₱20', '100% vs yesterday')
      expectRow(rows[2], 'Your earnings', '₱1,480', '49% vs yesterday')
      // T40.9: in the After Plotline fees section of the breakdown, not in the Collected section.
      const section = screen.getByRole('heading', { name: 'After Plotline fees' }).closest('section')!
      expect(section).toContainElement(screen.getByRole('list', { name: 'Revenue split' }))
      expect(section.closest('.earnings-breakdown')).not.toBeNull()
      expect(screen.getByRole('heading', { name: 'Collected' }).closest('section')).not.toContainElement(screen.getByRole('list', { name: 'Revenue split' }))
    })

    it('T40.8: the fees row is neutral, the other rows are green when up, and a split change line is a span', async () => {
      await renderToday()
      const rows = await splitRows()
      const line = (row: HTMLElement) => row.querySelector('.change-line')!
      expect(line(rows[0])).toHaveAttribute('data-tone', 'good')
      expect(line(rows[1])).toHaveAttribute('data-direction', 'up')
      expect(line(rows[1])).toHaveAttribute('data-tone', 'neutral')
      expect(line(rows[2])).toHaveAttribute('data-tone', 'good')
      expect(line(rows[0]).tagName).toBe('SPAN')
      expect(within(rows[0]).getByText('Up 50% on yesterday').closest('.sr-only')).not.toBeNull()
      expect(rows[0].textContent).not.toMatch(/[▲▼]|more than/)
    })

    it('emphasizes Your earnings as the last row and shows the fees as a negative amount (T17.34)', async () => {
      renderSection()
      const rows = await splitRows()
      expect(rows[2]).toHaveClass('split-total')
      expect(rows[0]).not.toHaveClass('split-total')
      expect(rows[1]).not.toHaveClass('split-total')
      expect(within(rows[1]).getByText('Plotline fees')).toBeInTheDocument()
      expect(within(rows[1]).getByText('-₱20')).toBeInTheDocument()
      expect(within(rows[1]).queryByText('₱20')).not.toBeInTheDocument()
    })

    it('explains the fee with the current fee in the venue currency', async () => {
      renderSection()
      await splitRows()
      expect(await screen.findByText(FEE_NOTE)).toHaveTextContent('₱10 per confirmed online booking, paid by the player')
      expect(screen.getByRole('heading', { name: 'After Plotline fees' }).closest('section')).toContainElement(screen.getByText(FEE_NOTE))
      expect(screen.getByRole('heading', { name: 'Collected' }).closest('section')).not.toContainElement(screen.getByText(FEE_NOTE))
    })

    it('shows centavos in the fee note when the fee has them', async () => {
      vi.mocked(fetchPlatformFee).mockResolvedValue(12.5)
      renderSection()
      expect(await screen.findByText(FEE_NOTE)).toHaveTextContent('₱12.50 per confirmed online booking, paid by the player')
    })

    it('says less, with the percentage, when the figures went down', async () => {
      vi.mocked(fetchEarnings).mockResolvedValue(result({
        collected: { total: 800, count: 2, by_method: [{ method: 'cash', amount: 800, count: 2 }] },
        split: { total_revenue: 800, plotline_fees: 0, owner_earnings: 800, previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 } },
      }))
      await renderToday()
      const rows = await splitRows()
      expectRow(rows[0], 'Total revenue', '₱800', '20% vs yesterday')
      expectRow(rows[1], 'Plotline fees', /^-?₱0$/, '100% vs yesterday')
      expectRow(rows[2], 'Your earnings', '₱800', '19% vs yesterday')
    })

    it('leaves out the percentage when there was nothing before', async () => {
      vi.mocked(fetchEarnings).mockResolvedValue(result({
        collected: { total: 360, count: 1, by_method: [{ method: 'paymongo', amount: 360, count: 1 }] },
        previous: { from: '2026-10-24', to: '2026-10-24', total: 0, count: 0, by_method: [] },
        split: { total_revenue: 360, plotline_fees: 10, owner_earnings: 350, previous: { total_revenue: 0, plotline_fees: 0, owner_earnings: 0 } },
      }))
      await renderToday()
      const rows = await splitRows()
      expect(rows[0]).toHaveTextContent('₱360 vs yesterday')
      expect(rows[1]).toHaveTextContent('₱10 vs yesterday')
      expectRow(rows[2], 'Your earnings', '₱350', '₱350 vs yesterday')
      // The Collected line words it the same way (it uses ChangeLine too).
      expect(outsideSplit('₱360 vs yesterday')).toHaveLength(1)
    })

    it('compares with last week on the week view', async () => {
      const user = userEvent.setup()
      renderSection()
      await screen.findByText('₱1,500', { selector: '.big-number' })
      vi.mocked(fetchEarnings).mockResolvedValue(result({
        from: '2026-10-19', to: TODAY,
        previous: { from: '2026-10-12', to: '2026-10-18', total: 1000, count: 2, by_method: [] },
        split: { total_revenue: 1500, plotline_fees: 30, owner_earnings: 1470, previous: { total_revenue: 1000, plotline_fees: 30, owner_earnings: 970 } },
      }))
      await user.click(screen.getByRole('button', { name: 'This week' }))
      await screen.findAllByText(/last week/)
      const rows = await splitRows()
      expect(rows[1]).toHaveTextContent('the same as last week')
      expect(rows[2]).toHaveTextContent('52% vs last week')
    })

    it('reads a missing split as zero', async () => {
      vi.mocked(fetchEarnings).mockResolvedValue(result({ split: null }))
      await renderToday()
      const rows = await splitRows()
      expectRow(rows[0], 'Total revenue', '₱0', 'the same as yesterday')
      expectRow(rows[1], 'Plotline fees', /^-?₱0$/, 'the same as yesterday')
      expectRow(rows[2], 'Your earnings', '₱0', 'the same as yesterday')
    })

    it('leaves out the fee note while the fee loads, and still shows the split', async () => {
      vi.mocked(fetchPlatformFee).mockReturnValue(new Promise(() => {}))
      renderSection()
      expect(await splitRows()).toHaveLength(3)
      expect(screen.queryByText(FEE_NOTE)).toBeNull()
    })

    it('leaves out the fee note when the fee fails to load, and the rest of the section still renders', async () => {
      const failure = Promise.reject(new TypeError('Failed to fetch'))
      failure.catch(() => {})
      vi.mocked(fetchPlatformFee).mockReturnValue(failure)
      renderSection()
      expect(await splitRows()).toHaveLength(3)
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(fetchPlatformFee).toHaveBeenCalled()
      expect(screen.queryByText(FEE_NOTE)).toBeNull()
      expect(screen.queryByText(/Could not reach the server/)).toBeNull()
      expect(screen.getByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
      expect(screen.getByRole('list', { name: 'Collected by method' })).toBeInTheDocument()
    })
  })

  it('shows an error with a retry', async () => {
    vi.mocked(fetchEarnings).mockRejectedValue(new TypeError('Failed to fetch'))
    renderSection()
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument()
    vi.mocked(fetchEarnings).mockResolvedValue(result())
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
  })

  describe('CSV export (T10.8)', () => {
    const booking: ExportBooking = {
      reference_code: 'CB-ABC234', court_name: 'Badminton 1', sport: 'badminton',
      slot_start: '2026-10-25T06:00:00.000Z', slot_end: '2026-10-25T07:00:00.000Z', status: 'confirmed', source: 'online',
      expires_at: null, guest_name: 'Ana Santos', guest_phone: '0917 000 0000', guest_email: 'ana@example.com', total_amount: 350, booking_fee: 0, amount_due: 350,
    }

    beforeEach(() => {
      vi.mocked(fetchBookingsForExport).mockReset().mockResolvedValue([booking])
      vi.mocked(fetchPaymentsForExport).mockReset().mockResolvedValue([])
      vi.mocked(downloadCsv).mockReset()
    })

    it('exports bookings for the range without contact details unless asked', async () => {
      const user = await renderToday()
      expect(screen.getByRole('checkbox', { name: /Include contact details/ })).not.toBeChecked()
      await user.click(screen.getByRole('button', { name: 'Export bookings (CSV)' }))
      // Today in Manila: midnight to midnight.
      expect(fetchBookingsForExport).toHaveBeenCalledWith('2026-10-24T16:00:00.000Z', '2026-10-25T16:00:00.000Z')
      const [name, text] = vi.mocked(downloadCsv).mock.calls[0]
      expect(name).toBe(`bookings_${TODAY}_to_${TODAY}.csv`)
      expect(text).toContain('"Ana Santos"')
      expect(text).not.toContain('ana@example.com')

      await user.click(screen.getByRole('checkbox', { name: /Include contact details/ }))
      await user.click(screen.getByRole('button', { name: 'Export bookings (CSV)' }))
      expect(vi.mocked(downloadCsv).mock.calls[1][1]).toContain('"ana@example.com"')
    })

    it('T40.9: on open the export covers the whole of this month', async () => {
      const user = userEvent.setup()
      renderSection()
      await screen.findByRole('group', { name: 'Collected per day chart' })
      await user.click(screen.getByRole('button', { name: 'Export bookings (CSV)' }))
      expect(fetchBookingsForExport).toHaveBeenCalledWith('2026-09-30T16:00:00.000Z', '2026-10-31T16:00:00.000Z')
      expect(vi.mocked(downloadCsv).mock.calls[0][0]).toBe(`bookings_2026-10-01_to_2026-10-31.csv`)
    })

    it('exports payments, and says when the export fails', async () => {
      const user = await renderToday()
      await user.click(screen.getByRole('button', { name: 'Export payments (CSV)' }))
      expect(vi.mocked(downloadCsv).mock.calls[0][0]).toBe(`payments_${TODAY}_to_${TODAY}.csv`)

      vi.mocked(fetchPaymentsForExport).mockRejectedValue(new TypeError('Failed to fetch'))
      await user.click(screen.getByRole('button', { name: 'Export payments (CSV)' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/Could not reach the server/)
      expect(downloadCsv).toHaveBeenCalledTimes(1)
    })
  })
})
