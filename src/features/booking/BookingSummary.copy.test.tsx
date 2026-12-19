// T46.5 (F19) and T54.1: the pay card offers "Copy amount" (an icon button) while a booking awaits payment;
// the payment note and its "Copy reference" button are gone.
// No vitest axe helper exists in the repo (only @axe-core/playwright), so accessibility is checked by role and name.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookingDetail, BookingGroup, BookingGroupCourt } from './api'
import { BookingSummary } from './BookingSummary'

const NOW = new Date('2030-01-07T02:30:00.000Z')
const base: BookingDetail = {
  id: 'b1', reference_code: 'CB-7KQ2XD', court_id: 'c1', court_name: 'Badminton 1', sport: 'badminton',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T11:00:00.000Z', status: 'pending_payment',
  total_amount: 1234.5, booking_fee: 0, amount_due: 1234.5, waiver_text: null, waiver_accepted_at: null,
  expires_at: '2030-01-07T03:00:00.000Z', rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com',
  created_at: '2030-01-07T02:00:00.000Z', payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false,
  user_id: null, parent_reference_code: null, continuations: [], changes: [], refund: null,
}
const court = (ref: string, id: string, amount: number): BookingGroupCourt => ({
  reference_code: ref, court_id: id, court_name: `Court ${ref}`, sport: 'badminton',
  slot_start: base.slot_start, slot_end: base.slot_end, status: 'pending_payment',
  total_amount: amount, booking_fee: 0, amount_due: amount, refund: null,
})
const group: BookingGroup = {
  id: 'g1', lead_reference_code: 'CB-LEAD01', total_amount: 1060, booking_fee: 0, amount_due: 1060,
  bookings: [court('CB-LEAD01', 'c1', 660), court('CB-PART02', 'c2', 400)],
}

const writeText = vi.fn()
const setClipboard = (value: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true })
const show = (overrides: Partial<BookingDetail> = {}) =>
  render(
    <MemoryRouter>
      <BookingSummary booking={{ ...base, ...overrides }} paymentInstructions="x" timeZone="Asia/Manila" currency="PHP" now={NOW} />
    </MemoryRouter>,
  )
const payCard = () => screen.getByRole('region', { name: 'Your courts are held' })

beforeEach(() => {
  writeText.mockReset()
  setClipboard({ writeText })
})
afterEach(() => {
  setClipboard(undefined)
})

describe('BookingSummary copy buttons (T46.5)', () => {
  it('a single booking copies the amount as a plain two-place decimal (1234.5 -> "1234.50")', () => {
    writeText.mockResolvedValue(undefined)
    show()
    fireEvent.click(within(payCard()).getByRole('button', { name: 'Copy amount' }))
    expect(writeText).toHaveBeenCalledWith('1234.50')
  })

  it('a whole-peso amount copies with two places (900 -> "900.00")', () => {
    writeText.mockResolvedValue(undefined)
    show({ amount_due: 900, total_amount: 900 })
    fireEvent.click(within(payCard()).getByRole('button', { name: 'Copy amount' }))
    expect(writeText).toHaveBeenCalledWith('900.00')
  })

  it('a group copies the group total as a two-place decimal', () => {
    writeText.mockResolvedValue(undefined)
    show({ reference_code: 'CB-LEAD01', amount_due: 660, group })
    fireEvent.click(within(payCard()).getByRole('button', { name: 'Copy amount' }))
    expect(writeText).toHaveBeenLastCalledWith('1060.00')
  })

  it('shows the check, a Copied tag and a polite Copied status after a click, with no visible Copy text on the button', async () => {
    writeText.mockResolvedValue(undefined)
    show()
    const button = within(payCard()).getByRole('button', { name: 'Copy amount' })
    expect(button.textContent).toBe('')
    fireEvent.click(button)
    await vi.waitFor(() => expect(within(payCard()).getAllByRole('status').some((s) => s.textContent === 'Copied')).toBe(true))
    expect(button.querySelector('.copy-icon-done')).not.toBeNull()
    expect(within(payCard()).getAllByText('Copied').some((el) => el.getAttribute('aria-hidden') === 'true')).toBe(true)
  })

  it('a rejected clipboard shows no Copied and no alert', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    show()
    await act(async () => {
      fireEvent.click(within(payCard()).getByRole('button', { name: 'Copy amount' }))
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(within(payCard()).getByRole('button', { name: 'Copy amount' })).toBeInTheDocument()
  })

  it('the amount is an "Amount due" row, with no "Send exactly" or "Payment note" term and no Copy reference button', () => {
    show()
    const pay = payCard()
    const terms = within(pay).getAllByRole('term').map((t) => t.textContent)
    expect(terms).toEqual(['Amount due'])
    expect(pay.querySelector('dl.pay-amount')).not.toBeNull()
    const dd = within(pay).getByRole('definition')
    expect(within(dd).getByText('₱1,234.50')).toBeInTheDocument()
    expect(within(dd).getByRole('button', { name: 'Copy amount' })).toBeInTheDocument()
    expect(within(pay).queryByText('Send exactly')).not.toBeInTheDocument()
    expect(within(pay).queryByText('Payment note')).not.toBeInTheDocument()
    expect(within(pay).queryByRole('button', { name: 'Copy reference' })).not.toBeInTheDocument()
    expect(pay).not.toHaveTextContent('as the payment note')
    expect(pay).not.toHaveTextContent('CB-7KQ2XD')
  })

  it('the explanatory line ends "Pay <amount> using one of the options below."', () => {
    show()
    expect(payCard()).toHaveTextContent('We hold these times until the timer runs out. Pay ₱1,234.50 using one of the options below.')
  })

  it('has no copy buttons when the booking is not awaiting payment', () => {
    show({ status: 'confirmed', expires_at: null })
    expect(screen.queryByRole('button', { name: 'Copy amount' })).not.toBeInTheDocument()
  })

  it('has no copy buttons once the hold has run out', () => {
    render(
      <MemoryRouter>
        <BookingSummary booking={base} paymentInstructions="x" timeZone="Asia/Manila" currency="PHP"
          now={new Date('2030-01-07T03:30:00.000Z')} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: 'Copy amount' })).not.toBeInTheDocument()
  })
})
