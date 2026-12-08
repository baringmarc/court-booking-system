// T46.3: the full page. Confirming a cancel leaves the status alert in info style, focused and scrolled into view.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { fetchVenueSettings, type VenueSettings } from '../catalog/api'
import { fetchPaymentAccounts } from '../venue/api'
import { cancelBooking, fetchGuestBooking, fetchOwnBooking, type BookingDetail } from './api'
import { BookingPage } from './BookingPage'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchGuestBooking: vi.fn(),
  fetchOwnBooking: vi.fn(),
  cancelBooking: vi.fn(),
}))
vi.mock('../catalog/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchVenueSettings: vi.fn() }))
vi.mock('../venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPaymentAccounts: vi.fn() }))

const REF = 'CB-7KQ2XD'
const settings = {
  timezone: 'Asia/Manila', currency: 'PHP', payment_instructions: 'Pay by GCash', cancel_cutoff_hours: 1,
  address: '123 Rizal Ave, Makati', maps_url: 'https://maps.app.goo.gl/AbC123', online_payments_enabled: true,
} as VenueSettings

const pending: BookingDetail = {
  id: 'b1', reference_code: REF, court_id: 'c1', court_name: 'Pickleball 2', sport: 'pickleball',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T10:00:00.000Z',
  status: 'pending_payment', total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null,
  expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com', created_at: new Date().toISOString(),
  payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, user_id: null,
  parent_reference_code: null, continuations: [], changes: [], refund: null,
}
const cancelled: BookingDetail = { ...pending, status: 'cancelled', expires_at: null, cancelled_at: new Date().toISOString(), cancel_reason: 'Plans changed' }

const scroll = vi.fn()
beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([])
  vi.mocked(fetchGuestBooking).mockReset()
  vi.mocked(fetchOwnBooking).mockReset()
  vi.mocked(cancelBooking).mockReset().mockResolvedValue(undefined)
  scroll.mockReset()
  Element.prototype.scrollIntoView = scroll
})

function renderPage() {
  vi.mocked(fetchGuestBooking).mockResolvedValueOnce(pending).mockResolvedValue(cancelled)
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

describe('BookingPage cancel flow (T46.3)', () => {
  it('opening the confirmation focuses the reason field', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Cancel booking' }))
    expect(screen.getByLabelText('Reason (optional)')).toHaveFocus()
  })

  it('after a confirmed cancel the info alert is focused and scrolled into view', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Cancel booking' }))
    await user.type(screen.getByLabelText('Reason (optional)'), 'Plans changed')
    scroll.mockClear() // only the scroll after the cancel counts
    await user.click(screen.getByRole('button', { name: 'Yes, cancel booking' }))
    await screen.findByText('This booking was cancelled (Plans changed).')
    const alertEl = () => screen.getAllByRole('status').find((el) => /cancelled/i.test(el.textContent ?? ''))!
    expect(alertEl()).toHaveClass('alert-info')
    expect(alertEl()).not.toHaveClass('alert-error')
    await waitFor(() => expect(document.activeElement).toBe(alertEl()))
    expect(scroll).toHaveBeenCalled()
    expect(cancelBooking).toHaveBeenCalledTimes(1)
  })
})
