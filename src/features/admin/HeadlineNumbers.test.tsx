// T40.4: the four headline cards: figure, change, subline, trend line and link, with their own loading, error and
// zero states. Mocked reads; Asia/Manila, Monday 2030-01-07, 4 PM (08:00 UTC).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseEarnings, type Earnings, type HourTotals } from './earnings'

const h = vi.hoisted(() => ({
  earnings: {} as Record<string, unknown>,
  pending: new Set<string>(),
  errors: {} as Record<string, Error>,
  payments: [] as unknown[],
  paymentsError: null as Error | null,
  paymentsRefetch: undefined as unknown as ReturnType<typeof vi.fn>,
  errorRefetch: undefined as unknown as ReturnType<typeof vi.fn>,
  bookings: [] as unknown[],
  earningsCalls: [] as [string, string][],
  paymentsCalls: [] as unknown[][],
  bookingsCalls: [] as unknown[][],
}))

vi.mock('./hooks', () => ({
  useEarnings: (from: string, to: string) => {
    const key = `${from}|${to}`
    h.earningsCalls.push([from, to])
    if (h.pending.has(key)) return { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    if (h.errors[key]) return { data: undefined, isPending: false, isError: true, error: h.errors[key], refetch: h.errorRefetch }
    return { data: h.earnings[key], isPending: false, isError: false, error: null, refetch: vi.fn() }
  },
  usePaymentsInRange: (...args: unknown[]) => {
    h.paymentsCalls.push(args)
    return h.paymentsError
      ? { data: undefined, isPending: false, isError: true, error: h.paymentsError, refetch: h.paymentsRefetch }
      : { data: h.payments, isPending: false, isError: false, error: null, refetch: vi.fn() }
  },
  useBookingsInRange: (...args: unknown[]) => {
    h.bookingsCalls.push(args)
    return { data: h.bookings, isPending: false, isError: false, error: null, refetch: vi.fn() }
  },
}))

import { HeadlineNumbers, type HeadlineBooking } from './HeadlineNumbers'

const NOW = new Date('2030-01-07T08:00:00.000Z') // 4 PM in Manila
const TODAY = '2030-01-07'
const hours = (openHours: number, blackoutHours: number, soldHours: number): HourTotals => ({ openHours, blackoutHours, soldHours, openPlayHours: 0 })
function earn(o: { collected?: number; courts?: HourTotals[]; daily?: Earnings['daily'] }): Earnings {
  return {
    ...parseEarnings({}),
    collected: { total: o.collected ?? 0, count: 0, byMethod: [] },
    daily: o.daily ?? [],
    courts: (o.courts ?? []).map((c, i) => ({ courtId: `c${i}`, name: `Court ${i}`, sport: 'tennis' as const, ...c })),
  }
}
const booking = (status: HeadlineBooking['status'], slot_end: string, amount_due = 0): HeadlineBooking => ({ status, slot_end, amount_due })
const rb = (slot_start: string, status = 'confirmed') => ({ court_id: 'c1', slot_start, slot_end: slot_start, status, total_amount: 100 })

// Today (Manila): confirmed ended 10 AM, completed ended 1 PM, pending_payment until 6 PM owing 200, payment_submitted until 8 PM owing 100.5.
const todays: HeadlineBooking[] = [
  booking('completed', ('2030-01-07T02:00:00.000Z')),
  booking('completed', ('2030-01-07T05:00:00.000Z')),
  booking('pending_payment', ('2030-01-07T10:00:00.000Z'), 200),
  booking('payment_submitted', ('2030-01-07T12:00:00.000Z'), 100.5),
]

function setup() {
  h.earnings = {
    // today and yesterday, for occupancy: 15 of 30 bookable h today (50%), 8 of 32 yesterday (25%).
    [`${TODAY}|${TODAY}`]: earn({ collected: 1250, courts: [hours(16, 0, 8), hours(16, 2, 7)] }),
    '2030-01-06|2030-01-06': earn({ collected: 1000, courts: [hours(16, 0, 4), hours(16, 0, 4)] }),
    // 14 days, for the trends.
    '2029-12-25|2030-01-07': earn({
      collected: 9000,
      daily: [
        { date: '2030-01-06', collected: 1000, soldHours: 8 },
        { date: '2030-01-07', collected: 1250, soldHours: 15 },
      ],
    }),
    // this month so far (7 days) and the same days of last month.
    '2030-01-01|2030-01-07': earn({ collected: 7000 }),
    '2029-12-01|2029-12-07': earn({ collected: 5000 }),
  }
  h.pending = new Set()
  h.errors = {}
  h.payments = [
    { amount: 1000, received_at: '2030-01-07T02:00:00.000Z', review_status: 'approved' },
    { amount: 250, received_at: '2030-01-07T05:00:00.000Z', review_status: 'approved' },
    { amount: 600, received_at: '2030-01-06T03:00:00.000Z', review_status: 'approved' }, // yesterday before 4 PM
    { amount: 400, received_at: '2030-01-06T10:00:00.000Z', review_status: 'approved' }, // yesterday after 4 PM: not compared
    { amount: 999, received_at: '2030-01-07T03:00:00.000Z', review_status: 'rejected' },
  ]
  h.paymentsError = null
  h.paymentsRefetch = vi.fn()
  h.errorRefetch = vi.fn()
  h.bookings = [
    rb('2030-01-04T02:00:00.000Z'), rb('2030-01-04T04:00:00.000Z'), // 2030-01-04: 2 (one counted? see below)
    rb('2030-01-05T02:00:00.000Z'), rb('2030-01-05T03:00:00.000Z'), // 01-05: 2
    rb('2030-01-06T02:00:00.000Z'), rb('2030-01-06T03:00:00.000Z'), rb('2030-01-06T04:00:00.000Z'), rb('2030-01-06T05:00:00.000Z', 'cancelled'), // 01-06: 3 active
    rb('2030-01-07T01:00:00.000Z'), rb('2030-01-07T02:00:00.000Z'), rb('2030-01-07T03:00:00.000Z'), rb('2030-01-07T04:00:00.000Z'), // 01-07: 4
  ]
  h.earningsCalls = []
  h.paymentsCalls = []
  h.bookingsCalls = []
}

function view(props: Partial<React.ComponentProps<typeof HeadlineNumbers>> = {}) {
  const onRetry = vi.fn()
  render(
    <MemoryRouter>
      <HeadlineNumbers today={TODAY} now={NOW} timeZone="Asia/Manila" currency="PHP" todays={todays} todaysError={null} onRetry={onRetry} {...props} />
    </MemoryRouter>,
  )
  return { onRetry }
}
const card = (name: string) => within(screen.getByRole('heading', { level: 2, name }).closest('section')!)

describe('HeadlineNumbers (T40.4)', () => {
  beforeEach(() => { setup() })

  it('renders four cards with these headings', () => {
    view()
    const names = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)
    expect(names).toEqual(['Collected so far today', 'Bookings today', 'Occupancy today', 'Collected this month'])
  })

  it('Collected so far today: the figure, the change against yesterday by the same time, and what is still to collect', () => {
    view()
    const c = card('Collected so far today')
    expect(c.getByText('₱1,250')).toBeInTheDocument()
    expect(c.getByText('108% vs yesterday')).toBeInTheDocument() // 650 on 600
    expect(c.getByText('108% vs yesterday').closest('.change-line')).toHaveAttribute('data-direction', 'up')
    expect(c.getByText('108% vs yesterday').closest('.change-line')).toHaveAttribute('data-tone', 'good')
    expect(c.getByText('108% vs yesterday').closest('.change-line')).toHaveAttribute('title', 'Compared with yesterday by 4 PM')
    expect(c.getByText('Up 108% on yesterday by 4 PM').closest('.sr-only')).not.toBeNull()
    expect(c.getByText(/₱300\.50 still to collect · 2 bookings/)).toBeInTheDocument()
    expect(c.getByRole('link', { name: 'See earnings' })).toHaveAttribute('href', '/admin?view=insights')
  })

  it('the payments read runs from the start of yesterday to now, in the venue day', () => {
    view()
    expect(h.paymentsCalls[0].slice(0, 2)).toEqual(['2030-01-05T16:00:00.000Z', '2030-01-07T08:00:00.000Z'])
  })

  it('the bookings read covers 13 days ago to the end of today', () => {
    view()
    expect(h.bookingsCalls[0].slice(0, 2)).toEqual(['2029-12-24T16:00:00.000Z', '2030-01-07T16:00:00.000Z'])
  })

  it('Bookings today: the count, played and to come, the change against yesterday and the link', () => {
    view()
    const c = card('Bookings today')
    expect(c.getByText('4')).toBeInTheDocument()
    expect(c.getByText(/2 played · 2 to come/)).toBeInTheDocument()
    expect(c.getByText('33% vs yesterday')).toBeInTheDocument() // 4 against 3
    expect(c.getByText('33% vs yesterday').closest('.change-line')).toHaveAttribute('data-tone', 'good')
    expect(c.getByText('Up 33% on yesterday').closest('.sr-only')).not.toBeNull()
    expect(c.getByRole('link', { name: 'Open bookings' })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07')
  })

  it('Occupancy today: the share, the change in points and the booked of bookable court-hours', () => {
    view()
    const c = card('Occupancy today')
    expect(c.getByText('50%')).toBeInTheDocument()
    expect(c.getByText('25 pts vs yesterday')).toBeInTheDocument()
    expect(c.getByText('Up 25 pts on yesterday').closest('.sr-only')).not.toBeNull()
    expect(c.getByText(/15 h of 30 h/)).toBeInTheDocument()
    expect(c.getByRole('link', { name: 'See booked hours' })).toHaveAttribute('href', '/admin?view=insights')
  })

  it('Collected this month: the figure, the change against the same days of last month and the daily average', () => {
    view()
    const c = card('Collected this month')
    expect(c.getByText('₱7,000')).toBeInTheDocument()
    expect(c.getByText('40% vs last month')).toBeInTheDocument() // 2,000 on 5,000
    expect(c.getByText('40% vs last month').closest('.change-line')).toHaveAttribute('title', 'Compared with the same days last month')
    expect(c.getByText('Up 40% on the same days last month').closest('.sr-only')).not.toBeNull()
    expect(c.getByText(/₱1,000 a day on average/)).toBeInTheDocument()
    expect(c.getByRole('link', { name: 'See earnings' })).toHaveAttribute('href', '/admin?view=insights')
  })

  it('reads this month 1st to today and last month on the same days', () => {
    view()
    expect(h.earningsCalls).toContainEqual(['2030-01-01', '2030-01-07'])
    expect(h.earningsCalls).toContainEqual(['2029-12-01', '2029-12-07'])
    expect(h.earningsCalls).toContainEqual(['2029-12-25', '2030-01-07'])
  })

  it('each card has a labelled 14-day trend line whose text lists its values', () => {
    view()
    const collected = card('Collected so far today').getByRole('img', { name: /Collected per day, last 14 days/ })
    expect(collected.getAttribute('aria-label')).toMatch(/₱1,000, ₱1,250$/)
    const bookings = card('Bookings today').getByRole('img', { name: /Bookings per day, last 14 days/ })
    expect(bookings.getAttribute('aria-label')).toMatch(/: (0, ){10}2, 2, 3, 4$/) // Dec 25–Jan 3 empty, then 2, 2, 3, 4
    const occupancy = card('Occupancy today').getByRole('img', { name: /Booked hours per day, last 14 days/ })
    expect(occupancy.getAttribute('aria-label')).toMatch(/: (0 h, )*8 h, 15 h$/)
    expect(card('Collected this month').getByRole('img', { name: /Collected per day, last 14 days/ })).toBeInTheDocument()
    // The caption is visible text too.
    expect(card('Bookings today').getByText(/Bookings per day, last 14 days/, { selector: ':not(svg)' })).toBeVisible()
  })

  it('zero state: ₱0 and 0, with the comparison from compareValues, and a flat trend', () => {
    h.earnings = {
      [`${TODAY}|${TODAY}`]: earn({}), '2030-01-06|2030-01-06': earn({}), '2029-12-25|2030-01-07': earn({}),
      '2030-01-01|2030-01-07': earn({}), '2029-12-01|2029-12-07': earn({}),
    }
    h.payments = []
    h.bookings = []
    const { container } = render(
      <MemoryRouter>
        <HeadlineNumbers today={TODAY} now={NOW} timeZone="Asia/Manila" currency="PHP" todays={[]} todaysError={null} onRetry={vi.fn()} />
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('heading', { name: 'Collected so far today' }).closest('section')!).getByText('₱0')).toBeInTheDocument()
    const bookings = card('Bookings today')
    expect(bookings.getByText('0')).toBeInTheDocument()
    expect(bookings.getByText('the same as yesterday')).toBeInTheDocument()
    expect(bookings.getByText('The same as yesterday').closest('.sr-only')).not.toBeNull()
    expect(card('Occupancy today').queryByText('NaN%')).not.toBeInTheDocument()
    expect(container.innerHTML).not.toContain('NaN')
  })

  it('a Collected card with no payments yesterday still compares (zero is not "nothing")', () => {
    h.payments = [{ amount: 250, received_at: '2030-01-07T05:00:00.000Z', review_status: 'approved' }]
    view()
    expect(card('Collected so far today').getByText('₱250 vs yesterday')).toBeInTheDocument() // no percentage from zero
  })

  it('loading: a card whose read is pending shows a loader while the others show their figures', () => {
    h.pending.add(`${TODAY}|${TODAY}`)
    view()
    const occupancy = card('Occupancy today')
    expect(occupancy.getByRole('status')).toBeInTheDocument()
    expect(occupancy.queryByText('50%')).not.toBeInTheDocument()
    expect(card('Collected this month').getByText('₱7,000')).toBeInTheDocument()
    expect(card('Bookings today').getByText('4')).toBeInTheDocument()
  })

  it("loading: Bookings today waits for today's bookings (null)", () => {
    view({ todays: null })
    const c = card('Bookings today')
    expect(c.getByRole('status')).toBeInTheDocument()
    expect(c.queryByText('4')).not.toBeInTheDocument()
    expect(card('Collected this month').getByText('₱7,000')).toBeInTheDocument()
  })

  it('error: a failed payments read shows a retry on Collected so far today only', async () => {
    h.paymentsError = new Error('payments broke')
    view()
    const c = card('Collected so far today')
    expect(c.getByRole('alert')).toHaveTextContent('payments broke')
    await userEvent.click(c.getByRole('button', { name: 'Try again' }))
    expect(h.paymentsRefetch).toHaveBeenCalled()
    expect(card('Collected this month').queryByRole('alert')).not.toBeInTheDocument()
    expect(card('Bookings today').queryByRole('alert')).not.toBeInTheDocument()
  })

  it("error: a failed schedule read shows a retry on Bookings today that calls onRetry", async () => {
    const { onRetry } = view({ todays: null, todaysError: new Error('schedule broke') })
    const c = card('Bookings today')
    expect(c.getByRole('alert')).toHaveTextContent('schedule broke')
    await userEvent.click(c.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
    expect(card('Collected this month').queryByRole('alert')).not.toBeInTheDocument()
  })

  it('error: a failed earnings read for this month shows a retry on that card only', () => {
    h.errors['2030-01-01|2030-01-07'] = new Error('month broke')
    view()
    expect(card('Collected this month').getByRole('alert')).toHaveTextContent('month broke')
    expect(card('Collected this month').getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(card('Bookings today').queryByRole('alert')).not.toBeInTheDocument()
  })
})
