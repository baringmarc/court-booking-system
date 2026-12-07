// T40.3 + T40.4b: Needs attention as cards. Manila is UTC+8; now is 10:30 on 2030-01-07 (02:30Z).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminBooking } from './api'
import { NeedsAttention } from './NeedsAttention'

type LiveBooking = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'expires_at'>
type Q = { data: unknown; isPending: boolean; isError: boolean; error: Error | null; refetch: ReturnType<typeof vi.fn> }
const ok = (data: unknown): Q => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

const h = vi.hoisted(() => ({
  proofCount: undefined as unknown,
  refundCount: undefined as unknown,
  proofRows: undefined as unknown,
  refundRows: undefined as unknown,
  calls: [] as { filters: Record<string, unknown>; tz: unknown }[],
}))
vi.mock('./hooks', () => ({
  useProofQueueCount: () => h.proofCount,
  useRefundsOwedCount: () => h.refundCount,
  useAdminBookings: (filters: Record<string, unknown>, tz: unknown) => {
    h.calls.push({ filters, tz })
    return filters.refund === 'owed' ? h.refundRows : h.proofRows
  },
}))

const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (hour: number, day = 7) => new Date(Date.UTC(2030, 0, day, hour - 8)).toISOString()
const minutesFromNow = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString()

const pending = (id: string, from: string, to: string, guest: string, expires: string | null = null): LiveBooking =>
  ({ id, reference_code: `CB-${id}`, court_name: 'Court A', slot_start: from, slot_end: to, guest_name: guest, status: 'pending_payment', expires_at: expires })
const proofBooking = (id: string, guest: string, from: string, amount: number | null = 350, court = 'Court B') => ({
  id, reference_code: `CB-${id}`, court_name: court, slot_start: from, slot_end: from, guest_name: guest, status: 'payment_submitted',
  payments: amount === null ? [] : [{ id: `pay-${id}`, amount, review_status: 'pending' }, { id: `old-${id}`, amount: 1, review_status: 'rejected' }],
  refunds: [],
})
const refundBooking = (id: string, guest: string, from: string, amounts: [number, string][] = [[200, 'owed']]) => ({
  id, reference_code: `CB-${id}`, court_name: 'Court C', slot_start: from, slot_end: from, guest_name: guest, status: 'cancelled', payments: [],
  refunds: amounts.map(([amount, status], i) => ({ id: `${id}-r${i}`, amount, status })),
})

type Setup = { proofCount?: number; refundCount?: number; proofs?: unknown[]; refunds?: unknown[]; bookings?: LiveBooking[] }
function renderIt({ proofCount = 0, refundCount = 0, proofs = [], refunds = [], bookings = [] }: Setup = {}, now = NOW) {
  h.proofCount = ok(proofCount)
  h.refundCount = ok(refundCount)
  h.proofRows = ok({ bookings: proofs, truncated: false })
  h.refundRows = ok({ bookings: refunds, truncated: false })
  return render(
    <MemoryRouter>
      <NeedsAttention bookings={bookings} now={now} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" />
    </MemoryRouter>,
  )
}
const items = () => within(screen.getByRole('list')).getAllByRole('listitem')
const cardWithTitle = (title: string | RegExp) => {
  const el = screen.getAllByText(title, { selector: '.attention-title' })[0]
  return el.closest('li') as HTMLElement
}

beforeEach(() => {
  h.calls = []
})

describe('NeedsAttention cards (T40.4b)', () => {
  it('empty: nothing to do is the All clear line in a named section, with no heading and no badge', () => {
    renderIt()
    expect(screen.getByRole('region', { name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('All clear. No proofs, refunds or holds need you right now.')
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(document.querySelector('.attention-count')).toBeNull()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('the count badge is the proof total + refund total + unpaid and hold items, and joins the heading name', () => {
    // 5 proofs (3 rows read), 1 refund, one booking both unpaid-soon and hold-ending: 5 + 1 + 2 = 8
    renderIt({
      proofCount: 5, refundCount: 1,
      proofs: [1, 2, 3].map((n) => proofBooking(`p${n}`, `Pat ${n}`, at(17))),
      refunds: [refundBooking('r1', 'Rae', at(9))],
      bookings: [pending('u1', minutesFromNow(30), minutesFromNow(90), 'Una', minutesFromNow(10))],
    })
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention 8' })).toBeInTheDocument()
    expect(document.querySelector('h2 .attention-count')).toHaveTextContent('8')
  })

  it('reads the proofs with the review queue sorted by play time, and the refunds owed from every status', () => {
    renderIt()
    const proofCall = h.calls.find((c) => c.filters.refund !== 'owed')
    const refundCall = h.calls.find((c) => c.filters.refund === 'owed')
    expect(proofCall?.filters).toMatchObject({ status: 'payment_submitted', source: 'all', date: null, q: '', sort: 'play-asc' })
    expect(refundCall?.filters).toMatchObject({ status: 'all', refund: 'owed', sort: 'play-asc' })
    expect(proofCall?.tz).toBe('Asia/Manila')
    expect(refundCall?.tz).toBe('Asia/Manila')
  })

  it('proof card: title, guest, court, day and time, the pending payment amount, and a Review link to that booking', () => {
    renderIt({ proofCount: 1, proofs: [proofBooking('p1', 'Ana Santos', at(17), 350, 'Court B')] })
    const card = cardWithTitle('Proof to review')
    expect(card).toHaveClass('attention-item')
    expect(card.querySelector('.attention-detail')).toHaveTextContent('Ana Santos · Court B, Today 5 PM · ₱350')
    expect(within(card).getAllByRole('link')).toHaveLength(1)
    const link = within(card).getByRole('link', { name: "Review Ana Santos's proof" })
    expect(link).toHaveTextContent('Review')
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=p1')
  })

  it('proof card on another day names the day (Tue, Jan 8) and a late-night start links to its own venue date', () => {
    // 12:30 AM on 2030-01-08 Manila is 16:30Z on the 7th: its day is the 8th, not Today.
    renderIt({ proofCount: 2, proofs: [proofBooking('p1', 'Ben Cruz', at(17, 8)), proofBooking('p2', 'Night Owl', '2030-01-07T16:30:00.000Z')] })
    const detail = (card: HTMLElement) => card.querySelector('.attention-detail')?.textContent ?? ''
    const [first, second] = items()
    expect(detail(first)).toContain('Ben Cruz · Court B, Tue, Jan 8 5 PM · ₱350')
    expect(detail(second)).toContain('Tue, Jan 8 12 AM')
    expect(within(second).getByRole('link', { name: "Review Night Owl's proof" }).getAttribute('href')).toContain('date=2030-01-08')
  })

  it('proof card without a pending payment leaves the amount off', () => {
    renderIt({ proofCount: 1, proofs: [proofBooking('p1', 'Ana Santos', at(17), null)] })
    const text = cardWithTitle('Proof to review').querySelector('.attention-detail')?.textContent ?? ''
    expect(text).toBe('Ana Santos · Court B, Today 5 PM')
    expect(text).not.toContain('·  ')
    expect(text.endsWith('·')).toBe(false)
  })

  it('shows the first 3 proofs and "+2 more proofs to review" with a Review all link when 5 are waiting', () => {
    renderIt({ proofCount: 5, proofs: [1, 2, 3, 4, 5].map((n) => proofBooking(`p${n}`, `Pat ${n}`, at(17))) })
    expect(screen.getAllByText('Proof to review', { selector: '.attention-title' })).toHaveLength(3)
    expect(screen.queryByRole('link', { name: "Review Pat 4's proof" })).not.toBeInTheDocument()
    const more = cardWithTitle('+2 more proofs to review')
    const link = within(more).getByRole('link', { name: 'Review all proofs' })
    expect(link).toHaveTextContent('Review all')
    expect(link).toHaveAttribute('href', '/admin/bookings')
  })

  it('says "+1 more proof to review" in the singular', () => {
    renderIt({ proofCount: 4, proofs: [1, 2, 3, 4].map((n) => proofBooking(`p${n}`, `Pat ${n}`, at(17))) })
    expect(cardWithTitle('+1 more proof to review')).toBeInTheDocument()
  })

  it('unpaid and playing now: title, guest, court, hour range and an Open link to that booking', () => {
    renderIt({ bookings: [pending('b1', at(10), at(11), 'Ana Santos')] })
    const card = cardWithTitle('Unpaid and playing now')
    expect(card.querySelector('.attention-detail')).toHaveTextContent('Ana Santos · Court A, 10 AM – 11 AM')
    expect(within(card).getAllByRole('link')).toHaveLength(1)
    const link = within(card).getByRole('link', { name: "Open Ana Santos's booking" })
    expect(link).toHaveTextContent('Open')
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=b1')
  })

  it('unpaid starting soon: "Unpaid, starts at 11 AM"', () => {
    renderIt({ bookings: [pending('b2', at(11), at(12), 'Ben Cruz')] })
    const card = cardWithTitle('Unpaid, starts at 11 AM')
    expect(card.querySelector('.attention-detail')).toHaveTextContent('Ben Cruz · Court A, 11 AM – 12 PM')
  })

  it('an after-midnight booking links to its own calendar date (late-night case)', () => {
    renderIt({ bookings: [pending('b3', '2030-01-07T16:30:00.000Z', '2030-01-07T17:30:00.000Z', 'Night Owl')] }, new Date('2030-01-07T15:45:00.000Z'))
    expect(screen.getByRole('link', { name: "Open Night Owl's booking" }).getAttribute('href')).toContain('date=2030-01-08')
  })

  it('hold ending: "Hold ends in 12 min", guest, court and start, and an Open link', () => {
    renderIt({ bookings: [pending('b4', at(20), at(21), 'Cara Lim', minutesFromNow(12))] })
    const card = cardWithTitle('Hold ends in 12 min')
    expect(card.querySelector('.attention-detail')).toHaveTextContent('Cara Lim · Court A, 8 PM')
    expect(card.querySelector('.attention-detail')?.textContent).not.toContain('9 PM')
    const href = within(card).getByRole('link', { name: "Open Cara Lim's booking" }).getAttribute('href') ?? ''
    expect(href).toContain('booking=b4')
    expect(href).toContain('date=2030-01-07')
  })

  it('hold minutes round up (a hold with 11.5 minutes left says 12 min)', () => {
    renderIt({ bookings: [pending('b4', at(20), at(21), 'Cara Lim', minutesFromNow(11.5))] })
    expect(cardWithTitle('Hold ends in 12 min')).toBeInTheDocument()
  })

  it('refund card: the owed amount only, guest, court and day, and a Settle link to that booking', () => {
    renderIt({ refundCount: 1, refunds: [refundBooking('r1', 'Rae Diaz', at(9), [[200, 'owed'], [50.5, 'owed'], [999, 'refunded']])] })
    const card = cardWithTitle('Refund owed ₱250.50')
    expect(card.querySelector('.attention-detail')).toHaveTextContent('Rae Diaz · Court C, Today')
    expect(within(card).getAllByRole('link')).toHaveLength(1)
    const link = within(card).getByRole('link', { name: "Settle Rae Diaz's refund" })
    expect(link).toHaveTextContent('Settle')
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=r1')
  })

  it('shows the first 3 refunds and "+1 more refund owed" with a See all link when 4 are owed', () => {
    renderIt({ refundCount: 4, refunds: [1, 2, 3, 4].map((n) => refundBooking(`r${n}`, `Rae ${n}`, at(9))) })
    expect(screen.getAllByText(/^Refund owed/, { selector: '.attention-title' })).toHaveLength(3)
    const more = cardWithTitle('+1 more refund owed')
    const link = within(more).getByRole('link', { name: 'See all refunds owed' })
    expect(link).toHaveTextContent('See all')
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&refund=owed')
  })

  it('says "+3 more refunds owed" in the plural', () => {
    renderIt({ refundCount: 6, refunds: [1, 2, 3, 4, 5, 6].map((n) => refundBooking(`r${n}`, `Rae ${n}`, at(9))) })
    expect(cardWithTitle('+3 more refunds owed')).toBeInTheDocument()
  })

  it('cards follow the order proofs, more proofs, unpaid, hold, refunds, more refunds', () => {
    renderIt({
      proofCount: 4, refundCount: 4,
      proofs: [1, 2, 3, 4].map((n) => proofBooking(`p${n}`, `Pat ${n}`, at(17))),
      refunds: [1, 2, 3, 4].map((n) => refundBooking(`r${n}`, `Rae ${n}`, at(9))),
      bookings: [pending('b1', at(11), at(12), 'Ana', minutesFromNow(5))],
    })
    const titles = items().map((li) => li.querySelector('.attention-title')?.textContent)
    expect(titles).toEqual([
      'Proof to review', 'Proof to review', 'Proof to review', '+1 more proof to review',
      'Unpaid, starts at 11 AM', 'Hold ends in 5 min',
      'Refund owed ₱200', 'Refund owed ₱200', 'Refund owed ₱200', '+1 more refund owed',
    ])
  })

  it.each(["proofCount", "refundCount", "proofRows", "refundRows"] as const)('loading: a status loader while the %s read is pending', (key) => {
    h.proofCount = ok(0)
    h.refundCount = ok(0)
    h.proofRows = ok({ bookings: [], truncated: false })
    h.refundRows = ok({ bookings: [], truncated: false })
    h[key] = { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    render(<MemoryRouter><NeedsAttention bookings={[]} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" /></MemoryRouter>)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByText('Nothing needs you right now.')).not.toBeInTheDocument()
  })

  it('error: an alert whose retry refetches the failed reads and not the healthy ones', async () => {
    const proofRows = { data: undefined, isPending: false, isError: true, error: new Error('proof rows failed'), refetch: vi.fn() }
    const refundCount = { data: undefined, isPending: false, isError: true, error: new Error('count failed'), refetch: vi.fn() }
    const proofCount = ok(0)
    h.proofCount = proofCount
    h.refundCount = refundCount
    h.proofRows = proofRows
    h.refundRows = ok({ bookings: [], truncated: false })
    render(<MemoryRouter><NeedsAttention bookings={[]} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(proofRows.refetch).toHaveBeenCalled()
    expect(refundCount.refetch).toHaveBeenCalled()
    expect(proofCount.refetch).not.toHaveBeenCalled()
  })
})
