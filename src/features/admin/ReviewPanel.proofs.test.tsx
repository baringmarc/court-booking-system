// T50.1: ReviewPanel lists the booking's reviewed proofs under "Payment proofs" after the pending block. The pending proof
// keeps its own inline preview and controls and is not repeated in the list. No QueryClientProvider: the signing hook only
// runs inside the tapped viewer.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchProofUrl, type AdminBooking, type AdminPayment } from './api'
import { ReviewPanel, type ProofLink } from './ReviewPanel'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchProofUrl: vi.fn() }))

const payment = (id: string, overrides: Partial<AdminPayment> = {}): AdminPayment => ({
  id, method: 'gcash', amount: 360, reference_number: '1234', storage_path: 'a/proof.png', submitted_at: '2030-01-06T19:10:00.000Z',
  review_status: 'pending', review_note: null, reviewed_at: null, reviewed_by: null, provider_payment_id: null, provider_source: null,
  ...overrides,
})

const base: AdminBooking = {
  id: 'a', reference_code: 'CB-SOLO01', court_id: 'c1', court_name: 'Badminton 1', sport: 'badminton',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'payment_submitted', source: 'online',
  total_amount: 350, booking_fee: 10, amount_due: 360, expires_at: null, rejection_count: 1, guest_name: 'Gina Guest',
  guest_email: null, guest_phone: null, created_at: '2030-01-06T15:00:00.000Z', payments: [], refunds: [],
  cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, parent_booking_id: null, booking_group_id: null,
}

const rejected = payment('old', {
  review_status: 'rejected', review_note: 'Screenshot is cut off', submitted_at: '2030-01-05T10:00:00.000Z', reference_number: '1111',
  storage_path: 'a/old.png',
})
const approved = payment('ok', { review_status: 'approved', submitted_at: '2030-01-06T10:00:00.000Z', reference_number: '2222', storage_path: 'a/ok.png' })

function renderPanel(booking: AdminBooking, proof: ProofLink = { state: 'ready', url: 'https://signed/pending' }) {
  render(
    <MemoryRouter>
      <ReviewPanel booking={booking} timeZone="Asia/Manila" currency="PHP" proof={proof} pending={false} error={null}
        onApprove={vi.fn()} onReject={vi.fn()} now={new Date('2030-01-06T20:00:00.000Z')} />
    </MemoryRouter>,
  )
}
// The h3 is followed by its ul.list (SPEC brief): the list of proofs.
const history = () => screen.getByRole('heading', { name: 'Payment proofs' }).nextElementSibling as HTMLElement

beforeEach(() => {
  vi.mocked(fetchProofUrl).mockReset()
})

describe('ReviewPanel reviewed proofs', () => {
  it('lists a rejected and an approved proof, oldest first, with status and the rejection note', () => {
    renderPanel({ ...base, status: 'confirmed', payments: [approved, rejected] })
    const rows = within(history()).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Rejected')
    expect(rows[0]).toHaveTextContent('Screenshot is cut off')
    expect(rows[0]).toHaveTextContent('Ref 1111')
    expect(rows[1]).toHaveTextContent('Approved')
    expect(rows[1]).toHaveTextContent('Ref 2222')
  })

  it('keeps the pending block (heading, inline preview, Approve and Reject) and does not repeat it in the list', () => {
    renderPanel({ ...base, payments: [rejected, payment('now', { reference_number: '3333' })] })
    expect(screen.getByRole('heading', { name: 'Proof waiting for review' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Proof of payment' })).toHaveAttribute('src', 'https://signed/pending')
    expect(screen.getByRole('button', { name: 'Approve and confirm' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reject proof' })).toBeInTheDocument()
    const rows = within(history()).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Ref 1111')
    expect(history()).not.toHaveTextContent('Ref 3333')
  })

  it('shows no "Payment proofs" list when only a pending proof exists', () => {
    renderPanel({ ...base, payments: [payment('now')] })
    expect(screen.queryByRole('heading', { name: 'Payment proofs' })).not.toBeInTheDocument()
  })

  it('signs a reviewed proof only when "View proof" is tapped', async () => {
    vi.mocked(fetchProofUrl).mockResolvedValue('https://signed/old.png')
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ReviewPanel booking={{ ...base, status: 'confirmed', payments: [approved] }} timeZone="Asia/Manila" currency="PHP"
            proof={{ state: 'none' }} pending={false} error={null} onApprove={vi.fn()} onReject={vi.fn()} now={new Date('2030-01-06T20:00:00.000Z')} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(fetchProofUrl).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'View proof' }))
    expect(await screen.findByRole('img', { name: 'Proof of payment' })).toHaveAttribute('src', 'https://signed/old.png')
    expect(vi.mocked(fetchProofUrl).mock.calls[0][0]).toBe('a/ok.png')
  })

  it('shows "No proof is waiting for review." only when there is no manual payment at all', () => {
    renderPanel({ ...base, status: 'confirmed', payments: [] })
    expect(screen.getByText('No proof is waiting for review.')).toBeInTheDocument()
  })

  it('still shows it when the only payment is a PayMongo one', () => {
    renderPanel({ ...base, status: 'confirmed', payments: [payment('pm', { method: 'paymongo', review_status: 'approved', provider_payment_id: 'pay_1', storage_path: null })] })
    expect(screen.getByText('No proof is waiting for review.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Payment proofs' })).not.toBeInTheDocument()
  })

  it('drops it when reviewed proofs stand in for the pending one', () => {
    renderPanel({ ...base, status: 'confirmed', payments: [approved] })
    expect(screen.queryByText('No proof is waiting for review.')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Proof waiting for review' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Payment proofs' })).toBeInTheDocument()
  })

  it('shows the purged-file line and no button for a proof whose file was deleted', () => {
    renderPanel({ ...base, status: 'confirmed', payments: [{ ...approved, proof_deleted_at: '2030-02-03T20:00:00.000Z' }] })
    expect(screen.getByText('Proof file deleted on Feb 4, 2030 (files are kept 60 days after play).')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View proof' })).not.toBeInTheDocument()
  })

  it('shows the file-less line for a reviewed proof recorded without a file', () => {
    renderPanel({ ...base, status: 'confirmed', payments: [{ ...approved, storage_path: null }] })
    expect(screen.getByText('No file attached (recorded without a proof).')).toBeInTheDocument()
  })
})
