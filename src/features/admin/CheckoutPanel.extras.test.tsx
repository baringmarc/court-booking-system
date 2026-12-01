// T37.5: the checkout panel for a booking group shows the checkout's extras once (SPEC §5 rule 11, §7): the Extras fact is
// the sum of the courts' extras_amount (only when > 0) and the list "Extras" is the lead court's extras ("Paddle × 2 ·
// ₱100"). A group's extras sit on its lead booking only. Fixture: lead CB-LEAD01 (₱350 + ₱10 fee) and CB-PART02 (₱700).
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AdminBooking, AdminGroup } from './api'
import { CheckoutPanel } from './CheckoutPanel'

const PADDLE = { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour' as const, amount: 100 }
const BALLS = { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking' as const, amount: 80 }

const lead: AdminBooking = {
  id: 'a', reference_code: 'CB-LEAD01', court_id: 'c1', court_name: 'Pickleball 1', sport: 'pickleball',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'confirmed', source: 'online',
  total_amount: 350, booking_fee: 10, amount_due: 540, expires_at: null, rejection_count: 0, guest_name: 'Gina Guest',
  guest_email: 'gina@example.com', guest_phone: null, created_at: '2030-01-06T15:00:00.000Z', payments: [], refunds: [],
  cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, parent_booking_id: null, booking_group_id: 'g1', group_lead_id: 'a',
}
const part: AdminBooking = {
  ...lead, id: 'b', reference_code: 'CB-PART02', court_id: 'c2', court_name: 'Pickleball 2',
  slot_start: '2030-01-07T15:00:00.000Z', slot_end: '2030-01-07T17:00:00.000Z', total_amount: 700, booking_fee: 0, amount_due: 700,
}
const group = (bookings: AdminBooking[], leadRef = 'CB-LEAD01'): AdminGroup => ({ id: 'g1', lead_reference_code: leadRef, bookings })

function renderPanel(g: AdminGroup) {
  render(
    <CheckoutPanel group={g} openId={null} onOpen={vi.fn()} timeZone="Asia/Manila" currency="PHP" proof={{ state: 'ready', url: 'https://signed/proof' }}
      pending={false} error={null} onApprove={vi.fn()} onReject={vi.fn()} now={new Date('2030-01-06T20:00:00.000Z')}
      renderCourt={(b) => <div>Actions of {b.reference_code}</div>} />,
  )
  return within(screen.getByRole('region', { name: `Checkout ${g.lead_reference_code}` }))
}
const labels = () => Array.from(document.querySelectorAll('dl.facts dt')).map((dt) => dt.textContent)
const items = (panel: ReturnType<typeof renderPanel>) =>
  panel.getAllByRole('listitem')
    .filter((li) => li.closest('ul')?.getAttribute('aria-label') === 'Extras')
    .map((li) => li.textContent?.replace(/\s+/g, ' ').trim())

describe('CheckoutPanel: extras', () => {
  it('shows the Extras fact (the courts’ extras_amount summed) and the lead’s extras as a list', () => {
    const panel = renderPanel(group([
      { ...lead, extras_amount: 180, extras: [PADDLE, BALLS] },
      { ...part, extras_amount: 0, extras: [] },
    ]))
    expect(panel.getByText('Extras', { selector: 'dt' }).nextElementSibling).toHaveTextContent('₱180')
    expect(panel.getByRole('list', { name: 'Extras' })).toBeInTheDocument()
    expect(items(panel)).toEqual(['Paddle × 2 · ₱100', 'Balls × 1 · ₱80'])
    expect(labels().filter((l) => l === 'Extras')).toHaveLength(1)
  })

  it('reads the extras off the lead even when the lead is not the first court', () => {
    const panel = renderPanel(group([
      { ...lead, extras_amount: 0, extras: [] },
      { ...part, extras_amount: 100, extras: [PADDLE] },
    ], 'CB-PART02'))
    expect(panel.getByText('Extras', { selector: 'dt' }).nextElementSibling).toHaveTextContent('₱100')
    expect(items(panel)).toEqual(['Paddle × 2 · ₱100'])
  })

  it('shows no Extras row and no list when no court has extras', () => {
    renderPanel(group([{ ...lead, extras_amount: 0, extras: [] }, { ...part, extras_amount: 0, extras: [] }]))
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })

  it('shows none when the bookings carry no extras fields at all', () => {
    renderPanel(group([lead, part]))
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })

  it('keeps the checkout total as the sum of amount_due', () => {
    const panel = renderPanel(group([{ ...lead, extras_amount: 180, extras: [PADDLE, BALLS] }, part]))
    expect(panel.getByText('Checkout total', { selector: 'dt' }).nextElementSibling).toHaveTextContent('₱1,240')
  })
})
