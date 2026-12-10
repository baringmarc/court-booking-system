// T48.1: Reports > Daily bookings. The confirmed bookings played on one venue-local day, the day picker's URL state
// (`date`, blank = today), the rows, the summary beside the heading, the receipt and the loading, empty and error states.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'
import { fetchDailyBookings } from './api'
import { DailyBookings } from './DailyBookings'
import type { DailyBookingRow } from './dailyBookingRows'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchDailyBookings: vi.fn(),
}))

const TZ = 'Asia/Manila'
// Fri 11 Dec 2026 in Manila (UTC+8). Midnight local is 16:00Z the day before.
const at = (hour: number, day = 11) => new Date(Date.UTC(2026, 11, day, hour - 8)).toISOString()
const TODAY_START = '2026-12-10T16:00:00.000Z'
const TODAY_END = '2026-12-11T16:00:00.000Z'
const YESTERDAY_START = '2026-12-09T16:00:00.000Z'

const row = (id: string, over: Partial<DailyBookingRow> = {}): DailyBookingRow => ({
  id, reference_code: `CB-${id.toUpperCase()}`, booking_group_id: null, parent_booking_id: null, source: 'online',
  slot_start: at(6), slot_end: at(8), court_name: 'Court 1', guest_name: 'Ana Reyes', booking_fee: 0, payments: [], refunds: [], ...over,
})
const pay = (amount: number, over: Partial<DailyBookingRow['payments'][number]> = {}): DailyBookingRow['payments'][number] =>
  ({ method: 'gcash', paid_with: null, amount, review_status: 'approved', ...over })

// Three bookings, 6 court-hours: Ana 6-8 AM (2 h), a 2-court group 8-10 and 9-10 AM (3 h), a walk-in 1-2 PM (1 h).
// Collected 710 + 1510 + 600 = 2820; refunded 100; fees 10 + 10 = 20; earnings 2700.
const day: DailyBookingRow[] = [
  row('a1', { booking_fee: 10, payments: [pay(710)], refunds: [{ amount: 100, status: 'settled' }] }),
  row('g1', {
    booking_group_id: 'grp', guest_name: 'Group Gina', slot_start: at(8), slot_end: at(10), court_name: 'Court 1', booking_fee: 10,
    payments: [pay(1510, { method: 'account', paid_with: 'BPI Savings' })],
  }),
  row('g2', { booking_group_id: 'grp', guest_name: 'Group Gina', slot_start: at(9), slot_end: at(10), court_name: 'Court 2' }),
  row('w1', { source: 'walk_in', guest_name: 'Walt Walkin', slot_start: at(13), slot_end: at(14), payments: [pay(600, { method: 'cash' })] }),
]

function Where() {
  const loc = useLocation()
  return <output data-testid="where">{loc.pathname + loc.search}</output>
}
function renderDaily(url = '/admin/reports?tab=daily') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}><DailyBookings currency="PHP" timeZone={TZ} /><Where /></MemoryRouter>
    </QueryClientProvider>,
  )
}
const params = () => new URL(screen.getByTestId('where').textContent ?? '', 'http://x').searchParams
const dayInput = () => screen.getByLabelText('Day', { exact: true }) as HTMLInputElement
const list = () => screen.findByRole('list', { name: 'Daily bookings' })

describe('DailyBookings', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T04:00:00Z') }) // 12:00 on the 11th in Manila
    setCurrentVenue({ id: 'venue-a', slug: 'a-venue', status: 'active' })
    vi.mocked(fetchDailyBookings).mockReset().mockResolvedValue(day)
  })
  afterEach(() => { vi.useRealTimers() })

  describe('the day', () => {
    it('opens on today in the venue timezone and reads from venue midnight to the next midnight', async () => {
      renderDaily()
      await list()
      expect(fetchDailyBookings).toHaveBeenCalledWith(TODAY_START, TODAY_END)
      expect(dayInput().value).toBe('2026-12-11')
      expect(dayInput()).toHaveAttribute('max', '2026-12-11')
      expect(screen.getByRole('heading', { level: 2, name: 'Fri, Dec 11' })).toBeInTheDocument()
    })

    it('is still the venue date at 1 AM (the UTC date is the day before)', async () => {
      vi.setSystemTime(new Date('2026-12-10T17:00:00Z')) // Dec 11, 01:00 in Manila
      renderDaily()
      await list()
      expect(dayInput().value).toBe('2026-12-11')
      expect(fetchDailyBookings).toHaveBeenCalledWith(TODAY_START, TODAY_END)
    })

    it('is still the venue date at 11:30 PM', async () => {
      vi.setSystemTime(new Date('2026-12-11T15:30:00Z')) // Dec 11, 23:30 in Manila
      renderDaily()
      await list()
      expect(dayInput().value).toBe('2026-12-11')
      expect(fetchDailyBookings).toHaveBeenCalledWith(TODAY_START, TODAY_END)
    })

    it('reads the day in the URL (date=YYYY-MM-DD)', async () => {
      renderDaily('/admin/reports?tab=daily&date=2026-12-09')
      await list()
      expect(dayInput().value).toBe('2026-12-09')
      expect(fetchDailyBookings).toHaveBeenCalledWith('2026-12-08T16:00:00.000Z', '2026-12-09T16:00:00.000Z')
      expect(screen.getByRole('heading', { level: 2, name: 'Wed, Dec 9' })).toBeInTheDocument()
    })

    it.each([['a future day', '2026-12-25'], ['an invalid value', 'not-a-date'], ['an impossible date', '2026-02-31']])(
      '%s in the URL reads as today',
      async (_label, value) => {
        renderDaily(`/admin/reports?tab=daily&date=${value}`)
        await list()
        expect(dayInput().value).toBe('2026-12-11')
        expect(fetchDailyBookings).toHaveBeenCalledWith(TODAY_START, TODAY_END)
        expect(fetchDailyBookings).toHaveBeenCalledTimes(1)
      },
    )

    it('changing the date updates the date param, keeps the tab and reads that day', async () => {
      renderDaily()
      await list()
      fireEvent.change(dayInput(), { target: { value: '2026-12-05' } })
      await waitFor(() => expect(params().get('date')).toBe('2026-12-05'))
      expect(params().get('tab')).toBe('daily')
      await waitFor(() => expect(fetchDailyBookings).toHaveBeenCalledWith('2026-12-04T16:00:00.000Z', '2026-12-05T16:00:00.000Z'))
    })

    it('Previous day and Next day move one day; Next day is disabled on today and Today shows only on a past day', async () => {
      const user = userEvent.setup()
      renderDaily()
      await list()
      expect(screen.getByRole('button', { name: /next day/i })).toBeDisabled()
      expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /previous day/i }))
      await waitFor(() => expect(params().get('date')).toBe('2026-12-10'))
      expect(params().get('tab')).toBe('daily')
      expect(dayInput().value).toBe('2026-12-10')
      expect(fetchDailyBookings).toHaveBeenLastCalledWith(YESTERDAY_START, TODAY_START)
      expect(screen.getByRole('button', { name: /next day/i })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /next day/i }))
      await waitFor(() => expect(dayInput().value).toBe('2026-12-11'))
      expect(screen.getByRole('button', { name: /next day/i })).toBeDisabled()
    })

    it('Today returns from a past day to today', async () => {
      const user = userEvent.setup()
      renderDaily('/admin/reports?tab=daily&date=2026-11-20')
      await list()
      await user.click(screen.getByRole('button', { name: 'Today' }))
      await waitFor(() => expect(dayInput().value).toBe('2026-12-11'))
      expect([null, '2026-12-11']).toContain(params().get('date'))
      expect(params().get('tab')).toBe('daily')
      expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument()
    })
  })

  describe('rows', () => {
    it('shows name, reference link, court and time, how it was paid and the amount, with no date', async () => {
      renderDaily()
      const rows = within(await list()).getAllByRole('listitem')
      expect(rows).toHaveLength(3) // the group is one row
      const ana = rows[0]
      expect(within(ana).getByText('Ana Reyes')).toBeInTheDocument()
      expect(within(ana).getByRole('link', { name: 'CB-A1' })).toHaveAttribute('href', '/admin/bookings?q=CB-A1&booking=a1')
      expect(within(ana).getByText('Court 1 · 6:00–8:00 AM')).toBeInTheDocument()
      expect(ana).toHaveTextContent('₱710.00')
      expect(ana).toHaveTextContent('GCash')
      expect(ana).not.toHaveTextContent(/Dec/)
      expect(within(ana).queryByText('Group')).not.toBeInTheDocument()
      expect(within(ana).queryByText('Walk-in')).not.toBeInTheDocument()
    })

    it('folds a group into one row: the lead reference, a Group chip, every court and time, and the payment account label', async () => {
      renderDaily()
      const group = within(await list()).getAllByRole('listitem')[1]
      expect(within(group).getByRole('link', { name: 'CB-G1' })).toHaveAttribute('href', '/admin/bookings?q=CB-G1&booking=g1')
      expect(within(group).queryByRole('link', { name: 'CB-G2' })).not.toBeInTheDocument()
      expect(within(group).getByText('Group')).toBeInTheDocument()
      const slots = [within(group).getByText('Court 1 · 8:00–10:00 AM'), within(group).getByText('Court 2 · 9:00–10:00 AM')]
      expect(slots[0].compareDocumentPosition(slots[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(group).toHaveTextContent('₱1,510.00')
      expect(group).toHaveTextContent('BPI Savings')
    })

    it('marks a walk-in with a Walk-in chip and its method label', async () => {
      renderDaily()
      const walkIn = within(await list()).getAllByRole('listitem')[2]
      expect(within(walkIn).getByText('Walk-in')).toBeInTheDocument()
      expect(within(walkIn).getByText('Court 1 · 1:00–2:00 PM')).toBeInTheDocument()
      expect(walkIn).toHaveTextContent('₱600.00')
      expect(walkIn).toHaveTextContent('Cash')
    })

    it('says "No payment recorded" for a booking with no approved payment', async () => {
      vi.mocked(fetchDailyBookings).mockResolvedValue([row('p1', { payments: [pay(300, { review_status: 'pending' })] })])
      renderDaily()
      expect(await screen.findByText('No payment recorded')).toBeInTheDocument()
    })
  })

  describe('summary and receipt', () => {
    it('shows "N bookings · H court-hours" beside the day heading', async () => {
      renderDaily()
      await list()
      expect(screen.getByText('3 bookings · 6 court-hours')).toBeInTheDocument()
    })

    it('says "1 booking" for a single booking', async () => {
      vi.mocked(fetchDailyBookings).mockResolvedValue([row('a1', { payments: [pay(710)] })])
      renderDaily()
      await list()
      expect(screen.getByText('1 booking · 2 court-hours')).toBeInTheDocument()
    })

    it('adds up Collected − Refunded − Plotline fees = Your earnings', async () => {
      renderDaily()
      const receipt = await screen.findByRole('list', { name: 'Daily bookings receipt' })
      const items = within(receipt).getAllByRole('listitem')
      expect(items).toHaveLength(4)
      expect(items[0]).toHaveTextContent('Collected')
      expect(items[0]).toHaveTextContent(/₱2,820(\.00)?/)
      expect(items[1]).toHaveTextContent('Refunded')
      expect(items[1]).toHaveTextContent(/₱100(\.00)?/)
      expect(items[2]).toHaveTextContent('Plotline fees')
      expect(items[2]).toHaveTextContent(/₱20(\.00)?/)
      expect(within(items[2]).getByRole('button', { name: 'About Plotline fees' })).toBeInTheDocument()
      expect(items[3]).toHaveTextContent('Your earnings')
      expect(items[3]).toHaveTextContent(/₱2,700(\.00)?/)
    })

    it('says the totals count by play date and can differ from Insights', async () => {
      renderDaily()
      await list()
      expect(screen.getByText('Counted by play date, so these can differ from Insights, which counts payments by the day they were made.')).toBeInTheDocument()
    })
  })

  describe('states', () => {
    it('shows a loader while the day loads', () => {
      vi.mocked(fetchDailyBookings).mockReturnValue(new Promise(() => {}))
      renderDaily()
      // The test's own <output> (the URL probe) is also role=status, so find the loader by its text.
      expect(screen.getByText('Loading…')).toBeInTheDocument()
    })

    it('an empty day says so with no list, no summary and no receipt', async () => {
      vi.mocked(fetchDailyBookings).mockResolvedValue([])
      renderDaily()
      expect(await screen.findByText('No bookings played on Fri, Dec 11.')).toBeInTheDocument()
      expect(screen.queryByRole('list', { name: 'Daily bookings' })).not.toBeInTheDocument()
      expect(screen.queryByRole('list', { name: 'Daily bookings receipt' })).not.toBeInTheDocument()
      expect(screen.queryByText(/court-hours?$/)).not.toBeInTheDocument()
    })

    it('shows an error with Try again, which reads the day again', async () => {
      const user = userEvent.setup()
      vi.mocked(fetchDailyBookings).mockRejectedValueOnce(new Error('day down')).mockResolvedValue(day)
      renderDaily()
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await list()).toBeInTheDocument()
      expect(fetchDailyBookings).toHaveBeenCalledTimes(2)
    })
  })
})
