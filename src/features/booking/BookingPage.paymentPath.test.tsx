// T27.4, T54.1: one payment path on the booking page. Checking an account radio sets "Paid with"; changing the select by hand
// checks the matching radio; a single account is chosen from the start. Same setup as BookingPage.status.test.tsx.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { fetchVenueSettings, type VenueSettings } from '../catalog/api'
import { fetchPaymentAccounts, type PaymentAccount } from '../venue/api'
import { fetchGuestBooking, fetchOwnBooking, type BookingDetail } from './api'
import { BookingPage } from './BookingPage'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchGuestBooking: vi.fn(),
  fetchOwnBooking: vi.fn(),
}))
vi.mock('../catalog/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchVenueSettings: vi.fn() }))
vi.mock('../venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPaymentAccounts: vi.fn(),
  qrImageUrl: (path: string) => `https://cdn.test/qr/${path}`,
  qrDownloadUrl: (path: string, label: string) => `https://cdn.test/qr/${path}?download=${label}`,
}))

const REF = 'CB-7KQ2XD'
const settings = {
  timezone: 'Asia/Manila', currency: 'PHP', payment_instructions: '', cancel_cutoff_hours: 1,
  address: '123 Rizal Ave, Makati', maps_url: 'https://maps.app.goo.gl/AbC123', online_payments_enabled: true,
} as VenueSettings
const gcash: PaymentAccount = { id: 'a1', label: 'GCash', account_name: 'Claudex Courts', account_number: '0917 000 0000', qr_path: 'q1.png', position: 0 }
const bank: PaymentAccount = { id: 'a2', label: 'BPI', account_name: 'Claudex Bank Name', account_number: '1234-5678-90', qr_path: null, position: 1 }

const booking: BookingDetail = {
  id: 'b1', reference_code: REF, court_id: 'c1', court_name: 'Pickleball 2', sport: 'pickleball',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T10:00:00.000Z',
  status: 'pending_payment', total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null,
  expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com', created_at: new Date().toISOString(),
  payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, user_id: null,
  parent_reference_code: null, continuations: [], changes: [], refund: null,
}

function renderPage() {
  vi.mocked(fetchGuestBooking).mockResolvedValue(booking)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={authState('anon')}>
        <MemoryRouter initialEntries={[{ pathname: `/booking/${REF}`, hash: '#token=secret-token' }]}>
          <Routes><Route path="/booking/:ref" element={<BookingPage />} /></Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}
const GROUP = "Choose how you'll pay"
const radio = (name: string) => screen.getByRole('radio', { name })

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([gcash, bank])
  vi.mocked(fetchGuestBooking).mockReset()
  vi.mocked(fetchOwnBooking).mockReset()
})

describe('BookingPage: one payment path (T27.4, T54.1)', () => {
  it('with 2 accounts, starts with nothing chosen: radios only, "Paid with" on Choose…', async () => {
    renderPage()
    await screen.findByRole('group', { name: GROUP })
    const select = await screen.findByLabelText('Paid with')
    expect(select).toHaveValue('')
    expect(radio('GCash')).not.toBeChecked()
    expect(radio('BPI')).not.toBeChecked()
    expect(screen.queryByRole('button', { name: /^Pay with / })).not.toBeInTheDocument()
    expect(screen.queryByText('0917 000 0000')).not.toBeInTheDocument()
    expect(screen.queryByText('1234-5678-90')).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'QR code for GCash' })).not.toBeInTheDocument()
  })

  it('checking a radio sets "Paid with" and opens only that row', async () => {
    renderPage()
    await screen.findByRole('group', { name: GROUP })
    const select = await screen.findByLabelText('Paid with')
    await userEvent.click(radio('GCash'))
    expect(select).toHaveValue('account:a1')
    expect(radio('GCash')).toBeChecked()
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'QR code for GCash' })).toBeInTheDocument()
    expect(screen.queryByText('1234-5678-90')).not.toBeInTheDocument()
  })

  it('checking another radio moves the select and the open row to it', async () => {
    renderPage()
    await screen.findByRole('group', { name: GROUP })
    const select = await screen.findByLabelText('Paid with')
    await userEvent.click(radio('GCash'))
    await userEvent.click(radio('BPI'))
    expect(select).toHaveValue('account:a2')
    expect(radio('BPI')).toBeChecked()
    expect(radio('GCash')).not.toBeChecked()
    expect(screen.getByText('1234-5678-90')).toBeInTheDocument()
    expect(screen.queryByText('0917 000 0000')).not.toBeInTheDocument()
  })

  it('changing the select by hand still works and the checked radio follows it', async () => {
    renderPage()
    await screen.findByRole('group', { name: GROUP })
    const select = await screen.findByLabelText('Paid with')
    await userEvent.click(radio('GCash'))
    await userEvent.selectOptions(select, 'BPI')
    expect(select).toHaveValue('account:a2')
    expect(radio('BPI')).toBeChecked()
    expect(radio('GCash')).not.toBeChecked()
    expect(screen.getByText('1234-5678-90')).toBeInTheDocument()
    expect(screen.queryByText('0917 000 0000')).not.toBeInTheDocument()
  })

  it('picking an account in the select first also checks its radio and opens its row', async () => {
    renderPage()
    await screen.findByRole('group', { name: GROUP })
    await userEvent.selectOptions(await screen.findByLabelText('Paid with'), 'GCash')
    expect(radio('GCash')).toBeChecked()
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    expect(screen.queryByText('1234-5678-90')).not.toBeInTheDocument()
  })

  it('with one account, it is checked and open from the start and the select is preselected', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([gcash])
    renderPage()
    await screen.findByRole('group', { name: GROUP })
    const select = await screen.findByLabelText('Paid with')
    expect(select).toHaveValue('account:a1')
    expect(radio('GCash')).toBeChecked()
    expect(screen.getByText('0917 000 0000')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'QR code for GCash' })).toBeInTheDocument()
  })

  it('with no accounts, shows no radio group and preselects nothing', async () => {
    vi.mocked(fetchPaymentAccounts).mockResolvedValue([])
    renderPage()
    const select = await screen.findByLabelText('Paid with')
    expect(select).toHaveValue('')
    expect(screen.queryByRole('group', { name: GROUP })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('the pay card has no payment note, no Copy reference and no reference number field', async () => {
    renderPage()
    const pay = await screen.findByRole('region', { name: 'Your courts are held' })
    expect(pay).not.toHaveTextContent('as the payment note')
    expect(within(pay).queryByText('Payment note')).not.toBeInTheDocument()
    expect(within(pay).queryByRole('button', { name: 'Copy reference' })).not.toBeInTheDocument()
    await screen.findByLabelText('Paid with')
    expect(screen.queryByLabelText(/Reference number/)).not.toBeInTheDocument()
  })
})
