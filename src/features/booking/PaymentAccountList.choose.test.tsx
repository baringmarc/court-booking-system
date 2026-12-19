// T27.4, T54.1: with two accounts the player picks one by its radio: only the checked row shows its number, name and QR.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPaymentAccounts, type PaymentAccount } from '../venue/api'
import { PaymentAccountList } from './PaymentAccountList'

vi.mock('../venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPaymentAccounts: vi.fn(),
  qrImageUrl: (path: string) => `https://cdn.test/qr/${path}`,
  qrDownloadUrl: (path: string, label: string) => `https://cdn.test/qr/${path}?download=${label}`,
}))

const gcash: PaymentAccount = { id: 'a1', label: 'GCash', account_name: 'Claudex Courts', account_number: '0917 000 0000', qr_path: 'q1.png', position: 0 }
const bank: PaymentAccount = { id: 'a2', label: 'BPI', account_name: 'Claudex Bank Name', account_number: '1234-5678-90', qr_path: 'q2.png', position: 1 }
const GROUP = "Choose how you'll pay"

function renderList(selectedId: string | null, onSelect: (id: string) => void = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = (id: string | null) => (
    <QueryClientProvider client={client}><PaymentAccountList selectedId={id} onSelect={onSelect} /></QueryClientProvider>
  )
  const view = render(ui(selectedId))
  return { rerender: (id: string | null) => view.rerender(ui(id)) }
}
const radio = (name: string) => screen.getByRole('radio', { name })

beforeEach(() => {
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([gcash, bank])
})

describe('PaymentAccountList choosing (T27.4, T54.1)', () => {
  it('shows only the header of every row while none is chosen: no number, QR or copy button', async () => {
    renderList(null)
    await screen.findByRole('group', { name: GROUP })
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    for (const a of [gcash, bank]) {
      expect(radio(a.label)).not.toBeChecked()
      expect(screen.queryByText(a.account_number)).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: `Copy the ${a.label} number` })).not.toBeInTheDocument()
      expect(screen.queryByRole('img', { name: `QR code for ${a.label}` })).not.toBeInTheDocument()
    }
    expect(screen.queryByText('Account number', { selector: 'dt' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Claudex Courts')).toHaveLength(1)
  })

  it('calls onSelect with the account id when its radio is chosen', async () => {
    const onSelect = vi.fn()
    renderList(null, onSelect)
    await screen.findByRole('group', { name: GROUP })
    await userEvent.click(radio('BPI'))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('a2')
  })

  it('opens the checked row only: number, copy, QR with Download and Full size; the other row stays a header', async () => {
    renderList('a1')
    await screen.findByRole('group', { name: GROUP })
    expect(radio('GCash')).toBeChecked()
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy the GCash number' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'QR code for GCash' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download the GCash QR code' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show the GCash QR code full size' })).toBeInTheDocument()
    expect(radio('BPI')).not.toBeChecked()
    expect(screen.queryByText('1234-5678-90')).not.toBeInTheDocument()
    expect(screen.queryByText('Claudex Bank Name')).toBeInTheDocument() // the header's second line only
    expect(screen.getAllByText('Claudex Bank Name')).toHaveLength(1)
    expect(screen.queryByRole('img', { name: 'QR code for BPI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Download the BPI QR code' })).not.toBeInTheDocument()
  })

  it('follows selectedId when the parent changes it', async () => {
    const { rerender } = renderList('a1')
    await screen.findByRole('group', { name: GROUP })
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    rerender('a2')
    expect(radio('BPI')).toBeChecked()
    expect(radio('GCash')).not.toBeChecked()
    expect(screen.getByText('1234-5678-90')).toBeInTheDocument()
    expect(screen.queryByText('0917 000 0000')).not.toBeInTheDocument()
  })
})
