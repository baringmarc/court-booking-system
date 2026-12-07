// T42.5: Now & next, the phone's Today list. Now is 10:30 in Manila on Monday 2030-01-07 (02:30Z); Asia/Manila is UTC+8.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Slot } from '../booking/selection'
import { bookingHref } from './dashboard'
import { NowAndNext } from './NowAndNext'

const TZ = 'Asia/Manila'
const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (hour: number, minute = 0) => new Date(Date.UTC(2030, 0, 7, hour - 8, minute)).toISOString()
const courts = [{ id: 'c1', name: 'Court A' }, { id: 'c2', name: 'Court B' }]

type B = Parameters<typeof NowAndNext>[0]['bookings'][number]
const booking = (id: string, from: number, to: number, court: string, guest: string, extra: Partial<B> = {}): B => ({
  id, slot_start: at(from), slot_end: at(to), court_name: court, guest_name: guest, reference_code: `CB-${id}`,
  status: 'confirmed', source: 'online', extras: null, booking_group_id: null, group_lead_id: null, ...extra,
} as B)
const slot = (court: string, from: number, status: Slot['status'], extra: Partial<Slot> = {}): Slot => ({
  court_id: court, slot_start: at(from), slot_end: at(from + 1), price: 350, status,
  booker_first_name: null, open_play_session_id: null, block_key: null, ...extra,
})

function renderIt(bookings: B[], slots: Slot[] = [], sessionTitle?: (id: string) => string | undefined) {
  return render(<MemoryRouter><NowAndNext courts={courts} slots={slots} bookings={bookings} now={NOW} timeZone={TZ} sessionTitle={sessionTitle} /></MemoryRouter>)
}
const listAfter = (name: string) => {
  const heading = screen.getByRole('heading', { name, level: 3 })
  return within(heading.nextElementSibling as HTMLElement)
}

describe('NowAndNext (T42.5)', () => {
  it('Playing now lists the booking covering now with court, guest, hours, state and minutes left', () => {
    renderIt([booking('1', 10, 11, 'Court A', 'Current Guest')])
    const rows = listAfter('Playing now').getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    const text = rows[0].textContent ?? ''
    expect(text).toContain('Court A')
    expect(text).toContain('Current Guest')
    expect(text).toContain('10 AM – 11 AM')
    expect(text).toContain('Paid')
    expect(text).toContain('30 min left')
    expect(screen.queryByRole('heading', { name: 'Later today' })).not.toBeInTheDocument()
  })

  it('rounds the minutes left up', () => {
    // 10:30:30 -> 29.5 minutes to 11:00 -> 30
    render(<MemoryRouter><NowAndNext courts={courts} slots={[]} bookings={[booking('1', 10, 11, 'Court A', 'Guest')]}
      now={new Date('2030-01-07T02:30:30.000Z')} timeZone={TZ} /></MemoryRouter>)
    expect(screen.getByText(/30 min left/)).toBeInTheDocument()
  })

  it('a booking starting exactly now is playing now; one ending exactly now is earlier', () => {
    render(<MemoryRouter><NowAndNext courts={courts} slots={[]}
      bookings={[booking('1', 10, 11, 'Court A', 'Starts Now'), booking('2', 9, 10, 'Court B', 'Ended Now')]}
      now={new Date(at(10))} timeZone={TZ} /></MemoryRouter>)
    expect(listAfter('Playing now').getByText(/Starts Now/)).toBeInTheDocument()
    expect(listAfter('Playing now').getByText(/60 min left/)).toBeInTheDocument()
    expect(screen.queryByText(/Ended Now/)).not.toBeInTheDocument()
    expect(screen.getByText('Earlier today: 1 booking')).toBeInTheDocument()
  })

  it('Playing now is ordered by end time across courts', () => {
    renderIt([booking('1', 10, 12, 'Court A', 'Ends Late'), booking('2', 10, 11, 'Court B', 'Ends Soon')])
    const rows = listAfter('Playing now').getAllByRole('listitem')
    expect(rows[0].textContent).toContain('Ends Soon')
    expect(rows[1].textContent).toContain('Ends Late')
  })

  it('Later today is ordered by start, has no minutes left, and shows state words and Walk-in', () => {
    renderIt([
      booking('3', 15, 16, 'Court B', 'Third', { status: 'pending_payment' }),
      booking('2', 12, 13, 'Court A', 'First', { status: 'payment_submitted', source: 'walk_in' }),
      booking('4', 13, 14, 'Court A', 'Second', { status: 'pending_payment' }),
    ])
    const rows = listAfter('Later today').getAllByRole('listitem')
    expect(rows.map((r) => r.textContent?.match(/First|Second|Third/)?.[0])).toEqual(['First', 'Second', 'Third'])
    expect(rows[0].textContent).toContain('Proof to review · Walk-in')
    expect(rows[0].textContent).toContain('12 PM – 1 PM')
    expect(rows[1].textContent).toContain('Waiting for payment')
    expect(listAfter('Later today').queryByText(/min left/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Playing now' })).not.toBeInTheDocument()
  })

  it('every booking row is a link to the booking, with a screen-reader reference', () => {
    renderIt([booking('1', 10, 11, 'Court A', 'Current Guest'), booking('2', 14, 15, 'Court B', 'Later Guest')])
    const now = within(screen.getByRole('heading', { name: 'Playing now' }).nextElementSibling as HTMLElement).getByRole('link')
    expect(now).toHaveAttribute('href', bookingHref('1', at(10), TZ))
    expect(now).toHaveTextContent('Booking CB-1')
    expect(listAfter('Later today').getByRole('link')).toHaveAttribute('href', bookingHref('2', at(14), TZ))
  })

  it('open play shows the session title (else Open play) and is not a link; consecutive slots merge into one row', () => {
    renderIt([], [
      slot('c1', 10, 'open_play', { open_play_session_id: 's1', block_key: 's1' }),
      slot('c1', 11, 'open_play', { open_play_session_id: 's1', block_key: 's1' }),
      slot('c2', 13, 'open_play', { open_play_session_id: 's2', block_key: 's2' }),
    ], (id) => (id === 's1' ? 'Friday Smash' : undefined))
    const now = listAfter('Playing now').getAllByRole('listitem')
    expect(now).toHaveLength(1)
    expect(now[0].textContent).toContain('Court A')
    expect(now[0].textContent).toContain('Friday Smash')
    expect(now[0].textContent).toContain('Open play')
    expect(now[0].textContent).toContain('10 AM – 12 PM')
    expect(within(now[0]).queryByRole('link')).not.toBeInTheDocument()
    const later = listAfter('Later today').getAllByRole('listitem')
    expect(later).toHaveLength(1)
    expect(later[0].textContent).toContain('Court B')
    expect(later[0].textContent).toContain('Open play')
    expect(later[0].textContent).toContain('1 PM – 2 PM')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('a closure shows Closed, merges back-to-back hours and is not a link', () => {
    renderIt([], [slot('c1', 14, 'blackout', { block_key: 'x' }), slot('c1', 15, 'blackout', { block_key: 'x' })])
    const rows = listAfter('Later today').getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('Closed')
    expect(rows[0].textContent).toContain('Court A')
    expect(rows[0].textContent).toContain('2 PM – 4 PM')
    expect(within(rows[0]).queryByRole('link')).not.toBeInTheDocument()
  })

  it('bookings already over fold into one Earlier today line, singular for one', () => {
    renderIt([booking('1', 8, 9, 'Court A', 'Gone One'), booking('2', 9, 10, 'Court B', 'Gone Two'), booking('3', 12, 13, 'Court A', 'Later')])
    expect(screen.getByText('Earlier today: 2 bookings')).toBeInTheDocument()
    expect(screen.queryByText(/Gone One|Gone Two/)).not.toBeInTheDocument()
  })

  it('says "Earlier today: 1 booking" for one and has no such line when none', () => {
    const { unmount } = renderIt([booking('1', 8, 9, 'Court A', 'Gone One')])
    expect(screen.getByText('Earlier today: 1 booking')).toBeInTheDocument()
    unmount()
    renderIt([booking('3', 12, 13, 'Court A', 'Later')])
    expect(screen.queryByText(/Earlier today/)).not.toBeInTheDocument()
  })

  it('shows Nothing playing now or later today. and no headings when both lists are empty', () => {
    renderIt([])
    expect(screen.getByText('Nothing playing now or later today.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('only earlier bookings: the empty message and the Earlier today line', () => {
    renderIt([booking('1', 8, 9, 'Court A', 'Gone One')])
    expect(screen.getByText('Nothing playing now or later today.')).toBeInTheDocument()
    expect(screen.getByText('Earlier today: 1 booking')).toBeInTheDocument()
  })
})
