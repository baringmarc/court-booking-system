// T37.5: the single-booking staff panel shows the booking's extras like the player's page (SPEC §5 rule 11, §7): an
// Extras fact (only when extras_amount > 0) and a list "Extras" with "Paddle × 2 · ₱100" items. Fixture: Paddle 2 × ₱50
// per hour for one hour = ₱100 and Balls ₱80 per booking: ₱180.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { AdminBooking } from './api'
import { ReviewPanel } from './ReviewPanel'

const booking: AdminBooking = {
  id: 'a', reference_code: 'CB-ONE001', court_id: 'c1', court_name: 'Pickleball 1', sport: 'pickleball',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'confirmed', source: 'online',
  total_amount: 350, booking_fee: 10, amount_due: 540, expires_at: null, rejection_count: 0, guest_name: 'Gina Guest',
  guest_email: 'gina@example.com', guest_phone: null, created_at: '2030-01-06T15:00:00.000Z', payments: [], refunds: [],
  cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, parent_booking_id: null,
}
const withExtras: AdminBooking = {
  ...booking, extras_amount: 180,
  extras: [
    { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 },
    { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 },
  ],
}

function renderPanel(b: AdminBooking) {
  render(
    <MemoryRouter>
      <ReviewPanel booking={b} timeZone="Asia/Manila" currency="PHP" proof={{ state: 'ready', url: 'https://signed/proof' }} pending={false}
        error={null} onApprove={vi.fn()} onReject={vi.fn()} now={new Date('2030-01-06T20:00:00.000Z')} />
    </MemoryRouter>,
  )
  return within(screen.getByRole('region', { name: 'Booking CB-ONE001' }))
}
const labels = () => Array.from(document.querySelectorAll('dl.facts dt')).map((dt) => dt.textContent)

describe('ReviewPanel: extras', () => {
  it('shows the Extras fact with the extras amount', () => {
    const panel = renderPanel(withExtras)
    expect(panel.getByText('Extras', { selector: 'dt' }).nextElementSibling).toHaveTextContent('₱180')
    expect(labels().filter((l) => l === 'Extras')).toHaveLength(1)
  })

  it('lists each extra as "name × quantity · amount"', () => {
    const panel = renderPanel(withExtras)
    const items = panel.getAllByRole('listitem').filter((li) => li.closest('ul')?.getAttribute('aria-label') === 'Extras')
    expect(items.map((li) => li.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Paddle × 2 · ₱100', 'Balls × 1 · ₱80'])
    expect(panel.getByRole('list', { name: 'Extras' })).toBeInTheDocument()
  })

  it('keeps the Total as amount_due', () => {
    const panel = renderPanel(withExtras)
    expect(panel.getByText('Total', { selector: 'dt' }).nextElementSibling).toHaveTextContent('₱540')
  })

  it('shows no Extras row and no list for extras_amount 0', () => {
    renderPanel({ ...booking, extras_amount: 0, extras: [] })
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })

  it('shows no Extras row and no list when the booking has no extras fields', () => {
    renderPanel(booking)
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })
})
