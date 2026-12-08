// T46.1: the Payments card of a booking in a two-court group shows the checkout total (₱1,060), not the lead's share (₱660).
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { BookingDetail, BookingGroup, BookingGroupCourt, PaymentAttempt } from './api'
import { BookingSummary } from './BookingSummary'

const C1 = '0b8e7c1a-3d2f-4a5b-9c6d-7e8f90a1b2c3'
const C2 = '1c9f8d2b-4e3a-4b6c-8d7e-8f9a01b2c3d4'
const lead: BookingGroupCourt = {
  reference_code: 'CB-LEAD01', court_id: C1, court_name: 'Badminton 1', sport: 'badminton',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'payment_submitted',
  total_amount: 650, booking_fee: 10, amount_due: 660, refund: null,
}
const part: BookingGroupCourt = {
  reference_code: 'CB-PART02', court_id: C2, court_name: 'Tennis Court', sport: 'tennis',
  slot_start: '2030-01-07T15:00:00.000Z', slot_end: '2030-01-07T17:00:00.000Z', status: 'payment_submitted',
  total_amount: 400, booking_fee: 0, amount_due: 400, refund: null,
}
const group: BookingGroup = {
  id: 'g1', lead_reference_code: 'CB-LEAD01', total_amount: 1050, booking_fee: 10, amount_due: 1060, bookings: [lead, part],
}
const paid: PaymentAttempt = {
  id: 'p1', method: 'gcash', amount: 660, reference_number: null, submitted_at: '2030-01-06T19:30:00.000Z',
  review_status: 'pending', reviewed_at: null, review_note: null,
}
const base: BookingDetail = {
  id: 'b1', reference_code: 'CB-LEAD01', court_id: C1, court_name: 'Badminton 1', sport: 'badminton',
  slot_start: lead.slot_start, slot_end: lead.slot_end, status: 'payment_submitted',
  total_amount: 650, booking_fee: 10, amount_due: 660, waiver_text: null, waiver_accepted_at: null,
  expires_at: null, rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com',
  created_at: '2030-01-06T15:00:00.000Z', payments: [paid], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false,
  user_id: null, parent_reference_code: null, continuations: [], changes: [], refund: null, group,
}
const renderBooking = (overrides: Partial<BookingDetail> = {}) =>
  render(
    <MemoryRouter>
      <BookingSummary booking={{ ...base, ...overrides }} paymentInstructions="x" timeZone="Asia/Manila" currency="PHP"
        now={new Date('2030-01-06T20:00:00.000Z')} />
    </MemoryRouter>,
  )
const paymentsCard = () => screen.getByRole('region', { name: 'Payments' })

describe('BookingSummary: Payments card of a group', () => {
  it('shows the checkout total and "covers 2 courts", not the lead’s share', () => {
    renderBooking()
    const [row] = within(paymentsCard()).getAllByRole('listitem')
    expect(row).toHaveTextContent('₱1,060 · covers 2 courts')
    expect(row).not.toHaveTextContent('₱660')
  })

  it('leaves a single booking’s Payments card unchanged', () => {
    renderBooking({ group: null })
    const [row] = within(paymentsCard()).getAllByRole('listitem')
    expect(row).toHaveTextContent('₱660')
    expect(row).not.toHaveTextContent('covers')
  })
})
