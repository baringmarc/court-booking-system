// T40.3: the live court cards and the summary line above them. Manila is UTC+8; now is 10:30 on 2030-01-07 (02:30Z).
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Slot } from '../booking/selection'
import type { AdminBooking } from './api'

type LiveBooking = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'expires_at'>
type Props = {
  courts: { id: string; name: string }[]; slots: Slot[]; bookings: LiveBooking[]; now: Date; timeZone: string
  sessionTitle?: (id: string) => string | undefined
}
// Loaded by a variable path so this file compiles before CourtCards exists (L1).
const loaders = import.meta.glob('./CourtCards.tsx')
async function renderCards(overrides: Partial<Props> = {}) {
  const { CourtCards } = (await loaders['./CourtCards.tsx']()) as { CourtCards: (p: Props) => React.JSX.Element }
  const props: Props = { courts, slots: [], bookings: [], now: NOW, timeZone: 'Asia/Manila', ...overrides }
  return render(<MemoryRouter><CourtCards {...props} /></MemoryRouter>)
}

const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h - 8)).toISOString()
const courts = [{ id: 'c1', name: 'Court A' }, { id: 'c2', name: 'Court B' }, { id: 'c3', name: 'Court C' }, { id: 'c4', name: 'Court D' }]
const booking = (id: string, from: number, to: number, court: string, guest: string, status: LiveBooking['status'] = 'confirmed'): LiveBooking =>
  ({ id, reference_code: `CB-${id}`, court_name: court, slot_start: at(from), slot_end: at(to), guest_name: guest, status, expires_at: null })
const slot = (court_id: string, h: number, status: Slot['status'], over: Partial<Slot> = {}): Slot =>
  ({ court_id, slot_start: at(h), slot_end: at(h + 1), price: 100, status, booker_first_name: null, open_play_session_id: null, block_key: null, ...over })
// The card is the heading's ancestor that is a direct child of the Court status region (markup-agnostic).
const cardOf = (name: string) => {
  let el: HTMLElement = screen.getByRole('heading', { level: 3, name })
  while (el.parentElement && el.parentElement !== screen.getByRole('region', { name: 'Court status' })) el = el.parentElement
  return within(el)
}
const region = () => screen.getByRole('region', { name: 'Court status' })

describe('CourtCards (T40.3)', () => {
  it('renders a region named Court status with one h3 per court that has something happening, and a chip for a court free all day (T42.2)', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos'), booking('3', 14, 15, 'Court B', 'Later Guest')], slots: [slot('c3', 10, 'blackout', { block_key: 'b' })] })
    const r = region()
    expect(within(r).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Court A', 'Court B', 'Court C'])
    expect(screen.getByRole('heading', { level: 2, name: 'Courts now' })).toBeInTheDocument()
    expect(screen.getByLabelText('Court D, free for the rest of the day')).toBeInTheDocument()
    expect(within(r).queryByText('Court D')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: 'Court D' })).not.toBeInTheDocument()
  })

  it('all courts free all day: no cards, one line', async () => {
    await renderCards()
    expect(screen.queryByRole('region', { name: 'Court status' })).not.toBeInTheDocument()
    expect(screen.getByText('All 4 courts free all day')).toBeInTheDocument()
  })

  it('In use: badge, booker, Paid badge, one line with hours, minutes left and free-at across back-to-back bookings, progress, then Next', async () => {
    await renderCards({
      bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos'), booking('2', 11, 12, 'Court A', 'Ben Cruz'), booking('3', 14, 15, 'Court B', 'Later Guest')],
    })
    const a = cardOf('Court A')
    expect(a.getByText('In use')).toBeInTheDocument()
    expect(a.getByText('Ana Santos')).toBeInTheDocument()
    expect(a.getByText('Paid')).toBeInTheDocument()
    expect(a.getByText('10–11 AM · 30 min left · free at 12 PM')).toBeInTheDocument()
    const bar = a.getByRole('progressbar')
    expect(Number(bar.getAttribute('aria-valuenow'))).toBe(50)
    expect(a.getByText('Next: Ben Cruz, 11 AM')).toBeInTheDocument()
  })

  it('In use: a booking waiting for payment shows Waiting for payment, never Unpaid; a submitted proof shows Proof to review', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos', 'pending_payment'), booking('2', 10, 11, 'Court B', 'Bea Lim', 'payment_submitted')] })
    const a = cardOf('Court A')
    expect(a.getByText('Waiting for payment')).toBeInTheDocument()
    expect(a.queryByText('Paid')).not.toBeInTheDocument()
    expect(a.queryByText('Unpaid')).not.toBeInTheDocument()
    const b = cardOf('Court B')
    expect(b.getByText('Proof to review')).toBeInTheDocument()
    expect(b.queryByText('Unpaid')).not.toBeInTheDocument()
  })

  it('Free now: a card with Free until and the Next line only when a booking is still to come; free all day is a chip, with no "Nothing else today"', async () => {
    await renderCards({ bookings: [booking('3', 14, 15, 'Court B', 'Later Guest')] })
    const b = cardOf('Court B')
    expect(b.getByText('Free now')).toBeInTheDocument()
    expect(b.getByText('Free until 2 PM')).toBeInTheDocument()
    expect(b.getByText('Next: Later Guest, 2 PM')).toBeInTheDocument()
    expect(screen.getByLabelText('Court C, free for the rest of the day')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: 'Court C' })).not.toBeInTheDocument()
    expect(screen.queryByText('Nothing else today')).not.toBeInTheDocument()
  })

  it('Open play: the session title and until when; falls back to "Open play" without a title', async () => {
    const slots = [
      slot('c1', 10, 'open_play', { open_play_session_id: 's1', block_key: 'k1' }), slot('c1', 11, 'open_play', { open_play_session_id: 's1', block_key: 'k1' }),
      slot('c2', 10, 'open_play', { open_play_session_id: 's9', block_key: 'k9' }),
    ]
    await renderCards({ slots, sessionTitle: (id) => (id === 's1' ? 'Friday Doubles' : undefined) })
    const a = cardOf('Court A')
    expect(a.getByText('Open play', { selector: '.badge, [class*="badge"], span' })).toBeInTheDocument()
    expect(a.getByText('Friday Doubles')).toBeInTheDocument()
    expect(a.getByText('Until 12 PM')).toBeInTheDocument()
    const b = cardOf('Court B')
    expect(b.getAllByText('Open play').length).toBeGreaterThanOrEqual(2) // badge and fallback title
    expect(b.getByText('Until 11 AM')).toBeInTheDocument()
  })

  it('Closed: the badge and until when', async () => {
    await renderCards({ slots: [slot('c4', 10, 'blackout', { block_key: 'b' }), slot('c4', 11, 'blackout', { block_key: 'b' })] })
    const d = cardOf('Court D')
    expect(d.getByText('Closed')).toBeInTheDocument()
    expect(d.getByText('Until 12 PM')).toBeInTheDocument()
  })

  it('summary line: "N in use · M free · next free: <court> at <time>"', async () => {
    await renderCards({ bookings: [booking('1', 10, 12, 'Court A', 'Ana Santos')], slots: [slot('c4', 10, 'blackout', { block_key: 'b' })] })
    const text = (el: Element | null) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === '1 in use · 2 free · next free: Court D at 11 AM'
    expect(screen.getByText((_, el) => text(el))).toBeInTheDocument()
  })

  it('summary line omits "next free" when no court is occupied', async () => {
    await renderCards()
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent?.replace(/\s+/g, ' ').trim() === '0 in use · 4 free')).toBeInTheDocument()
  })

  it('late night: a booking running past midnight shows free at 1 AM', async () => {
    await renderCards({ now: new Date('2030-01-07T15:30:00.000Z'), bookings: [booking('1', 23, 25, 'Court A', 'Night Owl')] })
    const a = cardOf('Court A')
    expect(a.getByText('In use')).toBeInTheDocument()
    expect(a.getByText('11 PM–1 AM · 90 min left · free at 1 AM')).toBeInTheDocument()
  })
})
