// T40.3: the Needs attention list. Manila is UTC+8; now is 10:30 on 2030-01-07 (02:30Z).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminBooking } from './api'

type LiveBooking = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'expires_at'>
type Props = { bookings: LiveBooking[]; now: Date; timeZone: string }

const h = vi.hoisted(() => ({
  proofs: { data: 0 as number | undefined, isPending: false, isError: false, error: null as Error | null, refetch: vi.fn() },
  refunds: { data: 0 as number | undefined, isPending: false, isError: false, error: null as Error | null, refetch: vi.fn() },
}))
vi.mock('./hooks', () => ({ useProofQueueCount: () => h.proofs, useRefundsOwedCount: () => h.refunds }))

const loaders = import.meta.glob('./NeedsAttention.tsx') // glob, so this file compiles before the module exists (L1)
async function renderIt(bookings: LiveBooking[] = []) {
  const { NeedsAttention } = (await loaders['./NeedsAttention.tsx']()) as { NeedsAttention: (p: Props) => React.JSX.Element }
  return render(<MemoryRouter><NeedsAttention bookings={bookings} now={NOW} timeZone="Asia/Manila" /></MemoryRouter>)
}

const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const minutesFromNow = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString()
const pending = (id: string, from: string, to: string, guest: string, expires: string | null = null): LiveBooking =>
  ({ id, reference_code: `CB-${id}`, court_name: 'Court A', slot_start: from, slot_end: to, guest_name: guest, status: 'pending_payment', expires_at: expires })
const rowOf = (text: RegExp | string) => within(screen.getByText(text).closest('li') as HTMLElement)

beforeEach(() => {
  h.proofs = { data: 0, isPending: false, isError: false, error: null, refetch: vi.fn() }
  h.refunds = { data: 0, isPending: false, isError: false, error: null, refetch: vi.fn() }
})

describe('NeedsAttention (T40.3)', () => {
  it('empty: "Nothing needs you right now." under an h3 Needs attention', async () => {
    await renderIt()
    expect(await screen.findByRole('heading', { level: 3, name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('proofs row links to the review queue', async () => {
    h.proofs.data = 3
    await renderIt()
    const row = rowOf('3 proofs to review')
    expect(row.getAllByRole('link')).toHaveLength(1)
    expect(row.getByRole('link', { name: 'Review proofs' })).toHaveAttribute('href', '/admin/bookings')
    expect(screen.queryByText('Nothing needs you right now.')).not.toBeInTheDocument()
  })

  it('refunds row links to the owed refunds list', async () => {
    h.refunds.data = 2
    await renderIt()
    const row = rowOf('2 refunds owed')
    expect(row.getAllByRole('link')).toHaveLength(1)
    expect(row.getByRole('link', { name: 'Open refunds' })).toHaveAttribute('href', '/admin/bookings?status=all&refund=owed')
  })

  it('unpaid and playing now: text and a link to that booking on its local date', async () => {
    await renderIt([pending('b1', at(10), at(11), 'Ana Santos')])
    const row = rowOf('Ana Santos is unpaid and playing now')
    expect(row.getAllByRole('link')).toHaveLength(1)
    expect(row.getByRole('link', { name: 'Open booking' })).toHaveAttribute('href', '/admin/bookings?status=all&date=2030-01-07&booking=b1')
  })

  it('unpaid starting soon: "starts at <time>"', async () => {
    await renderIt([pending('b2', at(11), at(12), 'Ben Cruz')])
    expect(screen.getByText('Ben Cruz is unpaid and starts at 11 AM')).toBeInTheDocument()
  })

  it('an after-midnight booking links to its own calendar date (late-night case)', async () => {
    // 12:30 AM on 2030-01-08 Manila is 16:30Z on the 7th; its list is the 8th.
    const { NeedsAttention } = (await loaders['./NeedsAttention.tsx']()) as { NeedsAttention: (p: Props) => React.JSX.Element }
    render(
      <MemoryRouter>
        <NeedsAttention now={new Date('2030-01-07T15:45:00.000Z')} timeZone="Asia/Manila"
          bookings={[pending('b3', '2030-01-07T16:30:00.000Z', '2030-01-07T17:30:00.000Z', 'Night Owl')]} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Open booking' }).getAttribute('href')).toContain('date=2030-01-08')
  })

  it('hold ending: "<guest>\'s hold ends in N min" with an Open booking link', async () => {
    await renderIt([pending('b4', at(20), at(21), 'Cara Lim', minutesFromNow(12))])
    const row = rowOf("Cara Lim's hold ends in 12 min")
    expect(row.getAllByRole('link')).toHaveLength(1)
    const href = row.getByRole('link', { name: 'Open booking' }).getAttribute('href') ?? ''
    expect(href.startsWith('/admin/bookings?')).toBe(true)
    expect(href).toContain('booking=b4')
    expect(href).toContain('status=all')
    expect(href).toContain('date=2030-01-07')
  })

  it('rows follow the order proofs, unpaid, hold, refunds', async () => {
    h.proofs.data = 1
    h.refunds.data = 1
    await renderIt([pending('b1', at(11), at(12), 'Ana', minutesFromNow(5))])
    const items = within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent ?? '')
    expect(items).toHaveLength(4)
    expect(items[0]).toContain('1 proof to review')
    expect(items[1]).toContain('Ana is unpaid')
    expect(items[2]).toContain("Ana's hold ends in 5 min")
    expect(items[3]).toContain('1 refund owed')
  })

  it('loading: a status loader while a count is pending', async () => {
    h.proofs = { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() }
    await renderIt()
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.queryByText('Nothing needs you right now.')).not.toBeInTheDocument()
  })

  it('error: an alert with a retry button that refetches the failed count', async () => {
    h.refunds = { data: undefined, isPending: false, isError: true, error: new Error('refunds failed'), refetch: vi.fn() }
    await renderIt()
    expect(await screen.findByRole('alert')).toHaveTextContent('refunds failed')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(h.refunds.refetch).toHaveBeenCalled()
  })
})
