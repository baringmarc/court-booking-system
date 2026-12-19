// T47.1 (F2), T54.1: the save-link button stays outline; the copy buttons are icon buttons; primary actions keep the plain filled .btn.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { fetchVenueSettings, type VenueSettings } from '../catalog/api'
import { fetchPaymentAccounts, type PaymentAccount } from '../venue/api'
import { fetchGuestBooking, fetchOwnBooking, type BookingDetail } from './api'
import { BookingPage } from './BookingPage'
import { CopyChip } from './CopyChip'
import { PayOnline } from './PayOnline'
import { PaymentAccountList } from './PaymentAccountList'
import { SelectionBar } from './SelectionBar'

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchGuestBooking: vi.fn(), fetchOwnBooking: vi.fn() }))
vi.mock('../catalog/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchVenueSettings: vi.fn() }))
vi.mock('../venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPaymentAccounts: vi.fn() }))

const REF = 'CB-7KQ2XD'
const settings = {
  timezone: 'Asia/Manila', currency: 'PHP', payment_instructions: '**GCash**: 0917 000 0000', cancel_cutoff_hours: 1,
  address: '123 Rizal Ave, Makati', maps_url: 'https://maps.app.goo.gl/AbC123', online_payments_enabled: true,
} as VenueSettings
const gcash: PaymentAccount = { id: 'a1', label: 'GCash', account_name: 'Claudex Courts', account_number: '0917 000 0000', qr_path: null, position: 0 }
const booking = {
  id: 'b1', reference_code: REF, court_id: 'c1', court_name: 'Pickleball 2', sport: 'pickleball',
  slot_start: '2030-01-07T09:00:00.000Z', slot_end: '2030-01-07T10:00:00.000Z',
  status: 'pending_payment', total_amount: 900, booking_fee: 0, amount_due: 900, waiver_text: null, waiver_accepted_at: null,
  expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com', created_at: new Date().toISOString(),
  payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, user_id: null,
  parent_reference_code: null, continuations: [], changes: [], refund: null,
} as BookingDetail

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchPaymentAccounts).mockReset().mockResolvedValue([gcash])
  vi.mocked(fetchGuestBooking).mockReset().mockResolvedValue(booking)
  vi.mocked(fetchOwnBooking).mockReset()
})

describe('secondary buttons are outline (T47.1)', () => {
  it('CopyChip button is a round icon-btn, no longer a btn-outline (T54.1)', () => {
    render(<CopyChip label="amount" value="900" text="₱900" />)
    const b = screen.getByRole('button', { name: 'Copy amount' })
    expect(b).toHaveClass('icon-btn')
    expect(b).toHaveClass('btn-outline')
  })

  it('SaveLinkCard "Copy link" is btn-outline', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={authState('anon')}>
          <MemoryRouter initialEntries={[{ pathname: `/booking/${REF}`, hash: '#token=secret-token' }]}>
            <Routes><Route path="/booking/:ref" element={<BookingPage />} /></Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('button', { name: 'Copy link' })).toHaveClass('btn', 'btn-small', 'btn-outline')
  })

  it('the payment account copy button is an icon-btn too (T54.1)', async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaymentAccountList selectedId={null} onSelect={vi.fn()} /></QueryClientProvider>)
    const group = await screen.findByRole('group', { name: "Choose how you'll pay" })
    const b = within(group).getByRole('button', { name: 'Copy the GCash number' })
    expect(b).toHaveClass('icon-btn')
    expect(b).toHaveClass('btn-outline')
  })
})

describe('primary actions stay plain filled buttons (T47.1)', () => {
  it('"Pay online with PayMongo" is a plain btn', () => {
    render(<PayOnline state="idle" error={null} onPay={vi.fn()} />)
    const b = screen.getByRole('button', { name: 'Pay online with PayMongo' })
    expect(b).toHaveClass('btn')
    expect(b).not.toHaveClass('btn-outline')
    expect(b).not.toHaveClass('btn-ghost')
  })

  it('selection bar "Continue" is a plain btn', () => {
    const run = { courtId: 'A', start: '2030-01-07T02:00:00.000Z', end: '2030-01-07T04:00:00.000Z', slots: 2, total: 1000, promoLabels: [] }
    render(<SelectionBar summary={{ runs: [run], courtCount: 1, total: 1000, promoLabels: [] }} courtName={() => 'Badminton 1'} date="2030-01-07"
      timeZone="Asia/Manila" currency="PHP" fee={0} onRemoveRun={vi.fn()} onClear={vi.fn()} onContinue={vi.fn()} />)
    const b = screen.getByRole('button', { name: 'Continue' })
    expect(b).toHaveClass('btn')
    expect(b).not.toHaveClass('btn-outline')
    expect(b).not.toHaveClass('btn-ghost')
  })
})
