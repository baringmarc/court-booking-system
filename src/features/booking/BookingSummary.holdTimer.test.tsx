// T46.4 (F22): reserved header "Your courts are held" and a separate "Pay within M:SS" pill with an urgent state under 3 minutes.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { BookingDetail } from './api'
import { BookingSummary } from './BookingSummary'

const booking: BookingDetail = {
  id: 'b1', reference_code: 'CB-7KQ2XD', court_id: 'c1', court_name: 'Badminton 1', sport: 'badminton',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T11:00:00.000Z', status: 'pending_payment',
  total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null,
  expires_at: '2030-01-07T03:00:00.000Z', rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com',
  created_at: '2030-01-07T02:00:00.000Z', payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false,
  user_id: null, parent_reference_code: null, continuations: [], changes: [], refund: null,
}
const EXPIRES = Date.parse(booking.expires_at as string)
const URGENT = 'Under 3 minutes left'

const show = (msLeft: number, overrides: Partial<BookingDetail> = {}) =>
  render(
    <BookingSummary booking={{ ...booking, ...overrides }} paymentInstructions="" timeZone="Asia/Manila" currency="PHP"
      now={new Date(EXPIRES - msLeft)} />,
  )
const renderExpired = (msLeft: number) =>
  render(
    <MemoryRouter>
      <BookingSummary booking={booking} paymentInstructions="" timeZone="Asia/Manila" currency="PHP"
        now={new Date(EXPIRES - msLeft)} />
    </MemoryRouter>,
  )
const pill = () => screen.getByRole('timer').closest('.hold-timer') as HTMLElement | null

describe('BookingSummary reserved header and timer (T46.4)', () => {
  it('headline is "Your courts are held": an h2 with id pay-heading and no countdown inside', () => {
    show(30 * 60_000)
    const heading = screen.getByRole('heading', { level: 2, name: 'Your courts are held' })
    expect(heading).toHaveAttribute('id', 'pay-heading')
    expect(heading).toHaveAttribute('tabindex', '-1')
    expect(heading).not.toHaveTextContent(/Pay within|\d:\d\d/)
    expect(screen.getByRole('region', { name: 'Your courts are held' })).toBeInTheDocument()
  })

  it('the timer shows the remaining time, sits in the "Pay within" pill and is outside the heading', () => {
    show(30 * 60_000)
    const timer = screen.getByRole('timer')
    expect(timer).toHaveTextContent('30:00')
    expect(timer.closest('h2')).toBeNull()
    expect(pill()).not.toBeNull()
    expect(pill()).toHaveTextContent(/^Pay within\s*30:00/)
    expect(screen.getByRole('region', { name: 'Your courts are held' })).toContainElement(timer)
  })

  it.each([[30 * 60_000, '30:00'], [3 * 60_000, '3:00']])('at %i ms left the pill is calm: no is-urgent class, no urgent text', (ms, text) => {
    show(ms)
    expect(screen.getByRole('timer')).toHaveTextContent(text)
    expect(pill()).not.toHaveClass('is-urgent')
    expect(screen.queryByText(URGENT)).not.toBeInTheDocument()
  })

  it('just under 3 minutes (2:59) the pill is urgent and says "Under 3 minutes left"', () => {
    show(179_000)
    expect(screen.getByRole('timer')).toHaveTextContent('2:59')
    expect(pill()).toHaveClass('is-urgent')
    expect(pill()).toHaveTextContent(URGENT)
  })

  it('at 1 second left the pill is urgent and says "Under 3 minutes left"', () => {
    show(1_000)
    expect(screen.getByRole('timer')).toHaveTextContent('0:01')
    expect(pill()).toHaveClass('is-urgent')
    expect(pill()).toHaveTextContent(URGENT)
  })

  it.each([[0], [-60_000]])('at %i ms left the hold has expired: no timer and no "Your courts are held" heading', (ms) => {
    renderExpired(ms)
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your courts are held' })).not.toBeInTheDocument()
  })

  it('no timer, pill or heading once a proof is submitted', () => {
    show(30 * 60_000, { status: 'payment_submitted' })
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your courts are held' })).not.toBeInTheDocument()
  })
})
