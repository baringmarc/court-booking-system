// T40.2: the dashboard's courts-by-hour timeline: one column per court, one positioned block per booking, open play
// session or blackout, and a now line. Manila is UTC+8; 2030-01-07.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Slot } from '../booking/selection'
import type { AdminBooking } from './api'
import { DayView } from './DayView'

type Row = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'source' | 'expires_at'
  | 'extras' | 'booking_group_id' | 'group_lead_id'>
// Typed here, not from DayView, and spread into it, so this file compiles before DayView gains `now`, `status`, etc.
type Props = {
  date: string; courts: { id: string; name: string }[]; slots: Slot[]; bookings: Row[]; timeZone: string
  sessionTitle?: (id: string) => string | undefined; now?: Date
}

const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h - 8)).toISOString()
const courts = [{ id: 'A', name: 'Badminton 1' }, { id: 'B', name: 'Badminton 2' }]
const slot = (court_id: string, h: number, status: Slot['status'], booker_first_name: string | null = null): Slot =>
  ({ court_id, slot_start: at(h), slot_end: at(h + 1), price: 350, status, booker_first_name, open_play_session_id: null, block_key: null })
// 5 PM-8 PM: Badminton 1 is past, then booked 6-8 PM; Badminton 2 is free.
const slots = [
  slot('A', 17, 'past'), slot('A', 18, 'booked', 'Ana'), slot('A', 19, 'booked', 'Ana'),
  slot('B', 17, 'free'), slot('B', 18, 'free'), slot('B', 19, 'free'),
]
const booking = (overrides: Partial<Row> = {}): Row => ({
  id: 'b1', reference_code: 'CB-7KQ2XD', court_name: 'Badminton 1', slot_start: at(18), slot_end: at(20), guest_name: 'Ana Maria Santos',
  status: 'confirmed', source: 'online', expires_at: null, ...overrides,
})
const BEFORE_OPEN = new Date(at(15))
const PADDLE = { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 } as const
const BALLS = { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 } as const

function renderDay(overrides: Partial<Props> = {}) {
  const props: Props = { date: '2030-01-07', courts, slots, bookings: [booking()], timeZone: 'Asia/Manila', now: BEFORE_OPEN, ...overrides }
  return render(
    <MemoryRouter>
      <DayView {...props} />
    </MemoryRouter>,
  )
}
const column = (name: string) => screen.getByRole('group', { name })
const blockOf = (el: HTMLElement) => el.closest('.tl-block') as HTMLElement

describe('DayView timeline', () => {
  it('labels every hour of the day and gives each court a column', () => {
    renderDay()
    // Slots start 5-7 PM, so the day closes at 8 PM: that closing label shows too.
    for (const label of ['5 PM', '6 PM', '7 PM', '8 PM']) expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText('8 PM')).toHaveClass('tl-hour', 'tl-hour-end')
    expect(column('Badminton 1')).toBeInTheDocument()
    expect(column('Badminton 2')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('marks hours after midnight as the next day on an overnight day (6 PM-2 AM)', () => {
    const night = [18, 19, 20, 21, 22, 23, 24, 25].map((h) => slot('A', h, 'free'))
    // T42.3: an empty day collapses the grid behind Show full day, so pass a booking (the window then covers the day).
    renderDay({ slots: night, bookings: [booking({ slot_start: at(18), slot_end: at(26) })] })
    for (const label of ['6 PM', '11 PM', '12 AM (next day)', '1 AM (next day)']) expect(screen.getByText(label)).toBeInTheDocument()
    // The closing hour (2 AM, the end of the last row) is labelled too, as the next day.
    expect(screen.getByText('2 AM (next day)')).toHaveClass('tl-hour-end')
    expect(screen.getAllByText('12 AM (next day)')).toHaveLength(1)
    expect(screen.getAllByText('1 AM (next day)')).toHaveLength(1)
    // T40.8 follow-up: "(next day)" sits on its own line, so the label fits the hours column (it was clipped to
    // "M (next day)"); the text a screen reader reads is unchanged.
    for (const label of ['12 AM (next day)', '2 AM (next day)']) {
      const el = screen.getByText(label)
      expect(el.querySelector('br')).not.toBeNull()
      expect(el.lastChild?.textContent).toBe('(next day)')
    }
    expect(screen.getByText('11 PM').querySelector('br')).toBeNull()
  })

  it('shows a booking as one block that is itself the link, with the full name, state label and hour range', () => {
    renderDay()
    const link = within(column('Badminton 1')).getByRole('link', { name: /Booking CB-7KQ2XD/ })
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=b1')
    expect(link).toHaveAttribute('title', 'CB-7KQ2XD')
    expect(link).toHaveAttribute('data-state', 'paid')
    expect(link).toHaveClass('tl-block')
    expect(link.tagName).toBe('A')
    expect(link).toHaveAccessibleName(/Ana Maria Santos/)
    expect(link.querySelector('.sr-only')).toHaveTextContent('Booking CB-7KQ2XD')
    expect(link.querySelector('a')).toBeNull() // no nested link
    expect(within(column('Badminton 1')).getAllByRole('link')).toHaveLength(1)
    const block = blockOf(link)
    expect(block).toHaveAttribute('data-state', 'paid')
    expect(block).toHaveTextContent('Ana Maria Santos')
    expect(block).toHaveTextContent('Paid')
    expect(block).toHaveTextContent('6 PM – 8 PM')
    expect(screen.getAllByText('Ana Maria Santos')).toHaveLength(1)
    expect(document.querySelectorAll('.tl-block')).toHaveLength(1)
  })

  it('positions the block by its share of the day (6-8 PM of 5-8 PM)', () => {
    renderDay()
    const block = blockOf(screen.getByRole('link', { name: /Booking CB-7KQ2XD/ }))
    expect(parseFloat(block.style.top)).toBeCloseTo(33.333, 1)
    expect(parseFloat(block.style.height)).toBeCloseTo(66.667, 1)
  })

  it('names the state in words for each status: waiting, proof and completed-as-paid', () => {
    const future = new Date(Date.parse(at(15)) + 3_600_000).toISOString()
    renderDay({
      bookings: [
        booking({ id: 'w', reference_code: 'CB-WAIT01', status: 'pending_payment', expires_at: future }),
        booking({ id: 'p', reference_code: 'CB-PROOF1', court_name: 'Badminton 2', status: 'payment_submitted' }),
        booking({ id: 'c', reference_code: 'CB-DONE01', court_name: 'Badminton 2', slot_start: at(17), slot_end: at(18) }),
      ],
      now: new Date(at(19)),
    })
    const waiting = blockOf(screen.getByRole('link', { name: /Booking CB-WAIT01/ }))
    expect(waiting).toHaveAttribute('data-state', 'waiting')
    expect(waiting).toHaveTextContent('Waiting for payment')
    const proof = blockOf(screen.getByRole('link', { name: /Booking CB-PROOF1/ }))
    expect(proof).toHaveAttribute('data-state', 'proof')
    expect(proof).toHaveTextContent('Proof to review')
    const done = blockOf(screen.getByRole('link', { name: /Booking CB-DONE01/ }))
    expect(done).toHaveAttribute('data-state', 'paid')
    expect(done).toHaveTextContent('Paid')
  })

  it('marks a walk-in', () => {
    renderDay({ bookings: [booking({ source: 'walk_in' })] })
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-7KQ2XD/ }))).toHaveTextContent('Walk-in')
  })

  it('does not say walk-in for an online booking', () => {
    renderDay()
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-7KQ2XD/ }))).not.toHaveTextContent('Walk-in')
  })

  it('shows "Extras: Paddle × 2, Balls × 1" on a booking with extras and no line without', () => {
    renderDay({
      bookings: [
        booking({ extras: [PADDLE, BALLS] }),
        booking({ id: 'b2', reference_code: 'CB-PLAIN1', court_name: 'Badminton 2', extras: [] }),
        booking({ id: 'b3', reference_code: 'CB-OLD002', court_name: 'Badminton 2', slot_start: at(17), slot_end: at(18) }),
      ],
    })
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-7KQ2XD/ }))).toHaveTextContent('Extras: Paddle × 2, Balls × 1')
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-PLAIN1/ }))).not.toHaveTextContent(/Extras|checkout/)
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-OLD002/ }))).not.toHaveTextContent(/Extras|checkout/)
  })

  it('reads "For the checkout: Paddle × 2" on a group lead and nothing on the group\'s other court', () => {
    renderDay({
      bookings: [
        booking({ id: 'lead', reference_code: 'CB-LEAD01', booking_group_id: 'g1', group_lead_id: 'lead', extras: [PADDLE] }),
        booking({ id: 'part', reference_code: 'CB-PART02', court_name: 'Badminton 2', booking_group_id: 'g1', group_lead_id: 'lead', extras: [] }),
      ],
    })
    const lead = blockOf(screen.getByRole('link', { name: /Booking CB-LEAD01/ }))
    expect(lead).toHaveTextContent('For the checkout: Paddle × 2')
    expect(lead).not.toHaveTextContent('Extras:')
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-PART02/ }))).not.toHaveTextContent(/Extras|checkout/)
  })

  it('links an after-midnight booking to its own calendar date', () => {
    const night = [slot('A', 23, 'free'), slot('A', 25, 'booked', 'Ben')]
    renderDay({ slots: night, bookings: [booking({ id: 'b2', reference_code: 'CB-NIGHTA', slot_start: at(25), slot_end: at(26), guest_name: 'Ben Cruz' })] })
    expect(screen.getByRole('link', { name: /Booking CB-NIGHTA/ })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-08&booking=b2')
  })

  it('merges an open play session into one block with its title, and still says Open play without one', () => {
    const op = (h: number): Slot => ({ ...slot('B', h, 'open_play'), open_play_session_id: 'S1', block_key: 'S1' })
    renderDay({ slots: [...slots.slice(0, 3), slot('B', 17, 'free'), op(18), op(19)], bookings: [], sessionTitle: () => 'Drills' })
    const blocks = within(column('Badminton 2')).getAllByText(/Open play/).map((el) => blockOf(el))
    expect(new Set(blocks).size).toBe(1)
    expect(blocks[0]).toHaveAttribute('data-state', 'open_play')
    expect(blocks[0]).toHaveTextContent('Drills')
    expect(blocks[0]).toHaveTextContent('6 PM – 8 PM')
  })

  it('open play and closed blocks are plain blocks with no link', () => {
    const op: Slot = { ...slot('B', 18, 'open_play'), open_play_session_id: 'S1', block_key: 'S1' }
    const bo: Slot = { ...slot('A', 17, 'blackout'), block_key: 'blackout:X' }
    renderDay({ slots: [bo, op], bookings: [], sessionTitle: () => 'Drills' })
    expect(document.querySelectorAll('.tl-block')).toHaveLength(2)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(document.querySelectorAll('a.tl-block')).toHaveLength(0)
  })

  it('says Open play when the session has no title', () => {
    const op = (h: number): Slot => ({ ...slot('B', h, 'open_play'), open_play_session_id: 'S1', block_key: 'S1' })
    renderDay({ slots: [slot('A', 18, 'free'), op(18), op(19)], bookings: [], sessionTitle: () => undefined })
    expect(blockOf(screen.getByText('Open play'))).toHaveTextContent(/^Open play/)
  })

  it('shows a blackout as a Closed block per court, merged over its run of the same block key', () => {
    const bo = (c: string, h: number): Slot => ({ ...slot(c, h, 'blackout'), block_key: 'blackout:X' })
    renderDay({ slots: [bo('A', 17), bo('B', 17), bo('B', 18), slot('A', 18, 'free')], bookings: [] })
    const closedA = within(column('Badminton 1')).getAllByText('Closed').map((el) => blockOf(el))
    const closedB = within(column('Badminton 2')).getAllByText('Closed').map((el) => blockOf(el))
    expect(new Set(closedA).size).toBe(1)
    expect(new Set(closedB).size).toBe(1)
    expect(closedA[0]).toHaveClass('tl-closed')
    expect(closedA[0]).toHaveAttribute('data-state', 'closed')
    expect(parseFloat(closedB[0].style.height)).toBeCloseTo(100, 1)
    expect(parseFloat(closedA[0].style.height)).toBeCloseTo(50, 1)
    expect(document.querySelectorAll('.tl-block.tl-closed')).toHaveLength(2)
  })

  it('marks a block that has ended (end at or before now) and not one still running', () => {
    const { unmount } = renderDay({ now: new Date(at(20)) })
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-7KQ2XD/ }))).toHaveClass('tl-ended')
    unmount()
    renderDay({ now: new Date(at(19)) })
    expect(blockOf(screen.getByRole('link', { name: /Booking CB-7KQ2XD/ }))).not.toHaveClass('tl-ended')
  })

  it('draws the now line inside the region, named by the venue-zone time', () => {
    renderDay({ now: new Date(Date.parse(at(18)) + 20 * 60_000) })
    const region = screen.getByRole('region', { name: 'Courts by hour' })
    expect(within(region).getByRole('separator', { name: 'Now, 6:20 PM' })).toBeInTheDocument()
  })

  it('hides the now line before opening (an early morning) and at closing', () => {
    const { unmount } = renderDay({ now: new Date(at(6)) })
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    unmount()
    renderDay({ now: new Date(at(20)) })
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })

  it('starts with the first court selected and switches the shown court with the switcher', async () => {
    renderDay()
    const switcher = screen.getByRole('group', { name: 'Court' })
    const first = within(switcher).getByRole('button', { name: 'Badminton 1' })
    const second = within(switcher).getByRole('button', { name: 'Badminton 2' })
    expect(first).toHaveAttribute('aria-pressed', 'true')
    expect(second).toHaveAttribute('aria-pressed', 'false')
    expect(column('Badminton 1')).toHaveAttribute('data-selected', 'true')
    expect(column('Badminton 2')).toHaveAttribute('data-selected', 'false')
    await userEvent.click(second)
    expect(second).toHaveAttribute('aria-pressed', 'true')
    expect(first).toHaveAttribute('aria-pressed', 'false')
    expect(column('Badminton 2')).toHaveAttribute('data-selected', 'true')
    expect(column('Badminton 1')).toHaveAttribute('data-selected', 'false')
  })

  it('lets keyboard users scroll the timeline on a small screen', () => {
    renderDay()
    expect(screen.getByRole('region', { name: 'Courts by hour' })).toHaveAttribute('tabindex', '0')
  })

  it('says when the venue is closed', () => {
    renderDay({ slots: [], bookings: [] })
    expect(screen.getByText('The venue is closed on this day.')).toBeInTheDocument()
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })
})
