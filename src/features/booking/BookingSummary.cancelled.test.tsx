// T46.3: a booking the player cancelled reads calm (info style); a venue cancellation keeps the error style;
// the alert takes focus and scrolls into view only when the status turns to cancelled while the page is open.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookingDetail, PaymentAttempt } from './api'
import { BookingSummary } from './BookingSummary'

const approved: PaymentAttempt = {
  id: 'p1', method: 'gcash', amount: 900, reference_number: null, submitted_at: '2030-01-07T02:05:00.000Z',
  review_status: 'approved', reviewed_at: '2030-01-07T02:10:00.000Z', review_note: null,
}
const base: BookingDetail = {
  id: 'b1', reference_code: 'CB-7KQ2XD', court_id: 'c1', court_name: 'Badminton 1', sport: 'badminton',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T11:00:00.000Z', status: 'cancelled',
  total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null, expires_at: null,
  rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com', created_at: '2030-01-07T02:00:00.000Z',
  payments: [], cancelled_at: '2030-01-07T02:20:00.000Z', cancel_reason: 'Plans changed', cancelled_by_venue: false,
  user_id: null, parent_reference_code: null, continuations: [], changes: [], refund: null,
}
const active: BookingDetail = { ...base, status: 'pending_payment', expires_at: '2030-01-07T02:45:00.000Z', cancelled_at: null, cancel_reason: null }
const NOW = new Date('2030-01-07T02:30:00.000Z')

const ui = (b: BookingDetail) => (
  <MemoryRouter>
    <BookingSummary booking={b} paymentInstructions="" timeZone="Asia/Manila" currency="PHP" now={NOW} />
  </MemoryRouter>
)
const alertEl = () => screen.getAllByRole('status').find((el) => /cancelled/i.test(el.textContent ?? ''))!

const scroll = vi.fn()
beforeEach(() => {
  scroll.mockReset()
  Element.prototype.scrollIntoView = scroll
})

describe('T46.3 cancelled alert style', () => {
  it('a player cancel is an info alert, not an error alert', () => {
    render(ui(base))
    expect(alertEl()).toHaveTextContent('This booking was cancelled (Plans changed).')
    expect(alertEl()).toHaveClass('alert', 'alert-info')
    expect(alertEl()).not.toHaveClass('alert-error')
    expect(alertEl()).toHaveTextContent('The times were released.')
  })

  it('a player cancel with an approved payment keeps the refund line in the info alert', () => {
    render(ui({ ...base, payments: [approved] }))
    expect(alertEl()).toHaveClass('alert-info')
    expect(alertEl()).toHaveTextContent('Contact the venue about any refund.')
  })

  it('a venue cancel keeps the error alert', () => {
    render(ui({ ...base, cancelled_by_venue: true, cancel_reason: 'Court maintenance' }))
    expect(alertEl()).toHaveTextContent('The venue cancelled this booking: Court maintenance')
    expect(alertEl()).toHaveClass('alert-error')
    expect(alertEl()).not.toHaveClass('alert-info')
  })

  it('a group whose whole checkout the player cancelled is an info alert', () => {
    const c = (ref: string, court: string) => ({
      reference_code: ref, court_id: ref, court_name: court, sport: 'badminton' as const, slot_start: base.slot_start,
      slot_end: base.slot_end, status: 'cancelled' as const, total_amount: 450, refund: null,
    })
    const group = {
      lead_reference_code: 'CB-7KQ2XD', total_amount: 900, booking_fee: 0, amount_due: 900, extras_amount: 0, extras: [],
      bookings: [c('CB-7KQ2XD', 'Badminton 1'), c('CB-7KQ2XE', 'Badminton 2')],
    } as unknown as BookingDetail['group']
    render(ui({ ...base, group }))
    expect(alertEl()).toHaveClass('alert-info')
    expect(alertEl()).not.toHaveClass('alert-error')
  })
})

describe('T46.3 cancelled alert focus', () => {
  it('is focusable with tabindex -1', () => {
    render(ui(base))
    expect(alertEl()).toHaveAttribute('tabindex', '-1')
  })

  it.each([
    ['player', {}],
    ['venue', { cancelled_by_venue: true, cancel_reason: 'Court maintenance' }],
  ])('takes focus and scrolls into view when a %s cancel arrives while the page is open', (_who, extra) => {
    const { rerender } = render(ui(active))
    expect(scroll).not.toHaveBeenCalled()
    rerender(ui({ ...base, ...extra }))
    expect(document.activeElement).toBe(alertEl())
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('leaves focus alone when the page first loads already cancelled', () => {
    render(ui(base))
    expect(document.activeElement).not.toBe(alertEl())
    expect(scroll).not.toHaveBeenCalled()
  })
})
