// T50.1: the "Payment proofs" list of reviewed proofs in the admin booking panels. The file is signed only when "View proof"
// is tapped (the hook lives in the tapped viewer), so these render without a QueryClientProvider until then.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SUPERSEDED_PROOF_NOTE } from '../booking/paymentLabels'
import { fetchProofUrl, type AdminPayment } from './api'
import { ProofHistory } from './ProofHistory'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchProofUrl: vi.fn() }))

const payment = (id: string, overrides: Partial<AdminPayment> = {}): AdminPayment => ({
  id, method: 'gcash', amount: 360, reference_number: '1234', storage_path: 'a/proof.png', submitted_at: '2030-01-06T19:10:00.000Z',
  review_status: 'approved', review_note: null, reviewed_at: '2030-01-06T20:00:00.000Z', reviewed_by: 'admin-1', provider_payment_id: null,
  provider_source: null, ...overrides,
})

function renderHistory(proofs: AdminPayment[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return render(<ProofHistory proofs={proofs} timeZone="Asia/Manila" currency="PHP" />, { wrapper: wrap })
}
const list = () => screen.getByRole('list')

beforeEach(() => {
  vi.mocked(fetchProofUrl).mockReset()
})

describe('ProofHistory', () => {
  it('renders nothing when there are no proofs', () => {
    const { container } = renderHistory([])
    expect(container).toBeEmptyDOMElement()
  })

  it('lists an approved proof with its status, method, amount, reference and time under a "Payment proofs" heading', () => {
    renderHistory([payment('p1')])
    expect(screen.getByRole('heading', { name: 'Payment proofs', level: 3 })).toBeInTheDocument()
    const row = within(list()).getAllByRole('listitem')
    expect(row).toHaveLength(1)
    expect(within(row[0]).getByText('Approved')).toBeInTheDocument()
    expect(row[0]).toHaveTextContent('GCash')
    expect(row[0]).toHaveTextContent('₱360')
    expect(row[0]).toHaveTextContent('Ref 1234')
    // 2030-01-06T19:10Z is 3:10 AM on Jan 7 in Manila.
    expect(row[0]).toHaveTextContent(/Jan 7/)
  })

  it('lists a rejected proof with its status and the rejection note', () => {
    renderHistory([payment('p1', { review_status: 'rejected', review_note: 'Screenshot is cut off' })])
    const row = within(list()).getByRole('listitem')
    expect(within(row).getByText('Rejected')).toBeInTheDocument()
    expect(row).toHaveTextContent('Screenshot is cut off')
  })

  it('labels a proof closed by an online payment, without repeating the automatic note', () => {
    renderHistory([payment('p1', { review_status: 'rejected', reviewed_by: null, review_note: SUPERSEDED_PROOF_NOTE })])
    const row = within(list()).getByRole('listitem')
    expect(within(row).getByText('Closed (paid online instead)')).toBeInTheDocument()
    expect(within(row).queryByText('Rejected')).not.toBeInTheDocument()
    expect(row).not.toHaveTextContent(SUPERSEDED_PROOF_NOTE)
  })

  it('uses the payment account label when paid with one, and omits Ref when there is no reference', () => {
    renderHistory([payment('p1', { paid_with: 'BPI Savings', reference_number: null })])
    const row = within(list()).getByRole('listitem')
    expect(row).toHaveTextContent('BPI Savings')
    expect(row).not.toHaveTextContent('Ref')
  })

  it('signs nothing until "View proof" is tapped, then fetches the path and shows the image', async () => {
    vi.mocked(fetchProofUrl).mockResolvedValue('https://signed/proof.png')
    renderHistory([payment('p1')])
    expect(fetchProofUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('img', { name: 'Proof of payment' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'View proof' }))
    const img = await screen.findByRole('img', { name: 'Proof of payment' })
    expect(img).toHaveAttribute('src', 'https://signed/proof.png')
    expect(vi.mocked(fetchProofUrl).mock.calls[0][0]).toBe('a/proof.png')
  })

  it('shows the PDF frame and an "Open PDF in a new tab" link for a PDF proof', async () => {
    vi.mocked(fetchProofUrl).mockResolvedValue('https://signed/proof.pdf')
    renderHistory([payment('p1', { storage_path: 'a/proof.pdf' })])
    await userEvent.click(screen.getByRole('button', { name: 'View proof' }))
    expect(await screen.findByLabelText('Proof of payment (PDF)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open PDF in a new tab' })).toHaveAttribute('href', 'https://signed/proof.pdf')
  })

  it('shows an error when the file cannot be signed', async () => {
    vi.mocked(fetchProofUrl).mockRejectedValue(new Error('nope'))
    renderHistory([payment('p1')])
    await userEvent.click(screen.getByRole('button', { name: 'View proof' }))
    await waitFor(() => expect(screen.getByText('The proof file could not be loaded.')).toBeInTheDocument())
  })

  it('says the file was deleted, with the date in the venue zone, and offers no button', () => {
    // 2030-02-03T20:00Z is already Feb 4 in Manila.
    renderHistory([payment('p1', { proof_deleted_at: '2030-02-03T20:00:00.000Z' })])
    expect(screen.getByText('Proof file deleted on Feb 4, 2030 (files are kept 60 days after play).')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View proof' })).not.toBeInTheDocument()
  })

  it('says no file was attached for a proof recorded without one, with no button', () => {
    renderHistory([payment('p1', { storage_path: null })])
    expect(screen.getByText('No file attached (recorded without a proof).')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View proof' })).not.toBeInTheDocument()
  })

  it('gives each proof with a file its own View proof button', () => {
    renderHistory([
      payment('p1', { storage_path: 'a/1.png' }),
      payment('p2', { storage_path: 'a/2.png', review_status: 'rejected', submitted_at: '2030-01-06T21:00:00.000Z' }),
    ])
    expect(screen.getAllByRole('button', { name: 'View proof' })).toHaveLength(2)
    expect(within(list()).getAllByRole('listitem')).toHaveLength(2)
  })
})
