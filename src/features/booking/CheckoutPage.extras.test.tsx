// T37.3: extras at checkout (SPEC §5 rule 11). The section lists the venue's active extras that apply to a court of the
// checkout, with a stepper each; the facts get an "Extras" row between Court price and Booking fee; the chosen extras go
// to createBooking / createBookingGroup. Display only: the server prices the booking. The api.ts functions are mocked;
// hooks, React Query and the router are real. Times are Manila (10 PM is 2 PM UTC).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { ApiError } from '../../lib/queryClient'
import type { Tables } from '../../lib/database.types'
import { AuthContext } from '../auth/AuthContext'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../catalog/api'
import { fetchInfoSections } from '../venue/api'
import { createBooking, createBookingGroup, fetchAvailability, fetchPlatformFee, fetchPublicExtras, type Slot } from './api'
import { toRunsSearch, type CheckoutRun } from './checkoutParams'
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
  createBookingGroup: vi.fn(),
}))

const ONE = '0c0c0c0c-0000-4000-8000-000000000001' // Court One, badminton
const TWO = '0c0c0c0c-0000-4000-8000-000000000002' // Court Two, pickleball
const mkCourt = (id: string, name: string, sport: string) => ({ id, name, sport, description: null, is_active: true, court_photos: [] }) as unknown as CourtWithPhotos
const COURTS = [mkCourt(ONE, 'Court One', 'badminton'), mkCourt(TWO, 'Court Two', 'pickleball')]
const settings = { timezone: 'Asia/Manila', currency: 'PHP', payment_hold_minutes: 30, booking_window_days: 30 } as VenueSettings
const day = (court_id: string): PublicSchedulePeriod => ({
  court_id, operating_date: '2030-01-07', period_start: '2030-01-06T22:00:00.000Z', period_end: '2030-01-07T16:00:00.000Z',
  booking_start: '2030-01-07', booking_end: '2030-02-06',
})

/** Manila hour `h` (0-24) on 2030-01-07 as an ISO instant. */
const at = (h: number) => new Date(Date.parse('2030-01-07T00:00:00+08:00') + h * 3_600_000).toISOString()
const slot = (court_id: string, h: number, price: number): Slot => ({
  court_id, slot_start: at(h), slot_end: at(h + 1), price, status: 'free', booker_first_name: null, open_play_session_id: null, block_key: null,
})
// Both courts: every hour from 3 PM to 8 PM (15..19) at ₱100.
const availability = (): Slot[] => [15, 16, 17, 18, 19].flatMap((h) => [slot(ONE, h, 100), slot(TWO, h, 100)])
const run = (courtId: string, h: number, slots: number): CheckoutRun => ({ courtId, start: at(h), slots })

type VenueExtra = Tables<'venue_extras'>
const mkExtra = (id: string, name: string, price: number, price_unit: 'per_hour' | 'per_booking', stock: number | null, sports: VenueExtra['sports'], sort_order = 0): VenueExtra => ({
  id, name, price, price_unit, stock, sports, active: true, sort_order, venue_id: 'v1', created_at: '2030-01-01T00:00:00Z',
})
const PADDLE = mkExtra('e1', 'Paddle', 50, 'per_hour', null, ['pickleball'], 0)
const BALLS = mkExtra('e2', 'Balls', 80, 'per_booking', 3, null, 1)
const SHUTTLES = mkExtra('e3', 'Shuttles', 20, 'per_hour', 10, ['badminton'], 2)
const RACKET = mkExtra('e4', 'Racket', 30, 'per_hour', null, ['tennis'], 3)

function renderCheckout(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={authState('anon')}>
        <MemoryRouter initialEntries={[`/book/checkout?${search}`]}>
          <Routes>
            <Route path="/book/checkout" element={<CheckoutPage />} />
            <Route path="/booking/:reference" element={<p>Booking page</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

/** Court Two (pickleball), 3 PM-5 PM: two hours at ₱100. */
const single = (extra = '') => renderCheckout(`court=${TWO}&start=${encodeURIComponent(at(15))}&slots=2${extra}`)
const HEADING = 'Add extras (optional)'

async function amountFor(label: string) {
  const term = await screen.findByText(label, { exact: true })
  return term.parentElement?.textContent?.replace(label, '').trim()
}
const factLabels = () => Array.from(document.querySelectorAll('dl.facts dt')).map((dt) => dt.textContent)
const itemOf = (name: string) => {
  const found = screen.getAllByRole('listitem').find((li) => li.textContent?.includes(name) && within(li).queryByRole('button', { name: `Increase ${name}` }))
  if (!found) throw new Error(`No extra list item for ${name}`)
  return found
}
const quantity = (name: string) => screen.getByLabelText(`${name} quantity`).textContent
const up = async (name: string, times = 1) => {
  for (let i = 0; i < times; i++) await userEvent.click(screen.getByRole('button', { name: `Increase ${name}` }))
}
async function reserve() {
  await userEvent.type(await screen.findByLabelText('Name'), 'Gina Guest')
  await userEvent.type(screen.getByLabelText('Email'), 'gina@example.com')
  await userEvent.type(screen.getByLabelText('Mobile number'), '09171234567')
  await userEvent.click(screen.getByRole('button', { name: 'Reserve and continue to payment' }))
}

beforeEach(() => {
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
  vi.mocked(fetchCourts).mockReset().mockResolvedValue(COURTS)
  vi.mocked(fetchPublicSchedule).mockReset().mockResolvedValue([day(ONE), day(TWO)])
  vi.mocked(fetchInfoSections).mockReset().mockResolvedValue([])
  vi.mocked(fetchAvailability).mockReset().mockImplementation(async () => availability())
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
  vi.mocked(fetchPublicExtras).mockReset().mockResolvedValue([PADDLE, BALLS, SHUTTLES, RACKET])
  vi.mocked(createBooking).mockReset().mockResolvedValue({ id: 'b0', referenceCode: 'CB-SINGLE', guestToken: 'tok' })
  vi.mocked(createBookingGroup).mockReset().mockResolvedValue({
    groupId: 'g1', bookings: [{ id: 'b1', referenceCode: 'CB-LEAD01', courtId: TWO }, { id: 'b2', referenceCode: 'CB-PART02', courtId: ONE }], guestToken: 'tok',
  })
})

describe('extras section on a single booking', () => {
  it('is hidden when the venue has no active extras', async () => {
    vi.mocked(fetchPublicExtras).mockResolvedValue([])
    single()
    expect(await amountFor('Total')).toBe('₱210')
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument()
  })

  it('is hidden when the only extras are for another sport', async () => {
    vi.mocked(fetchPublicExtras).mockResolvedValue([SHUTTLES, RACKET])
    single()
    expect(await amountFor('Total')).toBe('₱210')
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument()
  })

  it('is hidden, and checkout still works, when the extras query fails', async () => {
    vi.mocked(fetchPublicExtras).mockRejectedValue(new Error('boom'))
    single()
    expect(await amountFor('Total')).toBe('₱210')
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument()
    await reserve()
    expect(createBooking).toHaveBeenCalledTimes(1)
  })

  it('lists the extras that apply (sports null or including the court sport), each with name and price with unit', async () => {
    single()
    expect(await screen.findByRole('heading', { level: 2, name: HEADING })).toBeInTheDocument()
    expect(itemOf('Paddle')).toHaveTextContent('₱50 / hour')
    expect(itemOf('Balls')).toHaveTextContent('₱80 each')
    expect(screen.queryByRole('button', { name: 'Increase Shuttles' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Increase Racket' })).not.toBeInTheDocument()
  })

  it('starts every quantity at 0, with no Extras row, and Decrease disabled', async () => {
    single()
    await screen.findByRole('heading', { name: HEADING })
    expect(quantity('Paddle')).toBe('0')
    expect(quantity('Balls')).toBe('0')
    expect(screen.getByRole('button', { name: 'Decrease Paddle' })).toBeDisabled()
    expect(factLabels()).not.toContain('Extras')
    expect(factLabels()).toEqual(['Sport', 'Date', 'Time', 'Court price', 'Booking fee', 'Total'])
  })

  it('shows an Extras row between Court price and Booking fee; per-hour = price x quantity x hours, per-booking = price x quantity; Total adds it', async () => {
    single()
    await screen.findByRole('heading', { name: HEADING })
    await up('Paddle', 2) // 50 x 2 x 2 hours = 200
    expect(quantity('Paddle')).toBe('2')
    expect(await amountFor('Extras')).toBe('₱200')
    await up('Balls') // 80 x 1
    expect(await amountFor('Extras')).toBe('₱280')
    expect(await amountFor('Court price')).toBe('₱200')
    expect(await amountFor('Total')).toBe('₱490') // 200 + 280 + 10
    expect(factLabels()).toEqual(['Sport', 'Date', 'Time', 'Court price', 'Extras', 'Booking fee', 'Total'])
    expect(screen.queryByText(/Per-hour extras are charged for the hours played/)).not.toBeInTheDocument()
  })

  it('a per-booking extra ignores the hours, and Decrease back to 0 removes the Extras row', async () => {
    single()
    await screen.findByRole('heading', { name: HEADING })
    await up('Balls', 2)
    expect(await amountFor('Extras')).toBe('₱160')
    await userEvent.click(screen.getByRole('button', { name: 'Decrease Balls' }))
    await userEvent.click(screen.getByRole('button', { name: 'Decrease Balls' }))
    expect(quantity('Balls')).toBe('0')
    expect(factLabels()).not.toContain('Extras')
    expect(await amountFor('Total')).toBe('₱210')
  })

  it('caps the quantity at the stock: Increase is disabled at the stock', async () => {
    single()
    await screen.findByRole('heading', { name: HEADING })
    await up('Balls', 3)
    expect(quantity('Balls')).toBe('3')
    expect(screen.getByRole('button', { name: 'Increase Balls' })).toBeDisabled()
  })

  it('caps the quantity at 20 when there is no stock limit, and when the stock is above 20', async () => {
    vi.mocked(fetchPublicExtras).mockResolvedValue([PADDLE, mkExtra('e5', 'Towel', 10, 'per_booking', 50, null, 1)])
    single()
    await screen.findByRole('heading', { name: HEADING })
    await up('Paddle', 21)
    expect(quantity('Paddle')).toBe('20')
    expect(screen.getByRole('button', { name: 'Increase Paddle' })).toBeDisabled()
    await up('Towel', 20)
    expect(quantity('Towel')).toBe('20')
    expect(screen.getByRole('button', { name: 'Increase Towel' })).toBeDisabled()
  })

  it('submits the chosen extras (quantity > 0) with the booking', async () => {
    single()
    await screen.findByRole('heading', { name: HEADING })
    await up('Paddle', 2)
    await reserve()
    expect(createBooking).toHaveBeenCalledTimes(1)
    const input = vi.mocked(createBooking).mock.calls[0][0]
    expect(input.extras).toEqual([{ extraId: 'e1', quantity: 2 }])
    expect(input).toMatchObject({ courtId: TWO, start: at(15), slots: 2 })
  })

  it('submits no extras when none is chosen', async () => {
    single()
    await screen.findByRole('heading', { name: HEADING })
    await reserve()
    expect(vi.mocked(createBooking).mock.calls[0][0].extras ?? []).toEqual([])
  })

  it('a "Same time next week" checkout starts with no extras chosen', async () => {
    single('&rebook=CB-7KQ2XD')
    await screen.findByRole('heading', { name: HEADING })
    expect(quantity('Paddle')).toBe('0')
    expect(factLabels()).not.toContain('Extras')
  })

  it('extra_unavailable keeps the choices and shows the message with how to go on, without a Pick another time link', async () => {
    vi.mocked(createBooking).mockRejectedValue(new ApiError('Sorry, Paddle is fully booked at that time.', 'P0001', 'extra_unavailable'))
    single()
    await screen.findByRole('heading', { name: HEADING })
    await up('Paddle', 2)
    await reserve()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Sorry, Paddle is fully booked at that time. Remove it or pick another time.')
    expect(within(alert).queryByRole('link', { name: 'Pick another time' })).not.toBeInTheDocument()
    expect(quantity('Paddle')).toBe('2')
    expect(await amountFor('Extras')).toBe('₱200')
    // The user removes it and resubmits.
    await userEvent.click(screen.getByRole('button', { name: 'Decrease Paddle' }))
    await userEvent.click(screen.getByRole('button', { name: 'Decrease Paddle' }))
    vi.mocked(createBooking).mockResolvedValue({ id: 'b0', referenceCode: 'CB-SINGLE', guestToken: 'tok' })
    await userEvent.click(screen.getByRole('button', { name: 'Reserve and continue to payment' }))
    expect(createBooking).toHaveBeenCalledTimes(2)
    expect(vi.mocked(createBooking).mock.calls[1][0].extras ?? []).toEqual([])
  })
})

describe('extras section in a group checkout', () => {
  // Court One badminton 3-5 PM (2 hours) + Court Two pickleball 3-4 PM: the hours covered are 3-5 PM, 2 hours (overlap counted once).
  const OVERLAP = toRunsSearch([run(ONE, 15, 2), run(TWO, 15, 1)])
  // 3-4 PM on one court and 6-7 PM on the other: two stretches, 2 hours.
  const APART = toRunsSearch([run(ONE, 15, 1), run(TWO, 18, 1)])

  it('is one section listing the extras offered for any sport of the checkout, and not the others', async () => {
    renderCheckout(OVERLAP)
    expect(await screen.findAllByRole('heading', { name: HEADING })).toHaveLength(1)
    expect(itemOf('Paddle')).toHaveTextContent('₱50 / hour')
    expect(itemOf('Shuttles')).toHaveTextContent('₱20 / hour')
    expect(itemOf('Balls')).toHaveTextContent('₱80 each')
    expect(screen.queryByRole('button', { name: 'Increase Racket' })).not.toBeInTheDocument()
  })

  it('is hidden when no extra applies to any court of the checkout', async () => {
    vi.mocked(fetchPublicExtras).mockResolvedValue([RACKET])
    renderCheckout(OVERLAP)
    expect(await amountFor('Total')).toBe('₱310')
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument()
  })

  it('says the per-hour extras are charged for the hours played: overlapping hours count once', async () => {
    renderCheckout(OVERLAP)
    expect(await screen.findByText('Per-hour extras are charged for the hours played: 3 PM–5 PM, 2 hours.')).toBeInTheDocument()
  })

  it('lists each stretch of non-contiguous hours, joined with ", "', async () => {
    renderCheckout(APART)
    expect(await screen.findByText('Per-hour extras are charged for the hours played: 3 PM–4 PM, 6 PM–7 PM, 2 hours.')).toBeInTheDocument()
  })

  it('counts overlapping hours once in the Extras row (3 PM-6 PM and 4 PM-5 PM are 3 hours, not 4)', async () => {
    renderCheckout(toRunsSearch([run(ONE, 15, 3), run(TWO, 16, 1)]))
    expect(await screen.findByText('Per-hour extras are charged for the hours played: 3 PM–6 PM, 3 hours.')).toBeInTheDocument()
    await up('Paddle') // 50 x 1 x 3 hours
    expect(await amountFor('Extras')).toBe('₱150')
    expect(await amountFor('Court price')).toBe('₱400')
    expect(await amountFor('Total')).toBe('₱560')
  })

  it('shows an Extras row between Court price and Booking fee, and Total = court + extras + fee', async () => {
    renderCheckout(OVERLAP)
    await screen.findByRole('heading', { name: HEADING })
    expect(factLabels()).toEqual(['Court price', 'Booking fee', 'Total'])
    await up('Paddle', 2) // 50 x 2 x 2 hours = 200
    await up('Balls') // 80
    expect(await amountFor('Extras')).toBe('₱280')
    expect(await amountFor('Court price')).toBe('₱300')
    expect(await amountFor('Total')).toBe('₱590')
    expect(factLabels()).toEqual(['Court price', 'Extras', 'Booking fee', 'Total'])
  })

  it('caps the quantity at the stock', async () => {
    renderCheckout(OVERLAP)
    await screen.findByRole('heading', { name: HEADING })
    await up('Shuttles', 10)
    expect(quantity('Shuttles')).toBe('10')
    expect(screen.getByRole('button', { name: 'Increase Shuttles' })).toBeDisabled()
  })

  it('submits the chosen extras with createBookingGroup', async () => {
    renderCheckout(OVERLAP)
    await screen.findByRole('heading', { name: HEADING })
    await up('Paddle')
    await up('Balls', 2)
    await reserve()
    expect(createBookingGroup).toHaveBeenCalledTimes(1)
    expect(createBooking).not.toHaveBeenCalled()
    const input = vi.mocked(createBookingGroup).mock.calls[0][0]
    expect(input.extras).toEqual(expect.arrayContaining([{ extraId: 'e1', quantity: 1 }, { extraId: 'e2', quantity: 2 }]))
    expect(input.extras).toHaveLength(2)
    expect(input.items).toEqual([{ courtId: ONE, start: at(15), slots: 2 }, { courtId: TWO, start: at(15), slots: 1 }])
  })

  it('extra_unavailable keeps the choices and shows the message', async () => {
    vi.mocked(createBookingGroup).mockRejectedValue(new ApiError('Sorry, Balls is fully booked at that time.', 'P0001', 'extra_unavailable'))
    renderCheckout(OVERLAP)
    await screen.findByRole('heading', { name: HEADING })
    await up('Balls', 2)
    await reserve()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Sorry, Balls is fully booked at that time. Remove it or pick another time.')
    expect(within(alert).queryByRole('link', { name: 'Pick another time' })).not.toBeInTheDocument()
    expect(quantity('Balls')).toBe('2')
    expect(await amountFor('Extras')).toBe('₱160')
  })
})
