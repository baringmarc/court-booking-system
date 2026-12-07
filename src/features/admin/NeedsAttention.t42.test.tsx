// T42.1: Needs attention's all-clear line, the due styling and the "proof sent … ago" line. Manila is UTC+8;
// now is 10:30 on 2030-01-07 (02:30Z).
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { NeedsAttention } from './NeedsAttention'

type Q = { data: unknown; isPending: boolean; isError: boolean; error: Error | null; refetch: ReturnType<typeof vi.fn> }
const ok = (data: unknown): Q => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

const h = vi.hoisted(() => ({
  proofCount: undefined as unknown,
  refundCount: undefined as unknown,
  proofRows: undefined as unknown,
  refundRows: undefined as unknown,
}))
vi.mock('./hooks', () => ({
  useProofQueueCount: () => h.proofCount,
  useRefundsOwedCount: () => h.refundCount,
  useAdminBookings: (filters: Record<string, unknown>) => (filters.refund === 'owed' ? h.refundRows : h.proofRows),
}))

const NOW = new Date('2030-01-07T02:30:00.000Z')
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()
const at17 = new Date(Date.UTC(2030, 0, 7, 9)).toISOString()

type Pay = { id: string; method: string; paid_with?: string | null; amount: number; review_status: string; submitted_at?: string }
const proofBooking = (id: string, payments: Pay[]) => ({
  id, reference_code: `CB-${id}`, court_name: 'Court B', slot_start: at17, slot_end: at17, guest_name: `Guest ${id}`,
  status: 'payment_submitted', payments, refunds: [],
})

function renderIt(proofs: unknown[], proofCount = proofs.length) {
  h.proofCount = ok(proofCount)
  h.refundCount = ok(0)
  h.proofRows = ok({ bookings: proofs, truncated: false })
  h.refundRows = ok({ bookings: [], truncated: false })
  return render(
    <MemoryRouter>
      <NeedsAttention bookings={[]} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" />
    </MemoryRouter>,
  )
}
const card = () => screen.getByRole('list').querySelector('li') as HTMLElement

describe('NeedsAttention all clear (T42.1)', () => {
  it('nothing due: one status line with the exact text, a check icon, no heading, still a named region', () => {
    renderIt([])
    const line = screen.getByRole('status')
    expect(line).toHaveTextContent('All clear. No proofs, refunds or holds need you right now.')
    expect(line.parentElement?.querySelector('svg[aria-hidden="true"]') ?? line.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.queryByText('Nothing needs you right now.')).not.toBeInTheDocument()
  })
})

describe('NeedsAttention with items due (T42.1)', () => {
  it('has a level-2 heading with its count (T44.2), never level 3, and the section gets needs-attention-due', () => {
    renderIt([1, 2, 3].map((n) => proofBooking(`p${n}`, [])), 3)
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention 3' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: /^Needs attention/ })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Needs attention 3' })).toHaveClass('needs-attention-due')
    expect(screen.queryByText(/All clear/)).not.toBeInTheDocument()
  })

  it('the all-clear section does not carry needs-attention-due', () => {
    renderIt([])
    expect(screen.getByRole('region', { name: 'Needs attention' })).not.toHaveClass('needs-attention-due')
  })
})

describe('NeedsAttention loading and error keep the heading (T42.1)', () => {
  it('loading: heading without a count and a status loader', () => {
    h.proofCount = { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    h.refundCount = ok(0)
    h.proofRows = ok({ bookings: [], truncated: false })
    h.refundRows = ok({ bookings: [], truncated: false })
    render(<MemoryRouter><NeedsAttention bookings={[]} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: /^Needs attention/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/All clear/)).not.toBeInTheDocument()
  })

  it('error: heading and an alert', async () => {
    h.proofCount = ok(0)
    h.refundCount = ok(0)
    h.proofRows = { data: undefined, isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() }
    h.refundRows = ok({ bookings: [], truncated: false })
    render(<MemoryRouter><NeedsAttention bookings={[]} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: /^Needs attention/ })).not.toBeInTheDocument()
  })
})

describe('proof card "sent" line (T42.1)', () => {
  it('reads "GCash proof sent 25 min ago" for a GCash proof submitted 25 minutes before now', () => {
    renderIt([proofBooking('p1', [{ id: 'a', method: 'gcash', amount: 350, review_status: 'pending', submitted_at: minutesAgo(25) }])])
    const line = card().querySelector('.attention-sent')
    expect(line).not.toBeNull()
    expect(line).toHaveTextContent('GCash proof sent 25 min ago')
  })

  it('uses the payment account label when paid_with is set', () => {
    renderIt([proofBooking('p1', [{ id: 'a', method: 'account', paid_with: 'Maya Business', amount: 350, review_status: 'pending', submitted_at: minutesAgo(25) }])])
    expect(card().querySelector('.attention-sent')).toHaveTextContent('Maya Business proof sent 25 min ago')
  })

  it('uses the latest submitted_at when the booking has several payments', () => {
    renderIt([proofBooking('p1', [
      { id: 'old', method: 'gcash', amount: 1, review_status: 'rejected', submitted_at: minutesAgo(3 * 60) },
      { id: 'new', method: 'gcash', amount: 350, review_status: 'pending', submitted_at: minutesAgo(5) },
    ])])
    expect(card().querySelector('.attention-sent')).toHaveTextContent('GCash proof sent 5 min ago')
  })

  it('no submitted_at: no line', () => {
    renderIt([proofBooking('p1', [{ id: 'a', method: 'gcash', amount: 350, review_status: 'pending' }])])
    expect(card().querySelector('.attention-sent')).toBeNull()
  })

  it('no pending payment: no line', () => {
    renderIt([proofBooking('p1', [{ id: 'a', method: 'gcash', amount: 350, review_status: 'rejected', submitted_at: minutesAgo(25) }])])
    expect(card().querySelector('.attention-sent')).toBeNull()
  })

  it('keeps the title, detail and Review action', () => {
    renderIt([proofBooking('p1', [{ id: 'a', method: 'gcash', amount: 350, review_status: 'pending', submitted_at: minutesAgo(25) }])])
    expect(within(card()).getByRole('link', { name: "Review Guest p1's proof" })).toBeInTheDocument()
    expect(card().querySelector('.attention-title')).toHaveTextContent('Proof to review')
  })
})
