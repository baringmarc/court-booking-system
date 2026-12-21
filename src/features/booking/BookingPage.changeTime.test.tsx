// T55.2: which card the booking page shows. An unpaid live hold: "Need to cancel?". Payment sent (proof or confirmed)
// before the start: "Need to change your time?". A started paid booking, a moved part (parent_reference_code), an
// ended or inactive booking: neither. Staff without a guest link keep the admin pointer. Times are 2030 (future) or
// 2020 (past), the real clock decides "now".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { fetchVenueSettings, type VenueSettings } from '../catalog/api'
import { fetchPaymentAccounts, fetchSocialLinks } from '../venue/api'
import { fetchGuestBooking, fetchOwnBooking, type BookingDetail } from './api'
import { BookingPage } from './BookingPage'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchGuestBooking: vi.fn(), fetchOwnBooking: vi.fn() }))
vi.mock('../catalog/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchVenueSettings: vi.fn() }))
vi.mock('../venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchPaymentAccounts: vi.fn(), fetchSocialLinks: vi.fn(),
}))

const REF = 'CB-7KQ2XD'
const settings = {
  name: 'Claudex Courts', timezone: 'Asia/Manila', currency: 'PHP', payment_instructions: 'Pay by GCash', cancel_cutoff_hours: 1,
  address: '123 Rizal Ave, Makati', maps_url: 'https://maps.app.goo.gl/AbC123', online_payments_enabled: true,
} as VenueSettings

const base: BookingDetail = {
  id: 'b1', reference_code: REF, court_id: 'c1', court_name: 'Pickleball 2', sport: 'pickleball',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T10:00:00.000Z',
  status: 'confirmed', total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null,
  expires_at: null, rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com', created_at: '2029-12-01T00:00:00.000Z',
  payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, user_id: null,
  parent_reference_code: null, continuations: [], changes: [], refund: null,
}
const hold = (): BookingDetail => ({ ...base, status: 'pending_payment', expires_at: new Date(Date.now() + 30 * 60_000).toISOString() })

function renderPage(b: BookingDetail, auth = authState('anon'), hash = '#token=secret-token') {
  vi.mocked(fetchGuestBooking).mockResolvedValue(b)
  vi.mocked(fetchOwnBooking).mockResolvedValue(b)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[{ pathname: `/booking/${REF}`, hash }]}>
          <Routes><Route path="/booking/:ref" element={<BookingPage />} /></Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const cancelHeading = () => screen.queryByRole('heading', { name: 'Need to cancel?' })
const changeHeading = () => screen.queryByRole('heading', { name: 'Need to change your time?' })

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([])
  vi.mocked(fetchSocialLinks).mockReset().mockResolvedValue([{ platform: 'messenger', url: 'https://m.me/claudexcourts' }])
  vi.mocked(fetchGuestBooking).mockReset()
  vi.mocked(fetchOwnBooking).mockReset()
})

describe('BookingPage: cancel card or change-time note (T55.2)', () => {
  it('an unpaid live hold shows Need to cancel? with the "until you send payment" line, and no note', async () => {
    renderPage(hold())
    expect(await screen.findByRole('heading', { name: 'Need to cancel?' })).toBeInTheDocument()
    expect(screen.getByText('You can cancel online until you send payment.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
  })

  it('a hold stays cancellable even after its slot has started (the RPC allows it)', async () => {
    renderPage({ ...hold(), slot_start: '2020-01-07T09:00:00.000Z', slot_end: '2099-01-07T10:00:00.000Z' })
    expect(await screen.findByRole('button', { name: 'Cancel booking' })).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
  })

  it.each(['payment_submitted', 'confirmed'] as const)('a %s booking before its start shows the note with the venue name and the Messenger link, no Cancel', async (status) => {
    renderPage({ ...base, status })
    expect(await screen.findByRole('heading', { name: 'Need to change your time?' })).toBeInTheDocument()
    expect(screen.getByText("Online cancellation isn't available once payment is sent. Contact Claudex Courts to move your booking to another time.")).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Message Claudex Courts on Messenger (opens in a new tab)' })).toHaveAttribute('href', 'https://m.me/claudexcourts')
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument()
    expect(cancelHeading()).not.toBeInTheDocument()
  })

  it('shows the note without a link when the venue has no Messenger or Facebook', async () => {
    vi.mocked(fetchSocialLinks).mockResolvedValue([])
    renderPage({ ...base, status: 'payment_submitted' })
    expect(await screen.findByRole('heading', { name: 'Need to change your time?' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Message Claudex Courts/ })).not.toBeInTheDocument()
  })

  it('a paid booking that has started (not yet ended) shows neither card', async () => {
    renderPage({ ...base, slot_start: '2020-01-07T09:00:00.000Z', slot_end: '2099-01-07T10:00:00.000Z' })
    expect(await screen.findByText('Pickleball 2', { exact: false })).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
    expect(cancelHeading()).not.toBeInTheDocument()
  })

  it('a moved part (it has a parent booking) shows no change-time note and no cancel', async () => {
    renderPage({ ...base, parent_reference_code: 'CB-OLD111' })
    expect(await screen.findByText('Pickleball 2', { exact: false })).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
    expect(cancelHeading()).not.toBeInTheDocument()
  })

  it('an ended booking and a cancelled booking show neither card', async () => {
    renderPage({ ...base, slot_start: '2020-01-07T09:00:00.000Z', slot_end: '2020-01-07T10:00:00.000Z' })
    expect(await screen.findByText('Pickleball 2', { exact: false })).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
    expect(cancelHeading()).not.toBeInTheDocument()
  })

  it('a cancelled booking shows neither card', async () => {
    renderPage({ ...base, status: 'cancelled', cancelled_at: '2029-12-02T00:00:00.000Z' })
    expect(await screen.findByText(/This booking was cancelled/)).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
    expect(cancelHeading()).not.toBeInTheDocument()
  })

  it('staff without a guest link keep the admin pointer and see neither card', async () => {
    renderPage(hold(), authState('admin'), '')
    expect(await screen.findByText(/Staff: cancel this booking from/)).toBeInTheDocument()
    expect(cancelHeading()).not.toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument()
  })

  it('staff without a guest link on a paid booking see the pointer, not the note', async () => {
    renderPage({ ...base, status: 'confirmed' }, authState('admin'), '')
    expect(await screen.findByText(/Staff: cancel this booking from/)).toBeInTheDocument()
    expect(changeHeading()).not.toBeInTheDocument()
  })
})
