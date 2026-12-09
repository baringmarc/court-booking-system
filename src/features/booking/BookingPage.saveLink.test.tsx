// T47.2 (F3, F11): the save-link bar is neutral (not the rose pending tint) and is left out of a dead booking
// (cancelled, or a hold past expires_at, per displayStatus). Same rendering setup as BookingPage.status.test.tsx.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { fetchVenueSettings, type VenueSettings } from '../catalog/api'
import { fetchPaymentAccounts } from '../venue/api'
import css from '../../index.css?raw'
import { fetchGuestBooking, fetchOwnBooking, type BookingDetail, type PaymentAttempt } from './api'
import { BookingPage } from './BookingPage'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchGuestBooking: vi.fn(),
  fetchOwnBooking: vi.fn(),
}))
vi.mock('../catalog/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchVenueSettings: vi.fn() }))
vi.mock('../venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPaymentAccounts: vi.fn() }))

const REF = 'CB-7KQ2XD'
const settings = {
  timezone: 'Asia/Manila', currency: 'PHP', payment_instructions: '**GCash**: 0917 000 0000', cancel_cutoff_hours: 1,
  address: '123 Rizal Ave, Makati', maps_url: 'https://maps.app.goo.gl/AbC123', online_payments_enabled: true,
} as VenueSettings

const proof = (overrides: Partial<PaymentAttempt> = {}): PaymentAttempt => ({
  id: 'p1', method: 'gcash', amount: 900, reference_number: '123456', submitted_at: '2030-01-06T23:30:00.000Z',
  review_status: 'pending', reviewed_at: null, review_note: null, ...overrides,
})

function booking(overrides: Partial<BookingDetail> = {}): BookingDetail {
  return {
    id: 'b1', reference_code: REF, court_id: 'c1', court_name: 'Pickleball 2', sport: 'pickleball',
    slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T10:00:00.000Z',
    status: 'pending_payment', total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com', created_at: new Date().toISOString(),
    payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, user_id: null,
    parent_reference_code: null, continuations: [], changes: [], refund: null,
    ...overrides,
  }
}

function renderPage(b: BookingDetail) {
  vi.mocked(fetchGuestBooking).mockResolvedValue(b)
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

const saveHeading = () => screen.queryByRole('heading', { name: 'Save this link' })

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([])
  vi.mocked(fetchGuestBooking).mockReset()
  vi.mocked(fetchOwnBooking).mockReset()
})

describe('T47.2: save-link bar colour', () => {
  it('.save-link-bar is neutral: its rule does not use --pending-bg', () => {
    const rule = css.match(/\.save-link-bar\s*{([^}]*)}/)
    expect(rule, '.save-link-bar rule').not.toBeNull()
    expect(rule![1]).toMatch(/background:/)
    expect(rule![1]).not.toContain('--pending-bg')
  })
})

describe('T47.2: save-link bar only on a live booking', () => {
  it.each([
    ['pending_payment (hold still running)', {}],
    ['payment_submitted', { status: 'payment_submitted', expires_at: null, payments: [proof()] }],
    ['confirmed', { status: 'confirmed', expires_at: null, payments: [proof({ review_status: 'approved' })] }],
  ] as const)('is shown for %s', async (_label, overrides) => {
    renderPage(booking(overrides as Partial<BookingDetail>))
    expect(await screen.findByRole('heading', { name: 'Save this link' })).toBeInTheDocument()
    expect(screen.getByLabelText('Private booking link')).toBeInTheDocument()
  })

  it('is absent for a cancelled booking', async () => {
    renderPage(booking({ status: 'cancelled', expires_at: null, cancel_reason: 'Rain' }))
    expect(await screen.findByText(/This booking was cancelled/)).toBeInTheDocument()
    expect(saveHeading()).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Private booking link')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument()
  })

  it('is absent for a hold past expires_at (displayStatus expired)', async () => {
    renderPage(booking({ expires_at: new Date(Date.now() - 60_000).toISOString() }))
    expect(await screen.findByText(/expired before payment/)).toBeInTheDocument()
    expect(saveHeading()).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Private booking link')).not.toBeInTheDocument()
  })
})
