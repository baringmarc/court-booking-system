// T37.5: the booking page shows the extras the player chose (SPEC §5 rule 11, §7 `/booking/:ref`): an Extras fact between
// "Court price" and "Booking fee" (only when extras_amount > 0), and under the card's facts a list "Extras" with one item
// per extra, "Paddle × 2 · ₱100" (name × quantity · formatMoney(amount)). A group lists them once, for the checkout, from
// group.extras / group.extras_amount. The Total is still amount_due from the data. No extras: no row and no list.
// Fixture: Paddle 2 × ₱50 per hour for one hour = ₱100, Balls ₱80 per booking: extras ₱180.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { BookingDetail, BookingExtra, BookingGroup, BookingGroupCourt } from './api'
import { BookingSummary } from './BookingSummary'

const PADDLE: BookingExtra = { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 }
const BALLS: BookingExtra = { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 }
const CHEAP: BookingExtra = { name: 'Grip', quantity: 3, price: 20.5, price_unit: 'per_booking', amount: 61.5 }

const base: BookingDetail = {
  id: 'b1', reference_code: 'CB-ONE001', court_id: 'c1', court_name: 'Pickleball 1', sport: 'pickleball',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'pending_payment',
  total_amount: 350, booking_fee: 10, amount_due: 540, waiver_text: null, waiver_accepted_at: null,
  expires_at: '2030-01-06T20:30:00.000Z', rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com',
  created_at: '2030-01-06T15:00:00.000Z', payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false,
  user_id: null, parent_reference_code: null, continuations: [], changes: [], refund: null,
}
const NOW = '2030-01-06T20:00:00.000Z'

const renderBooking = (overrides: Partial<BookingDetail> = {}) =>
  render(
    <MemoryRouter>
      <BookingSummary booking={{ ...base, ...overrides }} paymentInstructions="**GCash**: 0917 000 0000" timeZone="Asia/Manila"
        currency="PHP" now={new Date(NOW)} />
    </MemoryRouter>,
  )

const labels = () => Array.from(document.querySelectorAll('dl.facts dt')).map((dt) => dt.textContent)
const fact = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null
const extrasList = () => screen.getByRole('list', { name: 'Extras' })
const items = () => within(extrasList()).getAllByRole('listitem').map((li) => li.textContent?.replace(/\s+/g, ' ').trim())

describe('BookingSummary: extras on a single booking', () => {
  it('shows the Extras fact between Court price and Booking fee, with the extras amount', () => {
    renderBooking({ extras_amount: 180, extras: [PADDLE, BALLS], amount_due: 540 })
    expect(fact('Extras')).toBe('₱180')
    const order = labels()
    expect(order.indexOf('Court price')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('Extras')).toBe(order.indexOf('Court price') + 1)
    expect(order.indexOf('Booking fee')).toBe(order.indexOf('Extras') + 1)
  })

  it('lists each extra as "name × quantity · amount", in the given order, under the facts', () => {
    renderBooking({ extras_amount: 180, extras: [PADDLE, BALLS] })
    expect(items()).toEqual(['Paddle × 2 · ₱100', 'Balls × 1 · ₱80'])
    const facts = document.querySelector('dl.facts')!
    expect(!!(facts.compareDocumentPosition(extrasList()) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })

  it('formats an amount with centavos the way the page’s other prices are', () => {
    renderBooking({ extras_amount: 61.5, extras: [CHEAP] })
    expect(items()).toEqual(['Grip × 3 · ₱61.50'])
    expect(fact('Extras')).toBe('₱61.50')
  })

  it('keeps the Total as amount_due from the data (not recomputed)', () => {
    renderBooking({ extras_amount: 180, extras: [PADDLE, BALLS], amount_due: 777 })
    expect(fact('Total')).toBe('₱777')
  })

  it('shows no Extras row and no list without extras', () => {
    renderBooking({ extras_amount: 0, extras: [] })
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })

  it('shows no Extras row and no list when the booking has no extras fields at all (older data)', () => {
    renderBooking()
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })

  it('keeps the other facts as they were', () => {
    renderBooking({ extras_amount: 180, extras: [PADDLE, BALLS] })
    expect(labels()).toEqual(['Reference', 'Sport', 'Date', 'Time', 'Court price', 'Extras', 'Booking fee', 'Total', 'Name'])
  })
})

describe('BookingSummary: extras on a group', () => {
  const lead: BookingGroupCourt = {
    reference_code: 'CB-LEAD01', court_id: 'c1', court_name: 'Pickleball 1', sport: 'pickleball',
    slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'pending_payment',
    total_amount: 350, booking_fee: 10, amount_due: 360, refund: null,
  }
  const part: BookingGroupCourt = {
    reference_code: 'CB-PART02', court_id: 'c2', court_name: 'Pickleball 2', sport: 'pickleball',
    slot_start: '2030-01-07T15:00:00.000Z', slot_end: '2030-01-07T17:00:00.000Z', status: 'pending_payment',
    total_amount: 700, booking_fee: 0, amount_due: 700, refund: null,
  }
  const group = (overrides: Partial<BookingGroup> = {}): BookingGroup => ({
    id: 'g1', lead_reference_code: 'CB-LEAD01', total_amount: 1050, booking_fee: 10, amount_due: 1240, bookings: [lead, part], ...overrides,
  })

  it('shows the checkout’s Extras fact from group.extras_amount, between Court price and Booking fee', () => {
    // The opened court is the one without extras (0): the fact still reads the group's.
    renderBooking({ id: 'b2', reference_code: 'CB-PART02', extras_amount: 0, extras: [], group: group({ extras_amount: 180, extras: [PADDLE, BALLS] }) })
    expect(fact('Extras')).toBe('₱180')
    const order = labels()
    expect(order.indexOf('Extras')).toBe(order.indexOf('Court price') + 1)
    expect(order.indexOf('Booking fee')).toBe(order.indexOf('Extras') + 1)
  })

  it('lists the checkout’s extras once, whichever court is opened', () => {
    renderBooking({ extras_amount: 180, extras: [PADDLE, BALLS], group: group({ extras_amount: 180, extras: [PADDLE, BALLS] }) })
    expect(screen.getAllByRole('list', { name: 'Extras' })).toHaveLength(1)
    expect(items()).toEqual(['Paddle × 2 · ₱100', 'Balls × 1 · ₱80'])
    expect(screen.getAllByText('Extras', { selector: 'dt' })).toHaveLength(1)
  })

  it('keeps the Total as the group’s amount_due', () => {
    renderBooking({ group: group({ extras_amount: 180, extras: [PADDLE, BALLS], amount_due: 1240 }) })
    expect(fact('Total')).toBe('₱1,240')
  })

  it('shows no Extras row and no list when the group has none', () => {
    renderBooking({ group: group({ extras_amount: 0, extras: [] }) })
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })

  it('shows none when the group carries no extras fields at all (older data)', () => {
    renderBooking({ group: group() })
    expect(labels()).not.toContain('Extras')
    expect(screen.queryByRole('list', { name: 'Extras' })).not.toBeInTheDocument()
  })
})
