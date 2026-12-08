// T11.13: checkout shows the court price (the server's slot prices), Plotline's booking fee (platform_pricing,
// through usePlatformFee) and the total, all from the server. The api.ts functions are mocked; hooks, React Query
// and the router are real.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../catalog/api'
import { fetchInfoSections } from '../venue/api'
import { fetchAvailability, fetchPlatformFee, fetchPublicExtras, type Slot } from './api'
import { CheckoutPage } from './CheckoutPage'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchPublicSchedule: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('../venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchInfoSections: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAvailability: vi.fn(),
  fetchPlatformFee: vi.fn(),
  fetchPublicExtras: vi.fn(),
  createBooking: vi.fn(),
}))

const COURT = '0c0c0c0c-0000-4000-8000-000000000001'
const court = { id: COURT, name: 'Pickleball 1', sport: 'pickleball', description: null, is_active: true, court_photos: [] }
const settings = { timezone: 'Asia/Manila', currency: 'PHP', payment_hold_minutes: 30, booking_window_days: 30 } as VenueSettings
const allDay: PublicSchedulePeriod[] = [{ court_id: COURT, operating_date: '2030-01-07', period_start: '2030-01-06T22:00:00.000Z', period_end: '2030-01-07T16:00:00.000Z', booking_start: '2030-01-07', booking_end: '2030-02-06' }]

const slot = (start: string, end: string, price: number): Slot => ({
  court_id: COURT, slot_start: start, slot_end: end, price, status: 'free', booker_first_name: null, open_play_session_id: null, block_key: null,
})

// 7 AM and 8 AM in Manila are 11 PM and midnight UTC the day before; the two hours are priced differently.
const MORNING = [
  slot('2030-01-06T23:00:00.000Z', '2030-01-07T00:00:00.000Z', 350),
  slot('2030-01-07T00:00:00.000Z', '2030-01-07T01:00:00.000Z', 400),
]
// 10 PM and 11 PM in Manila (2 PM and 3 PM UTC).
const NIGHT = [
  slot('2030-01-07T14:00:00.000Z', '2030-01-07T15:00:00.000Z', 500),
  slot('2030-01-07T15:00:00.000Z', '2030-01-07T16:00:00.000Z', 500),
]

function renderCheckout(start: string, slots: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const search = new URLSearchParams({ court: COURT, start, slots: String(slots) }).toString()
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={authState('anon')}>
        <MemoryRouter initialEntries={[`/book/checkout?${search}`]}>
          <Routes>
            <Route path="/book/checkout" element={<CheckoutPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

/** The value shown next to a label in the booking facts (the label and its value share a row). */
async function amountFor(label: string) {
  const term = await screen.findByText(label, { exact: true })
  return term.parentElement?.textContent?.replace(label, '').trim()
}

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchCourts).mockReset().mockResolvedValue([court as unknown as CourtWithPhotos])
  vi.mocked(fetchPublicSchedule).mockReset().mockResolvedValue(allDay)
  vi.mocked(fetchInfoSections).mockReset().mockResolvedValue([])
  vi.mocked(fetchAvailability).mockReset().mockResolvedValue([...MORNING, ...NIGHT])
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  vi.mocked(fetchPublicExtras).mockReset().mockResolvedValue([])
})

describe('CheckoutPage: court price, booking fee and total (T11.13)', () => {
  it('shows the court price as the sum of the server slot prices, the booking fee and the total (early morning)', async () => {
    renderCheckout(MORNING[0].slot_start, 2)
    expect(await amountFor('Court price')).toBe('₱750')
    expect(await amountFor('Booking fee')).toBe('₱10')
    expect(await amountFor('Total')).toBe('₱760')
    expect(fetchPlatformFee).toHaveBeenCalled()
  })

  it('adds a fee with centavos to a late-night run', async () => {
    vi.mocked(fetchPlatformFee).mockResolvedValue(10.5)
    renderCheckout(NIGHT[0].slot_start, 2)
    expect(await amountFor('Court price')).toBe('₱1,000')
    expect(await amountFor('Booking fee')).toBe('₱10.50')
    expect(await amountFor('Total')).toBe('₱1,010.50')
  })

  it('has no booking fee row when the fee is 0, and the total is the court price', async () => {
    vi.mocked(fetchPlatformFee).mockResolvedValue(0)
    renderCheckout(MORNING[0].slot_start, 1)
    expect(await amountFor('Total')).toBe('₱350')
    expect(await amountFor('Court price')).toBe('₱350')
    expect(screen.queryByText('Booking fee')).not.toBeInTheDocument()
  })

  it('never shows a total without the fee while the fee cannot be loaded', async () => {
    vi.mocked(fetchPlatformFee).mockRejectedValue(new Error('Network down'))
    renderCheckout(MORNING[0].slot_start, 2)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('Total')).not.toBeInTheDocument()
  })
})

describe('CheckoutPage: promo row (T19.3)', () => {
  it('shows the promo label and the promo total when the run has a promo (early morning)', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue([
      { ...slot('2030-01-06T23:00:00.000Z', '2030-01-07T00:00:00.000Z', 250), promo_label: 'Early bird' },
      { ...slot('2030-01-07T00:00:00.000Z', '2030-01-07T01:00:00.000Z', 250), promo_label: 'Early bird' },
    ])
    renderCheckout(MORNING[0].slot_start, 2)
    expect(await amountFor('Promo')).toBe('Early bird')
    expect(await amountFor('Court price')).toBe('₱500')
    expect(await amountFor('Total')).toBe('₱510')
  })

  it('lists each distinct label once, joined with a comma (late night)', async () => {
    vi.mocked(fetchAvailability).mockResolvedValue([
      { ...slot(NIGHT[0].slot_start, NIGHT[0].slot_end, 300), promo_label: 'Night owl' },
      { ...slot(NIGHT[1].slot_start, NIGHT[1].slot_end, 400), promo_label: 'Last call' },
    ])
    renderCheckout(NIGHT[0].slot_start, 2)
    expect(await amountFor('Promo')).toBe('Night owl, Last call')
    expect(await amountFor('Court price')).toBe('₱700')
  })

  it('has no Promo row when the run has no promo', async () => {
    renderCheckout(MORNING[0].slot_start, 2)
    expect(await amountFor('Court price')).toBe('₱750')
    expect(screen.queryByText('Promo', { exact: true })).not.toBeInTheDocument()
  })
})


describe('CheckoutPage: the payment-methods line (T46.6)', () => {
  it('online payments off: the hold line says "with GCash, Maya or a bank transfer"', async () => {
    vi.mocked(fetchVenueSettings).mockResolvedValue({ ...settings, online_payments_enabled: false } as VenueSettings)
    renderCheckout(MORNING[0].slot_start, 2)
    expect(await screen.findByText('After you reserve, we hold these times for 30 minutes while you pay with GCash, Maya or a bank transfer.')).toBeInTheDocument()
  })

  it('online payments on: the hold line says "online with a card, GCash or Maya, or by bank transfer"', async () => {
    vi.mocked(fetchVenueSettings).mockResolvedValue({ ...settings, online_payments_enabled: true } as VenueSettings)
    renderCheckout(NIGHT[0].slot_start, 2)
    expect(await screen.findByText('After you reserve, we hold these times for 30 minutes while you pay online with a card, GCash or Maya, or by bank transfer.')).toBeInTheDocument()
  })
})
