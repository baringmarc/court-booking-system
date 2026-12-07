// T42.3: the timeline opens on the hours around now (windowed by scroll), Jump to now, Show full day, the
// Earlier today line and the collapsed empty day. Manila is UTC+8; 2030-01-07, open 6 AM-10 PM (16 hours).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Slot } from '../booking/selection'
import type { AdminBooking } from './api'
import * as dashboard from './dashboard'
import { DayView } from './DayView'

type Row = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'source' | 'expires_at'
  | 'extras' | 'booking_group_id' | 'group_lead_id'>
type Props = {
  date: string; courts: { id: string; name: string }[]; slots: Slot[]; bookings: Row[]; timeZone: string
  sessionTitle?: (id: string) => string | undefined; now?: Date; hoursLabel?: string
}

const HOUR_PX = (dashboard as unknown as { TIMELINE_HOUR_PX: number }).TIMELINE_HOUR_PX ?? 56
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, 0, Math.round(h * 60) - 8 * 60)).toISOString()
const courts = [{ id: 'A', name: 'Badminton 1' }, { id: 'B', name: 'Badminton 2' }]
const slot = (court_id: string, h: number, status: Slot['status'] = 'free'): Slot =>
  ({ court_id, slot_start: at(h), slot_end: at(h + 1), price: 350, status, booker_first_name: null, open_play_session_id: null, block_key: null })
// 6 AM-10 PM on both courts: 16 hour rows.
const fullDay = (): Slot[] => courts.flatMap((c) => Array.from({ length: 16 }, (_, i) => slot(c.id, 6 + i)))
const booking = (overrides: Partial<Row> = {}): Row => ({
  id: 'b1', reference_code: 'CB-7KQ2XD', court_name: 'Badminton 1', slot_start: at(12), slot_end: at(13), guest_name: 'Ana Maria Santos',
  status: 'confirmed', source: 'online', expires_at: null, ...overrides,
})
const NOON_THIRTY = new Date(at(10.5)) // window 9 AM-2 PM: start index 3

function renderDay(overrides: Partial<Props> = {}) {
  const props: Props = { date: '2030-01-07', courts, slots: fullDay(), bookings: [booking()], timeZone: 'Asia/Manila', now: NOON_THIRTY, ...overrides }
  return render(<MemoryRouter><DayView {...props} /></MemoryRouter>)
}
const region = () => screen.getByRole('region', { name: 'Courts by hour' })
const paragraph = (text: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === text

describe('DayView window around now (T42.3)', () => {
  it('opens scrolled to the hour before now: 10:30 AM on a 6 AM day starts at row 3', () => {
    renderDay()
    expect(region().scrollTop).toBe(3 * HOUR_PX)
    expect(HOUR_PX).toBe(56)
  })

  it('is windowed while the day runs, and every hour label stays in the document', () => {
    renderDay()
    expect(region()).toHaveClass('timeline-windowed')
    // 16 hour labels plus the closing label (T40.8).
    expect(document.querySelectorAll('.tl-hour')).toHaveLength(17)
    expect(screen.getByText('6 AM')).toBeInTheDocument()
    expect(screen.getByText('10 PM')).toHaveClass('tl-hour-end')
  })

  it('shows Jump to now and a Show full day toggle that is collapsed', () => {
    renderDay()
    expect(screen.getByRole('button', { name: 'Jump to now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show full day' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('Show full day becomes Show around now (aria-expanded true), drops the window class, and back', async () => {
    renderDay()
    await userEvent.click(screen.getByRole('button', { name: 'Show full day' }))
    expect(screen.getByRole('button', { name: 'Show around now' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('button', { name: 'Show full day' })).not.toBeInTheDocument()
    expect(region()).not.toHaveClass('timeline-windowed')
    expect(document.querySelectorAll('.tl-hour')).toHaveLength(17)
    await userEvent.click(screen.getByRole('button', { name: 'Show around now' }))
    expect(screen.getByRole('button', { name: 'Show full day' })).toHaveAttribute('aria-expanded', 'false')
    expect(region()).toHaveClass('timeline-windowed')
  })

  it('Jump to now scrolls the region back to the window', async () => {
    renderDay()
    region().scrollTop = 0
    await userEvent.click(screen.getByRole('button', { name: 'Jump to now' }))
    expect(region().scrollTop).toBe(3 * HOUR_PX)
  })

  it('late evening (9:30 PM) clamps to the last 5 hours: row 11', () => {
    renderDay({ now: new Date(at(21.5)) })
    expect(region().scrollTop).toBe(11 * HOUR_PX)
  })

  it('early morning (6:10 AM, the first hour) starts at row 0', () => {
    renderDay({ now: new Date(at(6.17)) })
    expect(region().scrollTop).toBe(0)
  })

  it('before opening it starts at the first hours, with no Jump to now (no now line)', () => {
    renderDay({ now: new Date(at(4)) })
    expect(region().scrollTop).toBe(0)
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Jump to now' })).not.toBeInTheDocument()
  })

  it('after closing it ends at the last hours, with no Jump to now', () => {
    renderDay({ now: new Date(at(23)) })
    expect(region().scrollTop).toBe(11 * HOUR_PX)
    expect(screen.queryByRole('button', { name: 'Jump to now' })).not.toBeInTheDocument()
  })

  it('an overnight day (6 PM-2 AM) at 11:30 PM clamps to the last 5 hours: row 3', () => {
    const night = courts.flatMap((c) => Array.from({ length: 8 }, (_, i) => slot(c.id, 18 + i)))
    renderDay({ slots: night, bookings: [booking({ slot_start: at(19), slot_end: at(20) })], now: new Date(at(23.5)) })
    expect(region().scrollTop).toBe(3 * HOUR_PX)
    expect(screen.getByText('2 AM (next day)')).toHaveClass('tl-hour-end')
  })

  it('keeps the region named and focusable', () => {
    renderDay()
    expect(region()).toHaveAttribute('tabindex', '0')
  })
})

describe('DayView Earlier today line (T42.3)', () => {
  const earlier = () => document.querySelector('p.tl-earlier')

  it('names a booking that ended before the window, with its court and range, and (played) when paid', () => {
    // Window 9 AM-2 PM: the 7-9 AM booking ends at the window start; the 12-1 PM one is inside it.
    renderDay({ bookings: [booking({ id: 'e', slot_start: at(7), slot_end: at(9) }), booking({ id: 'in' })] })
    expect(earlier()).not.toBeNull()
    expect(earlier()!.textContent?.replace(/\s+/g, ' ').trim()).toBe('Earlier today: Badminton 1, 7–9 AM (played)')
  })

  it('joins several with "; " and labels unpaid ones by their state, in time order', () => {
    renderDay({
      now: new Date(at(18)), // window 5 PM-10 PM
      bookings: [
        booking({ id: 'w', court_name: 'Badminton 2', slot_start: at(11), slot_end: at(13), status: 'pending_payment' }),
        booking({ id: 'e', slot_start: at(7), slot_end: at(9) }),
        booking({ id: 'p', court_name: 'Badminton 2', slot_start: at(14), slot_end: at(15), status: 'payment_submitted' }),
        booking({ id: 'run', slot_start: at(17), slot_end: at(19) }),
      ],
    })
    expect(earlier()!.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Earlier today: Badminton 1, 7–9 AM (played); Badminton 2, 11 AM–1 PM (waiting for payment); Badminton 2, 2–3 PM (proof to review)',
    )
  })

  it('leaves out open play and closures', () => {
    const op = { ...slot('B', 7, 'open_play'), open_play_session_id: 'S1', block_key: 'S1' }
    const bo = { ...slot('A', 8, 'blackout'), block_key: 'blackout:X' }
    renderDay({ slots: [...fullDay().filter((s) => !(s.court_id === 'B' && s.slot_start === op.slot_start) && !(s.court_id === 'A' && s.slot_start === bo.slot_start)), op, bo] })
    expect(earlier()).toBeNull()
  })

  it('is absent when nothing is earlier than the window, and when a booking ends after its start', () => {
    renderDay({ bookings: [booking({ id: 'x', slot_start: at(8), slot_end: at(10) })] }) // ends 10 AM, after the 9 AM window start
    expect(earlier()).toBeNull()
  })

  it('is absent in full-day mode', async () => {
    renderDay({ bookings: [booking({ id: 'e', slot_start: at(7), slot_end: at(9) })] })
    expect(earlier()).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show full day' }))
    expect(earlier()).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show around now' }))
    expect(earlier()).not.toBeNull()
  })
})

describe('DayView empty day (T42.3)', () => {
  const HOURS = 'Open 6 AM – 10 PM'

  it('says "No bookings today yet." with the hours, and collapses the grid', () => {
    renderDay({ bookings: [], hoursLabel: HOURS })
    expect(screen.getByText(paragraph(`No bookings today yet. ${HOURS}`))).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Courts by hour' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Jump to now' })).not.toBeInTheDocument()
  })

  it('the message comes first, before the Show full day button', () => {
    renderDay({ bookings: [], hoursLabel: HOURS })
    const message = screen.getByText(paragraph(`No bookings today yet. ${HOURS}`))
    const button = screen.getByRole('button', { name: 'Show full day' })
    expect(message.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('without an hours label the message is just "No bookings today yet."', () => {
    renderDay({ bookings: [] })
    expect(screen.getByText(paragraph('No bookings today yet.'))).toBeInTheDocument()
  })

  it('Show full day reveals the grid, Show around now collapses it again', async () => {
    renderDay({ bookings: [], hoursLabel: HOURS })
    await userEvent.click(screen.getByRole('button', { name: 'Show full day' }))
    expect(screen.getByRole('region', { name: 'Courts by hour' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show around now' })).toHaveAttribute('aria-expanded', 'true')
    expect(document.querySelectorAll('.tl-hour')).toHaveLength(17)
    await userEvent.click(screen.getByRole('button', { name: 'Show around now' }))
    expect(screen.queryByRole('region', { name: 'Courts by hour' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show full day' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('still shows the Court switcher when there is more than one court', () => {
    renderDay({ bookings: [], hoursLabel: HOURS })
    const switcher = screen.getByRole('group', { name: 'Court' })
    expect(within(switcher).getAllByRole('button')).toHaveLength(2)
  })

  it('a day with bookings does not show the empty message', () => {
    renderDay({ hoursLabel: HOURS })
    expect(screen.queryByText(/No bookings today yet/)).not.toBeInTheDocument()
  })

  it('a closed venue still says it is closed', () => {
    renderDay({ slots: [], bookings: [], hoursLabel: 'Closed today' })
    expect(screen.getByText('The venue is closed on this day.')).toBeInTheDocument()
  })
})
