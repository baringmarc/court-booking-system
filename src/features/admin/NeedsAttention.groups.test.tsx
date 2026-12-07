// T45.1: a multi-court checkout (M33) is one Needs attention card. Manila is UTC+8; now is 10:30 on 2030-01-07.
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { NeedsAttention } from './NeedsAttention'

type Q = { data: unknown; isPending: boolean; isError: boolean; error: Error | null; refetch: ReturnType<typeof vi.fn> }
const ok = (data: unknown): Q => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

const h = vi.hoisted(() => ({ proofRows: undefined as unknown, refundRows: undefined as unknown, proofCount: undefined as unknown, refundCount: undefined as unknown }))
vi.mock('./hooks', () => ({
  useProofQueueCount: () => h.proofCount,
  useRefundsOwedCount: () => h.refundCount,
  useAdminBookings: (filters: Record<string, unknown>) => (filters.refund === 'owed' ? h.refundRows : h.proofRows),
}))

const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const payment = (id: string, amount: number, over: Record<string, unknown> = {}) => ({
  id, method: 'gcash', paid_with: null, amount, reference_number: null, storage_path: null, submitted_at: new Date(NOW.getTime() - 25 * 60_000).toISOString(),
  review_status: 'pending', review_note: null, reviewed_at: null, reviewed_by: null, provider_payment_id: null, provider_source: null, ...over,
})
const court = (id: string, name: string, hour: number, over: Record<string, unknown> = {}) => ({
  id, reference_code: `CB-${id}`, court_name: name, slot_start: at(hour), slot_end: at(hour + 1), guest_name: 'Ana Santos', status: 'payment_submitted',
  payments: [], refunds: [], booking_group_id: 'g1', group_lead_id: 'lead', ...over,
})

function renderIt({ proofs = [] as unknown[], refunds = [] as unknown[], live = [] as unknown[] }) {
  h.proofCount = ok(proofs.length)
  h.refundCount = ok(refunds.length)
  h.proofRows = ok({ bookings: proofs, truncated: false })
  h.refundRows = ok({ bookings: refunds, truncated: false })
  return render(
    <MemoryRouter>
      <NeedsAttention bookings={live as never} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" />
    </MemoryRouter>,
  )
}
const cards = () => Array.from(document.querySelectorAll('.attention-item'))
const detail = (card: Element) => card.querySelector('.attention-detail')?.textContent ?? ''

describe('Needs attention: one card per checkout (T45.1)', () => {
  it('a two-court checkout proof is one card: "2 courts", the earliest start, the amounts summed, and Review opens the lead', () => {
    renderIt({
      proofs: [
        court('other', 'Court B', 15, { payments: [payment('pb', 400)] }),
        court('lead', 'Court A', 16, { payments: [payment('pa', 360, { storage_path: 'a/proof.png' })] }),
      ],
    })
    expect(cards()).toHaveLength(1)
    expect(detail(cards()[0])).toMatch(/^Ana Santos · 2 courts, Today 3 PM · ₱\s?760$/)
    expect(cards()[0].querySelector('.attention-sent')?.textContent).toBe('GCash proof sent 25 min ago')
    expect(screen.getByRole('link', { name: "Review Ana Santos's proof" })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=lead')
    expect(screen.getByText('1', { selector: '.attention-count' })).toBeInTheDocument()
  })

  it('a checkout owing refunds on two courts is one Settle card with the refunds summed', () => {
    renderIt({
      refunds: [
        court('lead', 'Court A', 17, { status: 'cancelled', refunds: [{ id: 'x1', amount: 150.1, status: 'owed' }] }),
        court('other', 'Court B', 17, { status: 'cancelled', refunds: [{ id: 'x2', amount: 200.2, status: 'owed' }] }),
      ],
    })
    expect(cards()).toHaveLength(1)
    expect(cards()[0].querySelector('.attention-title')?.textContent).toMatch(/^Refund owed ₱\s?350\.30$/)
    expect(detail(cards()[0])).toBe('Ana Santos · 2 courts, Today')
    expect(screen.getAllByRole('link', { name: "Settle Ana Santos's refund" })).toHaveLength(1)
  })

  it('an unpaid checkout playing now is one card from its earliest start to its latest end', () => {
    const base = { status: 'pending_payment', expires_at: null }
    renderIt({ live: [court('lead', 'Court A', 10, base), court('other', 'Court B', 11, base)] })
    expect(cards()).toHaveLength(1)
    expect(cards()[0].querySelector('.attention-title')?.textContent).toBe('Unpaid and playing now')
    expect(detail(cards()[0])).toBe('Ana Santos · 2 courts, 10 AM – 12 PM')
  })

  it('a single booking still names its court', () => {
    renderIt({ proofs: [court('solo', 'Court C', 15, { booking_group_id: null, group_lead_id: null, payments: [payment('ps', 300)] })] })
    expect(detail(cards()[0])).toMatch(/^Ana Santos · Court C, Today 3 PM · ₱\s?300$/)
  })
})
