// T44.4 (F8): the glance's payments figure says which bookings the money is for. Mocked reads; Asia/Manila,
// Monday 2030-01-07, 4 PM (08:00 UTC).
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseEarnings } from './earnings'

const h = vi.hoisted(() => ({ payments: [] as unknown[] }))

vi.mock('./hooks', () => ({
  useEarnings: () => ({ data: parseEarnings({}), isPending: false, isError: false, error: null, refetch: vi.fn() }),
  usePaymentsInRange: () => ({ data: h.payments, isPending: false, isError: false, error: null, refetch: vi.fn() }),
  useBookingsInRange: () => ({ data: [], isPending: false, isError: false, error: null, refetch: vi.fn() }),
}))

import { HeadlineNumbers, type HeadlineBooking } from './HeadlineNumbers'

const NOW = new Date('2030-01-07T08:00:00.000Z')
const todays: HeadlineBooking[] = [
  { status: 'confirmed', slot_end: '2030-01-07T02:00:00.000Z', amount_due: 0, reference_code: 'CB-AAA111' },
  { status: 'pending_payment', slot_end: '2030-01-07T10:00:00.000Z', amount_due: 200, reference_code: 'CB-BBB222' },
]
const pay = (booking_reference: string, received_at = '2030-01-07T02:00:00.000Z', review_status = 'approved') =>
  ({ booking_reference, amount: 100, received_at, review_status, method: 'cash', reference_number: null, refund: null })

function view(t: HeadlineBooking[] | null = todays) {
  render(
    <MemoryRouter>
      <HeadlineNumbers today="2030-01-07" now={NOW} timeZone="Asia/Manila" currency="PHP" todays={t} todaysError={null} onRetry={vi.fn()} />
    </MemoryRouter>,
  )
  return within(screen.getByRole('heading', { level: 3, name: 'Payments received today' }).parentElement!)
}

describe('HeadlineNumbers payments detail (T44.4 F8)', () => {
  beforeEach(() => { h.payments = [] })

  it('shows "For 2 bookings today" when every payment is for a booking played today', () => {
    h.payments = [pay('CB-AAA111'), pay('CB-BBB222')]
    const fig = view()
    const line = fig.getByText('For 2 bookings today')
    expect(line.tagName).toBe('P')
    expect(line).toHaveClass('small', 'muted')
  })

  it('counts a booking once and names the ones on other days', () => {
    h.payments = [pay('CB-AAA111'), pay('CB-AAA111'), pay('CB-OLD999')]
    expect(view().getByText('For 2 bookings, 1 on other days')).toBeInTheDocument()
  })

  it('sits above the still-to-collect line', () => {
    h.payments = [pay('CB-OLD999')]
    const fig = view()
    const line = fig.getByText('For 1 booking on other days')
    const still = fig.getByText(/still to collect/)
    expect(line.compareDocumentPosition(still) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is hidden with no payments received today (rejected ones do not count)', () => {
    h.payments = [pay('CB-AAA111', '2030-01-07T03:00:00.000Z', 'rejected')]
    expect(view().queryByText(/^For \d+ booking/)).not.toBeInTheDocument()
  })

  it('is hidden while today\'s bookings load', () => {
    h.payments = [pay('CB-AAA111')]
    expect(view(null).queryByText(/^For \d+ booking/)).not.toBeInTheDocument()
  })
})
