// T42.2: Courts now. Full cards only where something is happening; courts free all day collapse into one line of chips.
// Manila is UTC+8; now is 10:30 on 2030-01-07 (02:30Z) unless a test sets it.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { Slot } from '../booking/selection'
import type { LiveBooking } from './dashboard'

type Props = {
  courts: { id: string; name: string }[]; slots: Slot[]; bookings: LiveBooking[]; now: Date; timeZone: string
  sessionTitle?: (id: string) => string | undefined
  onPostOpenSlots?: () => void
}
// Loaded by a variable path so this file compiles before the change exists (L1).
const loaders = import.meta.glob('./CourtCards.tsx')
async function renderCards(overrides: Partial<Props> = {}) {
  const { CourtCards } = (await loaders['./CourtCards.tsx']()) as { CourtCards: (p: Props) => React.JSX.Element }
  const props: Props = { courts, slots: [], bookings: [], now: NOW, timeZone: 'Asia/Manila', ...overrides }
  return render(<MemoryRouter><CourtCards {...props} /></MemoryRouter>)
}

const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h - 8)).toISOString()
const courts = [
  { id: 'c1', name: 'Court A' }, { id: 'c2', name: 'Court B' }, { id: 'c3', name: 'Court C' },
  { id: 'c4', name: 'Court D' }, { id: 'c5', name: 'Court E' },
]
const booking = (id: string, from: number, to: number, court: string, guest: string, status: LiveBooking['status'] = 'confirmed'): LiveBooking =>
  ({ id, reference_code: `CB-${id}`, court_name: court, slot_start: at(from), slot_end: at(to), guest_name: guest, status, expires_at: null })
const slot = (court_id: string, h: number, status: Slot['status'], over: Partial<Slot> = {}): Slot =>
  ({ court_id, slot_start: at(h), slot_end: at(h + 1), price: 100, status, booker_first_name: null, open_play_session_id: null, block_key: null, ...over })

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const region = () => screen.getByRole('region', { name: 'Court status' })
const cardOf = (name: string) => {
  const heading = within(region()).getByRole('heading', { level: 3, name })
  return within(heading.closest('article') as HTMLElement)
}
/** A chip is an element named by aria-label or by its text (either satisfies "accessible name"). */
const chips = (name: string) => Array.from(document.querySelectorAll('*')).filter(
  (el) => el.getAttribute('aria-label') === name || (el.children.length === 0 && norm(el.textContent) === name),
)
/** The deepest elements whose text holds every part. */
const lineWith = (card: { getAllByText: (m: (content: string, el: Element | null) => boolean) => HTMLElement[] }, ...parts: string[]) => card.getAllByText((_content, el) => {
  const has = (e: Element) => parts.every((p) => norm(e.textContent).includes(p))
  return !!el && has(el) && ![...el.children].some(has)
})

// 5 courts: A in use (10-11), B free with a booking at 2 PM, C free all day, D closed 10-12, E open play 10-11.
const mixed = () => ({
  bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos'), booking('2', 14, 15, 'Court B', 'Later Guest')],
  slots: [
    slot('c4', 10, 'blackout', { block_key: 'b' }), slot('c4', 11, 'blackout', { block_key: 'b' }),
    slot('c5', 10, 'open_play', { open_play_session_id: 's1', block_key: 'k1' }),
  ],
})

describe('CourtCards Courts now (T42.2)', () => {
  it('renders a section named Courts now with an h2 and the summary line beside it', async () => {
    await renderCards(mixed())
    const section = screen.getByRole('region', { name: 'Courts now' })
    expect(within(section).getByRole('heading', { level: 2, name: 'Courts now' })).toBeInTheDocument()
    const hits = within(section).getAllByText((_, el) => norm(el?.textContent) === '1 in use · 2 free · next free: Court A at 11 AM')
    expect(hits.length).toBeGreaterThanOrEqual(1)
  })

  it('full cards only for in use, open play, closed and free with a booking to come; free all day is a chip', async () => {
    await renderCards(mixed())
    const headings = within(region()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(headings).toEqual(['Court A', 'Court B', 'Court D', 'Court E'])
    expect(within(region()).getAllByRole('article')).toHaveLength(4)
    expect(cardOf('Court A').getByText('In use')).toBeInTheDocument()
    expect(cardOf('Court B').getByText('Free now')).toBeInTheDocument()
    expect(cardOf('Court B').getByText('Free until 2 PM')).toBeInTheDocument()
    expect(cardOf('Court D').getByText('Closed', { selector: '.badge' })).toBeInTheDocument()
    expect(cardOf('Court E').getByText('Open play', { selector: '.badge' })).toBeInTheDocument()
    // Court C: no article, no h3, one chip, and the shared label once.
    expect(screen.queryByRole('heading', { level: 3, name: 'Court C' })).not.toBeInTheDocument()
    expect(screen.getByText('Free for the rest of the day')).toBeInTheDocument()
    const chip = chips('Court C, free for the rest of the day')
    expect(chip.length).toBeGreaterThanOrEqual(1)
    expect(chip.every((el) => el.closest('article') === null)).toBe(true)
    expect(chips('Court A, free for the rest of the day')).toHaveLength(0)
    expect(chips('Court B, free for the rest of the day')).toHaveLength(0)
  })

  it('every court free all day: one "All N courts free all day" line, no cards', async () => {
    await renderCards()
    expect(screen.getByText('All 5 courts free all day')).toBeInTheDocument()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument()
  })

  it('two courts free all day get one chip each beside the label', async () => {
    await renderCards({ courts: courts.slice(0, 3), bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos')] })
    expect(chips('Court B, free for the rest of the day').length).toBeGreaterThanOrEqual(1)
    expect(chips('Court C, free for the rest of the day').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/^All \d+ courts free all day$/)).not.toBeInTheDocument()
    expect(within(region()).getAllByRole('article')).toHaveLength(1)
  })

  it('Post open slots: a button in the heading row only when onPostOpenSlots is given, and it calls it', async () => {
    const onPost = vi.fn()
    await renderCards({ ...mixed(), onPostOpenSlots: onPost })
    const section = screen.getByRole('region', { name: 'Courts now' })
    await userEvent.click(within(section).getByRole('button', { name: 'Post open slots' }))
    expect(onPost).toHaveBeenCalledTimes(1)
  })

  it('Post open slots: no button without onPostOpenSlots', async () => {
    await renderCards(mixed())
    expect(screen.queryByRole('button', { name: 'Post open slots' })).not.toBeInTheDocument()
  })

  it('In use badge has the strong fill class court-badge-in_use', async () => {
    await renderCards(mixed())
    expect(cardOf('Court A').getByText('In use')).toHaveClass('court-badge-in_use')
  })

  it('payment badge: confirmed and completed read Paid', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos', 'confirmed')] })
    expect(cardOf('Court A').getByText('Paid')).toBeInTheDocument()
    document.body.innerHTML = ''
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos', 'completed')] })
    expect(cardOf('Court A').getByText('Paid')).toBeInTheDocument()
  })

  it('payment badge: pending_payment reads Waiting for payment, never Unpaid', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos', 'pending_payment')] })
    const a = cardOf('Court A')
    expect(a.getByText('Waiting for payment')).toBeInTheDocument()
    expect(a.queryByText('Paid')).not.toBeInTheDocument()
    expect(screen.queryByText(/Unpaid/)).not.toBeInTheDocument()
  })

  it('payment badge: payment_submitted reads Proof to review', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos', 'payment_submitted')] })
    expect(cardOf('Court A').getByText('Proof to review')).toBeInTheDocument()
    expect(screen.queryByText(/Unpaid/)).not.toBeInTheDocument()
  })

  it('In use line: start-end, minutes left and free at, in one element, with the progress bar', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos')] })
    const a = cardOf('Court A')
    const [line] = lineWith(a, '30 min left', 'free at 11 AM')
    expect(norm(line.textContent).startsWith('10')).toBe(true)
    expect(norm(line.textContent)).toContain('11 AM')
    expect(norm(line.textContent)).toContain('·')
    expect(Number(a.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(50)
  })

  it('In use line across back-to-back bookings frees at the end of the run', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos'), booking('2', 11, 13, 'Court A', 'Ben Cruz')] })
    const [line] = lineWith(cardOf('Court A'), '30 min left', 'free at 1 PM')
    expect(norm(line.textContent).startsWith('10')).toBe(true)
  })

  it('late night: now 11:30 PM Manila, booking 11 PM-1 AM reads 90 min left, free at 1 AM', async () => {
    await renderCards({ now: new Date('2030-01-07T15:30:00.000Z'), bookings: [booking('1', 23, 25, 'Court A', 'Night Owl')] })
    const [line] = lineWith(cardOf('Court A'), '90 min left', 'free at 1 AM')
    expect(norm(line.textContent).startsWith('11')).toBe(true)
  })

  it('early morning: now 7:15 AM Manila (previous day in UTC), booking 7-8 AM reads 45 min left, free at 8 AM', async () => {
    await renderCards({ now: new Date('2030-01-06T23:15:00.000Z'), bookings: [booking('1', 7, 8, 'Court A', 'Early Bird')] })
    const [line] = lineWith(cardOf('Court A'), '45 min left', 'free at 8 AM')
    expect(norm(line.textContent).startsWith('7')).toBe(true)
  })

  it('Next: guest, time stays for a court with a later booking; Nothing else today is never printed', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos'), booking('2', 14, 15, 'Court A', 'Ben Cruz'), booking('3', 12, 13, 'Court B', 'Cara Diaz')] })
    expect(cardOf('Court A').getByText('Next: Ben Cruz, 2 PM')).toBeInTheDocument()
    expect(screen.queryByText(/Nothing else today/)).not.toBeInTheDocument()
  })

  it('Nothing else today is not printed on an in-use court with nothing after', async () => {
    await renderCards({ bookings: [booking('1', 10, 11, 'Court A', 'Ana Santos')] })
    expect(screen.queryByText(/Nothing else today/)).not.toBeInTheDocument()
  })
})
