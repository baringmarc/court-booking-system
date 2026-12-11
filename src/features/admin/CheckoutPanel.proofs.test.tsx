// T50.1: CheckoutPanel lists the checkout's reviewed proofs once (one upload stores one payment row per court).
// Fixture: two courts, each with its approved payment row of the same upload (450 + 450, same time, method and reference),
// the file on the lead's row. No QueryClientProvider: the signing hook only runs inside the tapped viewer.
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AdminBooking, AdminGroup, AdminPayment } from './api'
import { CheckoutPanel } from './CheckoutPanel'

const payment = (id: string, overrides: Partial<AdminPayment> = {}): AdminPayment => ({
  id, method: 'gcash', amount: 450, reference_number: '1234', storage_path: null, submitted_at: '2030-01-06T19:10:00.000Z',
  review_status: 'approved', review_note: null, reviewed_at: '2030-01-06T20:00:00.000Z', reviewed_by: 'admin-1', provider_payment_id: null,
  provider_source: null, ...overrides,
})

const lead: AdminBooking = {
  id: 'a', reference_code: 'CB-LEAD01', court_id: 'c1', court_name: 'Badminton 1', sport: 'badminton',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'confirmed', source: 'online',
  total_amount: 450, booking_fee: 0, amount_due: 450, expires_at: null, rejection_count: 0, guest_name: 'Gina Guest',
  guest_email: 'gina@example.com', guest_phone: null, created_at: '2030-01-06T15:00:00.000Z',
  payments: [payment('pa', { storage_path: 'a/proof.png' })], refunds: [],
  cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, parent_booking_id: null, booking_group_id: 'g1', group_lead_id: 'a',
}
const part: AdminBooking = {
  ...lead, id: 'b', reference_code: 'CB-PART02', court_id: 'c2', court_name: 'Badminton 2', payments: [payment('pb')],
}
const group = (bookings: AdminBooking[]): AdminGroup => ({ id: 'g1', lead_reference_code: 'CB-LEAD01', bookings })

function renderPanel(bookings: AdminBooking[]) {
  render(
    <CheckoutPanel group={group(bookings)} openId={null} onOpen={vi.fn()} timeZone="Asia/Manila" currency="PHP"
      proof={{ state: 'none' }} pending={false} error={null} onApprove={vi.fn()} onReject={vi.fn()}
      now={new Date('2030-01-06T20:00:00.000Z')} renderCourt={() => null} />,
  )
}
// The h3 is followed by its ul.list (SPEC brief): the list of proofs.
const history = () => screen.getByRole('heading', { name: 'Payment proofs' }).nextElementSibling as HTMLElement

describe('CheckoutPanel reviewed proofs', () => {
  it('lists an approved two-court proof once, with the summed amount and one View proof button', () => {
    renderPanel([lead, part])
    const rows = within(history()).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Approved')
    expect(rows[0]).toHaveTextContent('₱900')
    expect(rows[0]).toHaveTextContent('Ref 1234')
    expect(within(history()).getAllByRole('button', { name: 'View proof' })).toHaveLength(1)
  })

  it('has no pending block, no "No proof is waiting…" text and no preview before the tap', () => {
    renderPanel([lead, part])
    expect(screen.queryByRole('heading', { name: 'Proof waiting for review' })).not.toBeInTheDocument()
    expect(screen.queryByText('No proof is waiting for review.')).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Proof of payment' })).not.toBeInTheDocument()
  })

  it('shows "No proof is waiting for review." and no list when no manual payment exists', () => {
    renderPanel([{ ...lead, payments: [] }, { ...part, payments: [] }])
    expect(screen.getByText('No proof is waiting for review.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Payment proofs' })).not.toBeInTheDocument()
  })

  it('keeps the pending block and lists only the earlier rejected proof', () => {
    const rejectedRow = (id: string, amount: number, storage_path: string | null) =>
      payment(id, { amount, review_status: 'rejected', review_note: 'Wrong amount', submitted_at: '2030-01-05T10:00:00.000Z', reference_number: '1111', storage_path })
    const pending = (id: string, amount: number, storage_path: string | null) =>
      payment(id, { amount, review_status: 'pending', reviewed_at: null, reviewed_by: null, reference_number: '2222', storage_path })
    renderPanel([
      { ...lead, status: 'payment_submitted', payments: [rejectedRow('r1', 450, 'a/old.png'), pending('n1', 450, 'a/new.png')] },
      { ...part, status: 'payment_submitted', payments: [rejectedRow('r2', 450, null), pending('n2', 450, null)] },
    ])
    expect(screen.getByRole('heading', { name: 'Proof waiting for review' })).toBeInTheDocument()
    const rows = within(history()).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Rejected')
    expect(rows[0]).toHaveTextContent('Wrong amount')
    expect(rows[0]).toHaveTextContent('₱900')
    expect(history()).not.toHaveTextContent('Ref 2222')
  })
})
