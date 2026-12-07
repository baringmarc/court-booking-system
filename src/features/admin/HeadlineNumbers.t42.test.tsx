// T42.4: Today at a glance, one card with three figures (payments received, bookings, occupancy), each loading and
// failing on its own. Mocked reads; Asia/Manila, Monday 2030-01-07, 4 PM (08:00 UTC).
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
  usePaymentsInRange: () =>
    h.paymentsError
      ? { data: undefined, isPending: false, isError: true, error: h.paymentsError, refetch: h.paymentsRefetch }
      : { data: h.payments, isPending: false, isError: false, error: null, refetch: vi.fn() },
  useBookingsInRange: (...args: unknown[]) => {
    h.bookingsCalls.push(args)
    return { data: h.bookings, isPending: false, isError: false, error: null, refetch: vi.fn() }
  },
}))

import { HeadlineNumbers, type HeadlineBooking } from './HeadlineNumbers'

const NOW = new Date('2030-01-07T08:00:00.000Z') // 4 PM in Manila
const TODAY = '2030-01-07'
const hours = (openHours: number, blackoutHours: number, soldHours: number): HourTotals => ({ openHours, blackoutHours, soldHours, openPlayHours: 0 })
function earn(courts: HourTotals[]): Earnings {
  return {
    ...parseEarnings({}),
    courts: courts.map((c, i) => ({ courtId: `c${i}`, name: `Court ${i}`, sport: 'tennis' as const, ...c })),
  }
}
const booking = (status: HeadlineBooking['status'], slot_end: string, amount_due = 0, reference_code = 'REF0000'): HeadlineBooking => ({ status, slot_end, amount_due, reference_code })
const rb = (slot_start: string, status = 'confirmed') => ({ court_id: 'c1', slot_start, slot_end: slot_start, status, total_amount: 100 })

// Today (Manila): 2 completed, pending_payment owing 200 until 6 PM, payment_submitted owing 100.5 until 8 PM.
const todays: HeadlineBooking[] = [
  booking('completed', '2030-01-07T02:00:00.000Z'),
  booking('completed', '2030-01-07T05:00:00.000Z'),
  booking('pending_payment', '2030-01-07T10:00:00.000Z', 200),
  booking('payment_submitted', '2030-01-07T12:00:00.000Z', 100.5),
]

function setup() {
  h.earnings = {
    // 15 of 30 bookable h today (50%: 32 open - 2 blackout), 8 of 32 yesterday (25%).
    [`${TODAY}|${TODAY}`]: earn([hours(16, 0, 8), hours(16, 2, 7)]),
    '2030-01-06|2030-01-06': earn([hours(16, 0, 4), hours(16, 0, 4)]),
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
  // 2030-01-06 (Manila): 3 active + 1 cancelled; 2030-01-07: 4.
  h.bookings = [
    rb('2030-01-06T02:00:00.000Z'), rb('2030-01-06T03:00:00.000Z'), rb('2030-01-06T04:00:00.000Z'), rb('2030-01-06T05:00:00.000Z', 'cancelled'),
    rb('2030-01-07T01:00:00.000Z'), rb('2030-01-07T02:00:00.000Z'), rb('2030-01-07T03:00:00.000Z'), rb('2030-01-07T04:00:00.000Z'),
  ]
  h.earningsCalls = []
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
const glance = () => within(screen.getByRole('heading', { level: 2, name: 'Today at a glance' }).closest('section')!)

describe('HeadlineNumbers, Today at a glance (T42.4)', () => {
  beforeEach(() => { setup() })

  it('one card: a single level-2 heading and three level-3 figure labels, in order', () => {
    view()
    expect(screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)).toEqual(['Today at a glance'])
    expect(screen.getAllByRole('heading', { level: 3 }).map((el) => el.textContent)).toEqual(['Payments received today', 'Bookings today', 'Occupancy today'])
    expect(screen.getAllByRole('heading', { level: 3 }).every((el) => glance().getByRole('heading', { level: 3, name: el.textContent! }))).toBe(true)
  })

  it('the old four cards, trends and month figure are gone', () => {
    view()
    for (const name of ['Collected so far today', 'Collected this month']) expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /per day|last 14 days/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/a day on average/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See booked hours' })).not.toBeInTheDocument()
  })

  it('Payments received today: the figure, change against yesterday by the same time, and what is still to collect', () => {
    view()
    const c = glance()
    expect(c.getByText('₱1,250')).toBeInTheDocument()
    const line = c.getByText('108% vs yesterday').closest('.change-line')
    expect(line).toHaveAttribute('data-direction', 'up')
    expect(line).toHaveAttribute('title', 'Compared with yesterday by 4 PM')
    expect(c.getByText('Up 108% on yesterday by 4 PM').closest('.sr-only')).not.toBeNull()
    expect(c.getByText(/₱300\.50 still to collect · 2 bookings/)).toBeInTheDocument()
  })

  it('Bookings today: the count is a link to the bookings page filtered to today, named Open bookings', () => {
    view()
    const link = glance().getByRole('link', { name: /^Open bookings/ })
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07')
    expect(link).toHaveAccessibleName('Open bookings: 4 today')
    expect(link).toHaveTextContent('4')
  })

  it('Bookings today: played and to come, and the change against yesterday (4 on 3)', () => {
    view()
    const c = glance()
    expect(c.getByText(/2 played · 2 to come/)).toBeInTheDocument()
    expect(c.getByText('33% vs yesterday').closest('.change-line')).toHaveAttribute('data-tone', 'good')
    expect(c.getByText('Up 33% on yesterday').closest('.sr-only')).not.toBeNull()
  })

  it('the bookings read covers only yesterday 00:00 to tomorrow 00:00, not 14 days', () => {
    view()
    expect(h.bookingsCalls.length).toBeGreaterThan(0)
    for (const call of h.bookingsCalls) expect(call.slice(0, 2)).toEqual(['2030-01-05T16:00:00.000Z', '2030-01-07T16:00:00.000Z'])
  })

  it('Occupancy today: the share, the change in points and the booked of bookable court-hours', () => {
    view()
    const c = glance()
    expect(c.getByText('50%')).toBeInTheDocument()
    expect(c.getByText('25 pts vs yesterday')).toBeInTheDocument()
    expect(c.getByText('Up 25 pts on yesterday').closest('.sr-only')).not.toBeNull()
    expect(c.getByText(/15 h of 30 h.*court-hours booked/)).toBeInTheDocument()
  })

  it('reads earnings for today and yesterday only (no 14-day or month range)', () => {
    view()
    expect(h.earningsCalls.length).toBeGreaterThan(0)
    for (const call of h.earningsCalls) expect([`${TODAY}|${TODAY}`, '2030-01-06|2030-01-06']).toContain(call.join('|'))
  })

  it('one link to Insights: See earnings in Insights, on the today period', () => {
    view()
    expect(glance().getByRole('link', { name: 'See earnings in Insights' })).toHaveAttribute('href', '/admin?view=insights&period=today')
    expect(glance().getAllByRole('link')).toHaveLength(2) // that one and the bookings figure
  })

  it('zero state shows ₱0, 0, the same as yesterday and no NaN', () => {
    h.earnings = { [`${TODAY}|${TODAY}`]: earn([]), '2030-01-06|2030-01-06': earn([]) }
    h.payments = []
    h.bookings = []
    const { container } = render(
      <MemoryRouter>
        <HeadlineNumbers today={TODAY} now={NOW} timeZone="Asia/Manila" currency="PHP" todays={[]} todaysError={null} onRetry={vi.fn()} />
      </MemoryRouter>,
    )
    expect(within(container).getByText('₱0')).toBeInTheDocument()
    expect(within(container).getByRole('link', { name: 'Open bookings: 0 today' })).toBeInTheDocument()
    // Payments (0 on 0) and Bookings (0 on 0) both compare as the same as yesterday.
    expect(within(container).getAllByText('the same as yesterday')).toHaveLength(2)
    expect(container.innerHTML).not.toContain('NaN')
  })

  it('loading: a pending earnings read shows one loader while the other figures show', () => {
    h.pending.add(`${TODAY}|${TODAY}`)
    view()
    const c = glance()
    expect(c.getAllByRole('status')).toHaveLength(1)
    expect(c.queryByText('50%')).not.toBeInTheDocument()
    expect(c.getByText('₱1,250')).toBeInTheDocument()
    expect(c.getByRole('link', { name: /^Open bookings/ })).toBeInTheDocument()
  })

  it("loading: Bookings today waits for today's bookings (null) while payments and occupancy show", () => {
    view({ todays: null })
    const c = glance()
    expect(c.getAllByRole('status')).toHaveLength(1)
    expect(c.queryByRole('link', { name: /^Open bookings/ })).not.toBeInTheDocument()
    expect(c.getByText('₱1,250')).toBeInTheDocument()
    expect(c.getByText('50%')).toBeInTheDocument()
  })

  it('error: a failed payments read shows one alert with a retry, and the other figures stay', async () => {
    h.paymentsError = new Error('payments broke')
    view()
    const c = glance()
    expect(c.getAllByRole('alert')).toHaveLength(1)
    expect(c.getByRole('alert')).toHaveTextContent('payments broke')
    await userEvent.click(c.getByRole('button', { name: 'Try again' }))
    expect(h.paymentsRefetch).toHaveBeenCalled()
    expect(c.getByText('50%')).toBeInTheDocument()
    expect(c.getByRole('link', { name: /^Open bookings/ })).toBeInTheDocument()
  })

  it('error: a failed schedule read shows a retry on Bookings today that calls onRetry', async () => {
    const { onRetry } = view({ todays: null, todaysError: new Error('schedule broke') })
    const c = glance()
    expect(c.getAllByRole('alert')).toHaveLength(1)
    expect(c.getByRole('alert')).toHaveTextContent('schedule broke')
    await userEvent.click(c.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
    expect(c.getByText('₱1,250')).toBeInTheDocument()
  })

  it('error: a failed occupancy read shows a retry for that figure only', async () => {
    h.errors['2030-01-06|2030-01-06'] = new Error('occupancy broke')
    view()
    const c = glance()
    expect(c.getAllByRole('alert')).toHaveLength(1)
    expect(c.getByRole('alert')).toHaveTextContent('occupancy broke')
    await userEvent.click(c.getByRole('button', { name: 'Try again' }))
    expect(h.errorRefetch).toHaveBeenCalled()
    expect(c.getByText('₱1,250')).toBeInTheDocument()
  })
})
