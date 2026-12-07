import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../lib/database.types'
import { addDays } from '../../lib/time'
import {
  fetchBookingsForExport, fetchBookingsInRange, fetchEarnings, fetchPaymentsForExport, fetchSchedule, type ExportBooking, type RangeBooking,
  type ScheduleData,
} from './api'
import { fetchPlatformFee } from '../booking/api'
import { downloadCsv } from './csv'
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
// The fee note reads the current fee (T11.14).
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))
vi.mock('./csv', async (importOriginal) => ({ ...(await importOriginal<object>()), downloadCsv: vi.fn() }))

// Sunday 2026-10-25: This month is Oct 1-25 (25 days) compared with Sep 1-25; This week is Oct 19-25 compared with Oct 12-18.
const TODAY = '2026-10-25'

type Patch = Record<string, Json>

/** What get_earnings answers for from-to: one daily row per day, the fixture's totals unless `patch` says otherwise. */
const result = (from: string, to: string, patch: Patch = {}): Json => {
  const days = rangeDays({ from, to })
  return {
    from, to, timezone: 'Asia/Manila',
    collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1000, count: 2 }, { method: 'paymongo', amount: 500, count: 1 }] },
    previous: { from: addDays(from, -days), to: addDays(from, -1), total: 1000, count: 2, by_method: [] },
    refunds_due: { count: 0, total: 0 },
    daily: Array.from({ length: days }, (_, i) => ({ date: addDays(from, i), collected: 100 * (i + 1), sold_hours: i + 1 })),
    courts: [
      { court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 },
      { court_id: 'B', name: 'Tennis Court', sport: 'tennis', open_hours: 16, blackout_hours: 14, sold_hours: 3, open_play_hours: 0 },
    ],
    sports: [
      { sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 },
      { sport: 'tennis', open_hours: 16, blackout_hours: 14, sold_hours: 3, open_play_hours: 0 },
    ],
    coming_up: { count: 2, value: 1300 },
    // Two online bookings paid in the period carry the ₱10 fee; total_revenue is what was collected (migration 20261120080043).
    split: {
      total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480,
      previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 },
    },
    ...patch,
  }
}

/** The mock answers by the `from` it is asked for; `patches[from]` changes that range's figures. */
function serve(patches: Record<string, Patch> = {}) {
  vi.mocked(fetchEarnings).mockImplementation(async (from: string, to: string) => result(from, to, patches[from]))
}

/** A range with nothing refunded and no fees, so Collected and Your earnings change by the same percentage. */
const plain = (total: number, previousTotal = 1000): Patch => ({
  collected: { total, count: 1, by_method: [{ method: 'cash', amount: total, count: 1 }] },
  previous: { from: '', to: '', total: previousTotal, count: 1, by_method: [] },
  refunded: { total: 0, count: 0, by_method: [], previous: { from: '', to: '', total: 0, count: 0, by_method: [] } },
  net: { total, previous: { total: previousTotal } },
  split: {
    total_revenue: total, plotline_fees: 0, owner_earnings: total,
    previous: { total_revenue: previousTotal, plotline_fees: 0, owner_earnings: previousTotal },
  },
})

const REFUNDED: Patch = {
  refunded: {
    total: 200, count: 2,
    by_method: [{ method: 'gcash', amount: 150, count: 1 }, { method: 'cash', amount: 50, count: 1 }],
    previous: { from: '', to: '', total: 100, count: 1, by_method: [] },
  },
  net: { total: 1300, previous: { total: 900 } },
}

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }

// T40.6: today's bookings by court (A: 350 + 350, B: 500, all confirmed; a cancelled one on A is ignored).
const at = (hour: number) => `2026-10-25T${String(hour).padStart(2, '0')}:00:00.000Z`
const booking = (court_id: string, hour: number, total_amount: number, status: RangeBooking['status'] = 'confirmed'): RangeBooking =>
  ({ court_id, slot_start: at(hour), slot_end: at(hour + 1), status, total_amount })
const TODAYS_BOOKINGS: RangeBooking[] = [booking('A', 1, 350), booking('A', 2, 350), booking('B', 3, 500), booking('A', 4, 999, 'cancelled')]

const FEE_NOTE = /per confirmed online booking, paid by the player/

beforeAll(async () => {
  await import('../../components/Calendar')
})

/** `search` is appended to `?view=insights` (e.g. `&period=today`). */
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

/** T42.6: the Today preset is URL state, so the tests that read "yesterday" open on it. */
async function renderToday() {
  const user = userEvent.setup()
  renderSection('&period=today')
  await screen.findByRole('list', { name: 'Earnings receipt' })
  return user
}

const region = () => screen.getByRole('region', { name: 'Earnings' })
const receiptRows = async () => within(await screen.findByRole('list', { name: 'Earnings receipt' })).getAllByRole('listitem')
const FEES = (n: number | string) => new RegExp(`^[-−]₱${n}$`)

/** A receipt row: its label and its amount (the element whose whole text is the amount). */
function expectRow(row: HTMLElement, label: string, amount: string | RegExp) {
  expect(within(row).getByText(label)).toBeInTheDocument()
  expect(within(row).getByText(amount)).toBeInTheDocument()
}

describe('EarningsSection', () => {
  beforeEach(() => {
    vi.mocked(fetchEarnings).mockReset()
    serve()
    vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue(TODAYS_BOOKINGS)
    vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
    vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  })

  it('shows a loader while the figures load', () => {
    vi.mocked(fetchEarnings).mockReturnValue(new Promise(() => {}))
    renderSection()
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('T42.6: opens on This month to date (the 1st to today) with the chart, and asks for the same days of last month', async () => {
    renderSection()
    expect(await screen.findByRole('group', { name: 'Collected per day chart' })).toBeInTheDocument()
    expect(fetchEarnings).toHaveBeenCalledWith('2026-10-01', '2026-10-25')
    expect(fetchEarnings).toHaveBeenCalledWith('2026-09-01', '2026-09-25')
    expect(fetchEarnings).not.toHaveBeenCalledWith('2026-10-01', '2026-10-31')
    expect(fetchEarnings).not.toHaveBeenCalledWith(TODAY, TODAY)
    const periods = within(screen.getByRole('group', { name: 'Period' }))
    expect(periods.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true')
    expect(periods.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('T42.6: the period buttons are Today, This week, This month, Last month and Custom range, in that order', () => {
    renderSection()
    const buttons = within(screen.getByRole('group', { name: 'Period' })).getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['Today', 'This week', 'This month', 'Last month', 'Custom range'])
  })

  describe('the receipt (T42.6, F7)', () => {
    it('lists Collected, Refunded, Plotline fees and Your earnings in that order, over a range', async () => {
      renderSection()
      await screen.findByRole('group', { name: 'Collected per day chart' })
      const rows = await receiptRows()
      expect(rows).toHaveLength(4)
      expectRow(rows[0], 'Collected', '₱1,500')
      expectRow(rows[1], 'Refunded', '₱0')
      expectRow(rows[2], 'Plotline fees', FEES(20))
      expectRow(rows[3], 'Your earnings', '₱1,480')
    })

    it('Your earnings is the last row, on the accent band (split-total), and the others are not', async () => {
      renderSection()
      const rows = await receiptRows()
      expect(rows[3]).toHaveClass('split-total')
      for (const row of rows.slice(0, 3)) expect(row).not.toHaveClass('split-total')
    })

    it('shows Refunded and the fees as negative amounts and takes the refunds off Your earnings', async () => {
      serve({ '2026-10-01': REFUNDED })
      renderSection()
      const rows = await receiptRows()
      expectRow(rows[0], 'Collected', '₱1,500')
      expectRow(rows[1], 'Refunded', FEES(200))
      expectRow(rows[2], 'Plotline fees', FEES(20))
      // 1,500 collected - 200 refunded - 20 fees.
      expectRow(rows[3], 'Your earnings', '₱1,280')
      expect(within(rows[1]).queryByText('₱200')).toBeNull()
      expect(within(rows[2]).queryByText('₱20')).toBeNull()
    })

    it('shows centavos in a refunded amount and in Your earnings', async () => {
      serve({
        '2026-10-01': {
          refunded: { total: 150.5, count: 1, by_method: [{ method: 'maya', amount: 150.5, count: 1 }], previous: { from: '', to: '', total: 0, count: 0, by_method: [] } },
        },
      })
      renderSection()
      const rows = await receiptRows()
      expectRow(rows[1], 'Refunded', FEES('150.50'))
      expectRow(rows[3], 'Your earnings', '₱1,329.50')
    })

    it('has exactly one change line for the card, worded against last month', async () => {
      serve({ '2026-10-01': plain(1500), '2026-09-01': plain(1000) })
      renderSection()
      await receiptRows()
      const lines = region().querySelectorAll('.change-line')
      expect(lines).toHaveLength(1)
      expect(within(lines[0] as HTMLElement).getByText('50% vs last month')).toBeInTheDocument()
      expect(lines[0]).toHaveAttribute('data-direction', 'up')
      expect(lines[0]).toHaveAttribute('data-tone', 'good')
      expect(within(lines[0] as HTMLElement).getByText('Up 50% on last month').closest('.sr-only')).not.toBeNull()
    })

    it('says less, with the percentage, when the figures went down (red)', async () => {
      serve({ '2026-10-01': plain(800), '2026-09-01': plain(1000) })
      renderSection()
      await receiptRows()
      const lines = region().querySelectorAll('.change-line')
      expect(lines).toHaveLength(1)
      expect(lines[0]).toHaveTextContent('20% vs last month')
      expect(lines[0]).toHaveAttribute('data-direction', 'down')
      expect(lines[0]).toHaveAttribute('data-tone', 'bad')
    })

    it('says the same when nothing changed', async () => {
      serve({ '2026-10-01': plain(1000), '2026-09-01': plain(1000) })
      renderSection()
      await receiptRows()
      const lines = region().querySelectorAll('.change-line')
      expect(lines).toHaveLength(1)
      expect(lines[0]).toHaveTextContent('the same as last month')
    })

    it('compares the month with the same days of last month, not with get_earnings\' own previous range', async () => {
      // get_earnings' own `previous` says 5,000; the comparison range (Sep 1-25) says 1,000: 1,500 against 1,000 is 50%.
      serve({ '2026-10-01': { ...plain(1500), previous: { from: '2026-08-31', to: '2026-09-30', total: 5000, count: 1, by_method: [] } }, '2026-09-01': plain(1000) })
      renderSection()
      await receiptRows()
      expect(region().querySelector('.change-line')).toHaveTextContent('50% vs last month')
    })

    it('leaves out the percentage when there was nothing before (Today)', async () => {
      serve({ [TODAY]: plain(360, 0) })
      await renderToday()
      const lines = region().querySelectorAll('.change-line')
      expect(lines).toHaveLength(1)
      expect(lines[0]).toHaveTextContent('₱360 vs yesterday')
    })

    it('still shows the figures when the comparison range fails to load, with no error for it', async () => {
      vi.mocked(fetchEarnings).mockImplementation(async (from: string, to: string) => {
        if (from === '2026-09-01') throw new TypeError('Failed to fetch')
        return result(from, to)
      })
      renderSection()
      const rows = await receiptRows()
      expectRow(rows[0], 'Collected', '₱1,500')
      expectRow(rows[3], 'Your earnings', '₱1,480')
      expect(screen.queryByText(/Could not reach the server/)).toBeNull()
    })

    it('reads a missing split as zero fees and zero earnings', async () => {
      serve({ '2026-10-01': { split: null } })
      renderSection()
      const rows = await receiptRows()
      expectRow(rows[2], 'Plotline fees', /^-?₱0$/)
      expectRow(rows[3], 'Your earnings', '₱0')
    })

    it('Net, Total revenue, Your earnings after fees, After Plotline fees and the Revenue split are gone, and Collected and Refunded are not headings', async () => {
      renderSection()
      await screen.findByRole('group', { name: 'Collected per day chart' })
      await receiptRows()
      for (const name of ['Net', 'Total revenue', 'Your earnings after fees', 'After Plotline fees', 'Collected', 'Refunded']) {
        expect(screen.queryByRole('heading', { name }), name).toBeNull()
      }
      expect(screen.queryByRole('list', { name: 'Revenue split' })).toBeNull()
      expect(screen.queryByText('Total revenue')).toBeNull()
      expect(screen.queryByText('Collected minus refunded.')).toBeNull()
    })

    it('keeps Paid with, in a list named Collected by method, under the receipt', async () => {
      renderSection()
      await screen.findByRole('group', { name: 'Collected per day chart' })
      const receipt = await screen.findByRole('list', { name: 'Earnings receipt' })
      const paidWith = screen.getByRole('heading', { name: 'Paid with' })
      expect(receipt.compareDocumentPosition(paidWith) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      const methods = within(screen.getByRole('list', { name: 'Collected by method' })).getAllByRole('listitem')
      expect(methods.map((li) => li.textContent)).toEqual(['Cash (2)₱1,000', 'PayMongo (1)₱500'])
    })

    it('says so under Paid with when nothing was collected', async () => {
      serve({ '2026-10-01': { collected: { total: 0, count: 0, by_method: [] } } })
      renderSection()
      await receiptRows()
      expect(within(screen.getByRole('heading', { name: 'Paid with' }).closest('section')!).getByText('Nothing collected in this period.')).toBeInTheDocument()
    })
  })

  describe('over a range, the side column (T42.6)', () => {
    it('has Average per day, Coming up and Rebooked weekly as headings, and no Refunded or Net figure', async () => {
      renderSection()
      await screen.findByRole('group', { name: 'Collected per day chart' })
      for (const name of ['Average per day', 'Coming up', 'Rebooked weekly']) {
        expect(await screen.findByRole('heading', { name, level: 3 }), name).toBeInTheDocument()
      }
    })

    it('Average per day divides by the days so far: 1,500 over the 25 days up to today', async () => {
      renderSection()
      const card = (await screen.findByRole('heading', { name: 'Average per day' })).closest('section')!
      expect(within(card).getByText('₱60')).toBeInTheDocument()
    })

    it('Coming up shows the count and what it is worth', async () => {
      renderSection()
      const card = (await screen.findByRole('heading', { name: 'Coming up' })).closest('section')!
      expect(within(card).getByText('2')).toHaveClass('big-number')
      expect(within(card).getByText('confirmed bookings not played yet, worth ₱1,300.')).toBeInTheDocument()
    })
  })

  describe('Today (T42.6)', () => {
    it('uses the receipt for the day\'s figures, with Coming up, and no chart, average or old headings', async () => {
      await renderToday()
      const rows = await receiptRows()
      expect(rows).toHaveLength(4)
      expectRow(rows[0], 'Collected', '₱1,500')
      expectRow(rows[1], 'Refunded', '₱0')
      expectRow(rows[2], 'Plotline fees', FEES(20))
      expectRow(rows[3], 'Your earnings', '₱1,480')
      expect(rows[3]).toHaveClass('split-total')
      expect(screen.getByRole('heading', { name: 'Coming up' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Average per day' })).toBeNull()
      for (const name of ['Net', 'Your earnings after fees', 'After Plotline fees', 'Refunded', 'Collected']) {
        expect(screen.queryByRole('heading', { name }), name).toBeNull()
      }
      expect(screen.queryByRole('list', { name: 'Revenue split' })).toBeNull()
      expect(screen.queryByRole('group', { name: 'Collected per day chart' })).toBeNull()
      expect(document.querySelector('.revenue-layout')).toBeNull()
    })

    it('stays selectable and asks for today alone, with no comparison range', async () => {
      await renderToday()
      expect(fetchEarnings).toHaveBeenCalledWith(TODAY, TODAY)
      expect(fetchEarnings).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'false')
    })

    it("shows today's money by method, the change since yesterday, and what's coming up", async () => {
      serve({
        [TODAY]: {
          ...plain(1500, 1000),
          collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1000, count: 2 }, { method: 'paymongo', amount: 500, count: 1 }] },
        },
      })
      await renderToday()
      expect(region().querySelectorAll('.change-line')).toHaveLength(1)
      expect(region().querySelector('.change-line')).toHaveTextContent('50% vs yesterday')
      const methods = within(screen.getByRole('list', { name: 'Collected by method' })).getAllByRole('listitem')
      expect(methods.map((li) => li.textContent)).toEqual(['Cash (2)₱1,000', 'PayMongo (1)₱500'])
      expect(screen.getByText('confirmed bookings not played yet, worth ₱1,300.')).toBeInTheDocument()

      // T40.6: courts ranked: Tennis Court (100%, capped) before Badminton 1 (25%).
      expect(fetchBookingsInRange).toHaveBeenCalledWith('2026-10-24T16:00:00.000Z', '2026-10-25T16:00:00.000Z')
      const ranked = await screen.findByRole('table', { name: 'Courts ranked by occupancy' })
      // T42.7: no Sport column; the Occupancy and Court revenue headers also hold a toggletip.
      const heads = within(ranked).getAllByRole('columnheader')
      expect(heads).toHaveLength(5)
      expect(heads.map((h) => /^(Court revenue|Court|Occupancy|Booked|Open play)/.exec(h.textContent ?? '')?.[1])).toEqual(
        ['Court', 'Occupancy', 'Booked', 'Open play', 'Court revenue'])
      const rows = within(ranked).getAllByRole('row').slice(1).map((r) => r.textContent)
      expect(rows).toEqual([
        'Tennis Court100%3 h0 h₱500',
        'Badminton 125%4 h2 h₱700',
        'All courts39%7 h2 h₱1,200',
      ])
      // Today is one day: no heatmap, no chart.
      expect(screen.queryByRole('table', { name: 'Booked hours by day and time' })).toBeNull()
      expect(screen.queryByRole('table', { name: 'Collected per day', hidden: true })).toBeNull()
    })

    it('says when nothing came in, and shows the refunds owed apart, linked to settle them', async () => {
      serve({
        [TODAY]: {
          collected: { total: 0, count: 0, by_method: [] },
          previous: { from: '2026-10-24', to: '2026-10-24', total: 0, count: 0, by_method: [] },
          refunds_due: { count: 1, total: 300 },
          coming_up: { count: 1, value: 300 },
          split: { total_revenue: 0, plotline_fees: 0, owner_earnings: 0, previous: { total_revenue: 0, plotline_fees: 0, owner_earnings: 0 } },
        },
      })
      await renderToday()
      expect(await screen.findByText('Nothing collected in this period.')).toBeInTheDocument()
      expect(region().querySelector('.change-line')).toHaveTextContent('the same as yesterday')
      const rows = await receiptRows()
      expectRow(rows[0], 'Collected', '₱0')
      expectRow(rows[3], 'Your earnings', '₱0')
      const owed = screen.getByText(/Refunds owed:/)
      expect(owed).toHaveTextContent('Refunds owed: ₱300 (1 refund). Settle them')
      expect(owed).toHaveAttribute('role', 'status')
      expect(within(owed).getByRole('link', { name: 'Settle them' })).toHaveAttribute('href', '/admin/bookings?status=all&refund=owed')
      expect(screen.queryByText(/received online but not accepted/)).not.toBeInTheDocument()
      expect(screen.getByText('confirmed booking not played yet, worth ₱300.')).toBeInTheDocument()
    })
  })

  it('with one court, the ranking has that court and an All courts row with the same figures', async () => {
    vi.mocked(fetchEarnings).mockImplementation(async (from: string, to: string) => result(from, to, {
      courts: [{ court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 10, blackout_hours: 0, sold_hours: 5, open_play_hours: 0 }],
      sports: [{ sport: 'badminton', open_hours: 10, blackout_hours: 0, sold_hours: 5, open_play_hours: 0 }],
    }))
    renderSection()
    const ranked = await screen.findByRole('table', { name: 'Courts ranked by occupancy' })
    const rows = within(ranked).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(/^Badminton 150%5 h0 h₱700$/)
    expect(rows[1]).toHaveTextContent(/^All courts50%5 h0 h₱700$/)
  })

  it('asks for valid dates on a custom range before loading', async () => {
    const user = userEvent.setup()
    renderSection()
    await screen.findByRole('group', { name: 'Collected per day chart' })
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    expect(fetchEarnings).toHaveBeenCalledWith('2026-09-26', TODAY) // the last 30 days by default
    const to = screen.getByRole('group', { name: 'To' })
    await user.click(within(to).getByRole('button', { name: 'Choose a date, Sun, Oct 25' }))
    const dialog = await screen.findByRole('dialog', { name: 'To' })
    await user.click(await within(dialog).findByRole('button', { name: 'Go to the Previous Month' }))
    await user.click(within(dialog).getByRole('button', { name: /September 1st, 2026/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('The end date is before the start date.')
  })

  describe('the fee note, in a toggletip (T42.6, F25)', () => {
    it('is behind an "About Plotline fees" button, and the text stays in the DOM, with the current fee in the venue currency', async () => {
      renderSection()
      await receiptRows()
      const note = await screen.findByText(FEE_NOTE)
      expect(note).toHaveTextContent("Plotline fees are Plotline's booking fee: ₱10 per confirmed online booking, paid by the player")
      expect(screen.getByRole('button', { name: 'About Plotline fees' })).toHaveAttribute('aria-expanded', 'false')
    })

    it('opens on click and closes on Escape', async () => {
      const user = userEvent.setup()
      renderSection()
      const button = await screen.findByRole('button', { name: 'About Plotline fees' })
      await user.click(button)
      expect(button).toHaveAttribute('aria-expanded', 'true')
      await user.keyboard('{Escape}')
      expect(button).toHaveAttribute('aria-expanded', 'false')
    })

    it('belongs to the Plotline fees row', async () => {
      renderSection()
      const rows = await receiptRows()
      expect(within(rows[2]).getByRole('button', { name: 'About Plotline fees' })).toBeInTheDocument()
      expect(within(rows[2]).getByText(FEE_NOTE)).toBeInTheDocument()
    })

    it('shows centavos when the fee has them', async () => {
      vi.mocked(fetchPlatformFee).mockResolvedValue(12.5)
      renderSection()
      expect(await screen.findByText(FEE_NOTE)).toHaveTextContent('₱12.50 per confirmed online booking, paid by the player')
    })

    it('leaves out the note while the fee loads, and still shows the receipt', async () => {
      vi.mocked(fetchPlatformFee).mockReturnValue(new Promise(() => {}))
      renderSection()
      expect(await receiptRows()).toHaveLength(4)
      expect(screen.queryByText(FEE_NOTE)).toBeNull()
    })

    it('leaves out the note when the fee fails to load, and the rest of the section still renders', async () => {
      const failure = Promise.reject(new TypeError('Failed to fetch'))
      failure.catch(() => {})
      vi.mocked(fetchPlatformFee).mockReturnValue(failure)
      renderSection()
      expect(await receiptRows()).toHaveLength(4)
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(fetchPlatformFee).toHaveBeenCalled()
      expect(screen.queryByText(FEE_NOTE)).toBeNull()
      expect(screen.queryByText(/Could not reach the server/)).toBeNull()
      expect(screen.getByRole('list', { name: 'Collected by method' })).toBeInTheDocument()
    })
  })

  it('shows an error with a retry', async () => {
    vi.mocked(fetchEarnings).mockRejectedValue(new TypeError('Failed to fetch'))
    renderSection()
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument()
    serve()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('list', { name: 'Earnings receipt' })).toBeInTheDocument()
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

    it('T42.6: on open the export covers this month to date, the range shown', async () => {
      const user = userEvent.setup()
      renderSection()
      await screen.findByRole('group', { name: 'Collected per day chart' })
      await user.click(screen.getByRole('button', { name: 'Export bookings (CSV)' }))
      // Oct 1 midnight to the midnight after Oct 25, Manila.
      expect(fetchBookingsForExport).toHaveBeenCalledWith('2026-09-30T16:00:00.000Z', '2026-10-25T16:00:00.000Z')
      expect(vi.mocked(downloadCsv).mock.calls[0][0]).toBe('bookings_2026-10-01_to_2026-10-25.csv')
    })

    it('T42.6: Last month exports the whole previous month', async () => {
      const user = userEvent.setup()
      renderSection('&period=last-month')
      await screen.findByRole('group', { name: 'Collected per day chart' })
      await user.click(screen.getByRole('button', { name: 'Export payments (CSV)' }))
      expect(vi.mocked(downloadCsv).mock.calls[0][0]).toBe('payments_2026-09-01_to_2026-09-30.csv')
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
