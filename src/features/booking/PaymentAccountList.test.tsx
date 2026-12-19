// T11.11, T27.4, T54.1: the venue's payment accounts as a radio list ("Choose how you'll pay"). Each row's header is a
// label with the account label, a second line (name, "•••• 0000") and a native radio; only the checked row opens.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import { fetchPaymentAccounts, type PaymentAccount } from '../venue/api'
import { PaymentAccountList } from './PaymentAccountList'

vi.mock('../venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPaymentAccounts: vi.fn(),
  qrImageUrl: (path: string) => `https://cdn.test/qr/${path}`,
  qrDownloadUrl: (path: string, label: string) => `https://cdn.test/qr/${path}?download=${label}`,
}))

const QR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png'
const gcash: PaymentAccount = { id: 'a1', label: 'GCash', account_name: 'Claudex Courts', account_number: '0917 000 0000', qr_path: QR, position: 0 }
const bank: PaymentAccount = { id: 'a2', label: 'BPI', account_name: '', account_number: '1234-5678-90', qr_path: null, position: 1 }
const GROUP = "Choose how you'll pay"

function renderList(props: { selectedId?: string | null; onSelect?: (id: string) => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onSelect = props.onSelect ?? vi.fn()
  render(<QueryClientProvider client={client}><PaymentAccountList selectedId={props.selectedId ?? null} onSelect={onSelect} /></QueryClientProvider>)
  return onSelect
}
const radio = (name: string) => screen.getByRole('radio', { name })
/** The status region (an sr-only live message) with this text. */
const statusWith = (text: string) => screen.queryAllByRole('status').find((s) => s.textContent === text)
let writeText: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([gcash, bank])
  writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PaymentAccountList: the radio group', () => {
  it('says it is loading, then shows a fieldset named "Choose how you\'ll pay" with a radio per account in order', async () => {
    renderList()
    expect(screen.getByRole('status')).toHaveTextContent(/Loading payment options/)
    const g = await screen.findByRole('group', { name: GROUP })
    expect(g.tagName).toBe('FIELDSET')
    expect(g).toHaveClass('payment-accounts')
    expect(g.querySelector('legend')).toHaveTextContent(GROUP)
    expect(within(g).getAllByRole('radio').map((r) => `${r.tagName}:${r.getAttribute('type')}`)).toEqual(['INPUT:radio', 'INPUT:radio'])
    expect(within(g).getAllByRole('radio').map((r) => r.closest('label')?.textContent?.includes('GCash') ? 'GCash' : 'BPI')).toEqual(['GCash', 'BPI'])
    // The label is the row's header: the radio sits inside it.
    expect(radio('GCash').closest('label')).not.toBeNull()
  })

  it('has no list or article roles and no "Pay with" / "Selected" buttons any more', async () => {
    renderList({ selectedId: 'a1' })
    await screen.findByRole('group', { name: GROUP })
    expect(screen.queryByRole('list', { name: 'Payment accounts' })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: /^Pay with / })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Selected' })).not.toBeInTheDocument()
    expect(screen.queryByText('Selected')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'How to save to Photos on iPhone' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Download QR' })).not.toBeInTheDocument()
  })

  it('names each radio by the account label alone and describes it with the name and last four digits', async () => {
    renderList()
    await screen.findByRole('group', { name: GROUP })
    expect(radio('GCash')).toHaveAccessibleDescription('Claudex Courts, ending in 0000')
    // No name: just the number's tail; spaces and hyphens are dropped before taking the last four.
    expect(radio('BPI')).toHaveAccessibleDescription('ending in 7890')
  })

  it('describes an account with a name but no number by the name only, and one with neither by nothing', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([
      { ...gcash, id: 'n1', label: 'NameOnly', account_number: '', qr_path: null },
      { ...gcash, id: 'n2', label: 'Bare', account_name: '', account_number: '', qr_path: null },
    ])
    renderList()
    await screen.findByRole('group', { name: GROUP })
    expect(radio('NameOnly')).toHaveAccessibleDescription('Claudex Courts')
    expect(radio('Bare')).toHaveAccessibleDescription('')
  })

  it('shows the second line as name, an aria-hidden "•••• <last4>" and no "Account number" detail while closed', async () => {
    renderList()
    await screen.findByRole('group', { name: GROUP })
    const tail = screen.getByText('•••• 0000')
    expect(tail).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('•••• 7890')).toHaveAttribute('aria-hidden', 'true')
    // The name shows once (the header); the open row would show it again.
    expect(screen.getAllByText('Claudex Courts')).toHaveLength(1)
    expect(screen.queryByText('Account number')).not.toBeInTheDocument()
    expect(screen.queryByText('0917 000 0000')).not.toBeInTheDocument()
  })

  it('checks the radio of selectedId, and only that one', async () => {
    renderList({ selectedId: 'a2' })
    await screen.findByRole('group', { name: GROUP })
    expect(radio('BPI')).toBeChecked()
    expect(radio('GCash')).not.toBeChecked()
  })

  it('checks nothing with two accounts and no selectedId', async () => {
    renderList()
    await screen.findByRole('group', { name: GROUP })
    expect(radio('GCash')).not.toBeChecked()
    expect(radio('BPI')).not.toBeChecked()
  })

  it('checks a lone account from the start, without calling onSelect', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([gcash])
    const onSelect = renderList()
    await screen.findByRole('group', { name: GROUP })
    expect(radio('GCash')).toBeChecked()
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('calls onSelect once with the id when a radio is clicked, and stays controlled', async () => {
    const onSelect = renderList()
    await screen.findByRole('group', { name: GROUP })
    await userEvent.click(radio('BPI'))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('a2')
    expect(radio('BPI')).not.toBeChecked()
  })

  it('calls onSelect once when the row text is clicked', async () => {
    const onSelect = renderList()
    await screen.findByRole('group', { name: GROUP })
    await userEvent.click(screen.getByText('BPI'))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('a2')
  })

  it('renders nothing when the venue lists no accounts', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([])
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentAccountList selectedId={null} onSelect={vi.fn()} />
      </QueryClientProvider>,
    )
    await vi.waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(container).toBeEmptyDOMElement()
  })

  it('shows a load error with a retry', async () => {
    vi.mocked(fetchPaymentAccounts).mockRejectedValue(new ApiError('Network down'))
    renderList()
    expect(await screen.findByText(/Network down/)).toBeInTheDocument()
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([bank])
    await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }))
    expect(await screen.findByRole('radio', { name: 'BPI' })).toBeInTheDocument()
  })
})

describe('PaymentAccountList: the open row', () => {
  it('shows only the checked row\'s details: number in a dl, name again, copy button; other rows stay a header', async () => {
    renderList({ selectedId: 'a1' })
    await screen.findByRole('group', { name: GROUP })
    const dt = screen.getByText('Account number', { selector: 'dt' })
    const dd = dt.nextElementSibling as HTMLElement
    expect(dd.tagName).toBe('DD')
    expect(dt.closest('dl')).not.toBeNull()
    expect(dd).toHaveTextContent('0917 000 0000')
    expect(within(dd).getByRole('button', { name: 'Copy the GCash number' })).toBeInTheDocument()
    const nameDt = screen.getByText('Account name', { selector: 'dt' })
    expect(nameDt.nextElementSibling).toHaveTextContent('Claudex Courts')
    // Header second line + the "Account name" dd.
    expect(screen.getAllByText('Claudex Courts')).toHaveLength(2)
    // BPI is closed: no number, no copy button.
    expect(screen.queryByText('1234-5678-90')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy the BPI number' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Account number', { selector: 'dt' })).toHaveLength(1)
  })

  it('follows selectedId when the parent changes it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ui = (id: string) => (
      <QueryClientProvider client={client}><PaymentAccountList selectedId={id} onSelect={vi.fn()} /></QueryClientProvider>
    )
    const { rerender } = render(ui('a1'))
    await screen.findByRole('group', { name: GROUP })
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    rerender(ui('a2'))
    expect(screen.getByText('1234-5678-90')).toBeInTheDocument()
    expect(screen.queryByText('0917 000 0000')).not.toBeInTheDocument()
    expect(radio('BPI')).toBeChecked()
  })

  it('leaves out "Account name" when the account has no name, and "Account number" when it has no number', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([{ ...bank, id: 'x1' }])
    renderList()
    await screen.findByRole('group', { name: GROUP })
    expect(screen.queryByText('Account name', { selector: 'dt' })).not.toBeInTheDocument()
    expect(screen.getByText('Account number', { selector: 'dt' })).toBeInTheDocument()
  })

  it('leaves out "Account number" when the account has no number', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([{ ...bank, id: 'x2', account_number: '' }])
    renderList()
    await screen.findByRole('group', { name: GROUP })
    expect(screen.queryByText('Account number', { selector: 'dt' })).not.toBeInTheDocument()
  })

  describe('the hint line', () => {
    const hintFor = async (a: Partial<PaymentAccount>) => {
      vi.mocked(fetchPaymentAccounts).mockResolvedValue([{ ...gcash, ...a }])
      renderList()
      await screen.findByRole('group', { name: GROUP })
    }
    it('QR and number: scan the QR or send to the number', async () => {
      await hintFor({})
      expect(screen.getByText('Scan the QR with your phone, or send to the number.')).toBeInTheDocument()
    })
    it('number but no QR: send to the number, no QR', async () => {
      await hintFor({ qr_path: null })
      expect(screen.getByText('Send to the number. This account has no QR.')).toBeInTheDocument()
    })
    it('QR but no number: scan the QR', async () => {
      await hintFor({ account_number: '' })
      expect(screen.getByText('Scan the QR with your phone.')).toBeInTheDocument()
    })
    it('neither: no hint', async () => {
      await hintFor({ account_number: '', qr_path: null })
      expect(screen.queryByText(/Scan the QR|Send to the number/)).not.toBeInTheDocument()
    })
  })
})

describe('PaymentAccountList: the QR code', () => {
  const lone = async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([gcash])
    renderList()
    await screen.findByRole('group', { name: GROUP })
  }

  it('is a plain img (no button or link around it) with a press-and-hold line, Download and Full size icon buttons', async () => {
    await lone()
    const img = screen.getByRole('img', { name: 'QR code for GCash' })
    expect(img).toHaveAttribute('src', `https://cdn.test/qr/${QR}`)
    expect(img.closest('button, a')).toBeNull()
    const hold = screen.getByText('Press and hold the QR to save it to Photos')
    expect(hold.tagName).toBe('P')
    expect(hold).toHaveClass('touch-only')
    const download = screen.getByRole('link', { name: 'Download the GCash QR code' })
    expect(download).toHaveAttribute('href', `https://cdn.test/qr/${QR}?download=GCash`)
    expect(download).toHaveClass('icon-btn')
    expect(download.textContent).toBe('')
    const full = screen.getByRole('button', { name: 'Show the GCash QR code full size' })
    expect(full).toHaveClass('icon-btn')
    expect(full.textContent).toBe('')
  })

  it('opens the full-size viewer from the Full size button', async () => {
    await lone()
    await userEvent.click(screen.getByRole('button', { name: 'Show the GCash QR code full size' }))
    expect(screen.getByRole('dialog', { name: 'GCash QR code' })).toBeInTheDocument()
  })

  it('shows an account without a QR as text only: no image, press-and-hold line, Download or Full size', async () => {
    renderList({ selectedId: 'a2' })
    await screen.findByRole('group', { name: GROUP })
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByText('Press and hold the QR to save it to Photos')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Download the BPI QR code/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /QR code full size/ })).not.toBeInTheDocument()
    expect(screen.getByText('1234-5678-90')).toBeInTheDocument()
  })

  it('hides a QR whose image fails to load, with its line and both buttons, and says there is no QR', async () => {
    await lone()
    fireEvent.error(screen.getByRole('img', { name: 'QR code for GCash' }))
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByText('Press and hold the QR to save it to Photos')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Download the GCash QR code' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show the GCash QR code full size' })).not.toBeInTheDocument()
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    expect(screen.getByText('Send to the number. This account has no QR.')).toBeInTheDocument()
  })
})

describe('PaymentAccountList: copying the number', () => {
  const lone = async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([gcash])
    renderList()
    await screen.findByRole('group', { name: GROUP })
    return screen.getByRole('button', { name: 'Copy the GCash number' })
  }

  it('is an icon-btn with an aria-hidden copy icon and no text', async () => {
    const button = await lone()
    expect(button).toHaveClass('icon-btn')
    expect(button).toHaveClass('btn-outline')
    expect(button.textContent).toBe('')
    expect(button.querySelector('.copy-icon')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
  })

  it('copies the number, then shows the check, an aria-hidden Copied tag beside the button and a status; 2 s later it resets', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const button = await lone()
    await act(async () => { fireEvent.click(button) })
    expect(writeText).toHaveBeenCalledWith('0917 000 0000')
    expect(statusWith('GCash number copied')).toBeDefined()
    expect(button.textContent).toBe('')
    expect(button.querySelector('.copy-icon-done')).toHaveAttribute('aria-hidden', 'true')
    expect(button.querySelector('.copy-icon')).toBeNull()
    const tag = screen.getByText('Copied')
    expect(tag).toHaveAttribute('aria-hidden', 'true')
    expect(button.contains(tag)).toBe(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(statusWith('GCash number copied')).toBeDefined()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(statusWith('GCash number copied')).toBeUndefined()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(button.querySelector('.copy-icon')).not.toBeNull()
  })

  it('on failure says so in the status and in a visible aria-hidden line, cleared after 3 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    writeText.mockRejectedValueOnce(new Error('denied'))
    const button = await lone()
    await act(async () => { fireEvent.click(button) })
    expect(statusWith("Couldn't copy. Select the number to copy it.")).toBeDefined()
    expect(screen.getByText("Couldn't copy. Select the number instead.")).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(button.querySelector('.copy-icon-done')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(2500) })
    expect(screen.queryByText("Couldn't copy. Select the number instead.")).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.queryByText("Couldn't copy. Select the number instead.")).not.toBeInTheDocument()
    expect(statusWith("Couldn't copy. Select the number to copy it.")).toBeUndefined()
  })

  it('without navigator.clipboard it fails the same way', async () => {
    const button = await lone()
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    fireEvent.click(button)
    await vi.waitFor(() => expect(statusWith("Couldn't copy. Select the number to copy it.")).toBeDefined())
  })
})
