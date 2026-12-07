// T44.3: every Needs attention card action is an outline button-styled link (still a link, same href and name).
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

// Manila is UTC+8; now is 10:30 on 2030-01-07 (02:30Z).
const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const base = { court_name: 'Court B', slot_start: at(17), slot_end: at(18) }

function renderIt(withMore = false) {
  const proofs = [{ id: 'p1', reference_code: 'CB-p1', guest_name: 'Ana Santos', status: 'pending_payment', payments: [], refunds: [], ...base }]
  const refunds = [{ id: 'r1', reference_code: 'CB-r1', guest_name: 'Rae Diaz', status: 'cancelled', payments: [], refunds: [{ id: 'r1-0', amount: 200, status: 'owed' }], ...base }]
  h.proofCount = ok(withMore ? 5 : 1)
  h.refundCount = ok(withMore ? 5 : 1)
  h.proofRows = ok({ bookings: withMore ? [1, 2, 3, 4, 5].map((n) => ({ ...proofs[0], id: `p${n}`, guest_name: `Pat ${n}` })) : proofs, truncated: false })
  h.refundRows = ok({ bookings: withMore ? [1, 2, 3, 4, 5].map((n) => ({ ...refunds[0], id: `r${n}`, guest_name: `Rae ${n}` })) : refunds, truncated: false })
  const live = [{ id: 'b1', reference_code: 'CB-b1', court_name: 'Court A', slot_start: at(10), slot_end: at(11), guest_name: 'Cara Lim', status: 'pending_payment', expires_at: null }]
  return render(
    <MemoryRouter>
      <NeedsAttention bookings={live as never} now={NOW} timeZone="Asia/Manila" currency="PHP" today="2030-01-07" />
    </MemoryRouter>,
  )
}
const BUTTON = ['btn', 'btn-outline', 'btn-small', 'attention-go']

describe('Needs attention actions are buttons (T44.3)', () => {
  it('the Review link on the proof card is a btn btn-outline btn-small link with its href unchanged', () => {
    renderIt()
    const link = screen.getByRole('link', { name: "Review Ana Santos's proof" })
    expect(link).toHaveClass(...BUTTON)
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=p1')
  })

  it('the Settle link on the refund card has the same button classes and href', () => {
    renderIt()
    const link = screen.getByRole('link', { name: "Settle Rae Diaz's refund" })
    expect(link).toHaveClass(...BUTTON)
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=r1')
  })

  it('the Open link on the unpaid-and-playing-now card has the same button classes and href', () => {
    renderIt()
    const link = screen.getByRole('link', { name: "Open Cara Lim's booking" })
    expect(link).toHaveClass(...BUTTON)
    expect(link).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=b1')
  })

  it('the Review all and See all links on the "more" cards have the button classes and hrefs', () => {
    renderIt(true)
    const all = screen.getByRole('link', { name: 'Review all proofs' })
    expect(all).toHaveClass(...BUTTON)
    expect(all).toHaveAttribute('href', '/admin/bookings')
    const see = screen.getByRole('link', { name: 'See all refunds owed' })
    expect(see).toHaveClass(...BUTTON)
    expect(see).toHaveAttribute('href', '/admin/bookings?status=all&refund=owed')
  })
})
