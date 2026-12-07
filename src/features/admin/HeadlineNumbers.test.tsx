// T40.4 rules that still hold under T42.4's Today at a glance (the four cards, trends and month figure are gone; the
// new card is covered in HeadlineNumbers.t42.test.tsx): the "by 4 PM" cut and zero is compared. Asia/Manila, Monday
// 2030-01-07, 4 PM (08:00 UTC).
import { render, screen, within } from '@testing-library/react'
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
const booking = (status: HeadlineBooking['status'], slot_end: string, amount_due = 0, reference_code = 'REF0000'): HeadlineBooking => ({ status, slot_end, amount_due, reference_code })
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
const glance = () => within(screen.getByRole('heading', { level: 2, name: 'Today at a glance' }).closest('section')!)

describe('HeadlineNumbers (T40.4 rules kept in T42.4)', () => {
  beforeEach(() => { setup() })

  it('the payments read runs from the start of yesterday to now, in the venue day', () => {
    view()
    expect(h.paymentsCalls[0].slice(0, 2)).toEqual(['2030-01-05T16:00:00.000Z', '2030-01-07T08:00:00.000Z'])
  })

  it('payments are compared with yesterday by the same time: yesterday after 4 PM and rejected payments are left out', () => {
    view()
    const line = glance().getByText('108% vs yesterday').closest('.change-line') // 650 on 600
    expect(line).toHaveAttribute('title', 'Compared with yesterday by 4 PM')
    expect(glance().getByText('₱1,250')).toBeInTheDocument()
  })

  it('a payments figure with no payments yesterday still compares (zero is not "nothing")', () => {
    h.payments = [{ amount: 250, received_at: '2030-01-07T05:00:00.000Z', review_status: 'approved' }]
    view()
    expect(glance().getByText('₱250 vs yesterday')).toBeInTheDocument() // no percentage from zero
  })
})
