// T37.5: /me/bookings shows a muted line "2 extras" ("1 extra") on an entry whose booking has extras (extras_count > 0),
// once per checkout (a group's courts are summed), and nothing otherwise. Times are in 2099 (always ahead).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { fetchVenueSettings, type VenueSettings } from '../catalog/api'
import { claimGuestBookings, fetchMyBookings, type MyBooking } from './api'
import { MyBookingsPage } from './MyBookingsPage'

vi.mock('./api', () => ({ fetchMyBookings: vi.fn(), claimGuestBookings: vi.fn() }))
vi.mock('../catalog/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchVenueSettings: vi.fn() }))

const settings = { timezone: 'Asia/Manila', currency: 'PHP' } as VenueSettings
const booking = (ref: string, startIso: string, overrides: Partial<MyBooking> = {}): MyBooking => ({
  id: ref, reference_code: ref, court_name: 'Pickleball 1', sport: 'pickleball',
  slot_start: startIso, slot_end: new Date(Date.parse(startIso) + 3_600_000).toISOString(),
  status: 'confirmed', expires_at: null, amount_due: 450, parent_booking_id: null, created_at: '2030-01-01T00:00:00Z', ...overrides,
})
const lead = (overrides: Partial<MyBooking> = {}) =>
  booking('CB-LEAD01', '2099-01-07T23:00:00.000Z', { booking_group_id: 'g1', amount_due: 540, ...overrides })
const part = (overrides: Partial<MyBooking> = {}) =>
  booking('CB-PART02', '2099-01-08T15:00:00.000Z', { booking_group_id: 'g1', court_name: 'Pickleball 2', slot_end: '2099-01-08T17:00:00.000Z', amount_due: 700, ...overrides })

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const auth = authState('player', { user: { id: 'player-id', email: 'player@example.com', email_confirmed_at: '2030-01-01T00:00:00Z' } as User })
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}><MemoryRouter><MyBookingsPage /></MemoryRouter></AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const EXTRAS_TEXT = /\bextras?\b/i

describe('MyBookingsPage: extras line', () => {
  beforeEach(() => {
    vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings)
    vi.mocked(fetchMyBookings).mockReset()
    vi.mocked(claimGuestBookings).mockReset().mockResolvedValue(0)
  })

  it('says "2 extras" on a booking with two extras, inside its entry', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([booking('CB-SOLO01', '2099-01-07T23:00:00.000Z', { extras_count: 2 })])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    const link = within(upcoming).getByRole('link')
    expect(within(link).getByText('2 extras')).toBeInTheDocument()
  })

  it('says "1 extra" for one', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([booking('CB-SOLO01', '2099-01-07T23:00:00.000Z', { extras_count: 1 })])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    expect(within(upcoming).getByText('1 extra')).toBeInTheDocument()
    expect(within(upcoming).queryByText('1 extras')).not.toBeInTheDocument()
  })

  it('shows nothing for extras_count 0 or no count', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([
      booking('CB-ZERO01', '2099-01-07T23:00:00.000Z', { extras_count: 0 }),
      booking('CB-NONE02', '2099-01-08T23:00:00.000Z'),
    ])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    expect(within(upcoming).getAllByRole('listitem')).toHaveLength(2)
    expect(within(upcoming).queryByText(EXTRAS_TEXT)).not.toBeInTheDocument()
  })

  it('shows the line on the entry that has extras and not on the other', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([
      booking('CB-PLAIN1', '2099-01-07T23:00:00.000Z'),
      booking('CB-EXTRA2', '2099-01-08T23:00:00.000Z', { extras_count: 3 }),
    ])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    const [plain, extra] = within(upcoming).getAllByRole('listitem')
    expect(within(plain).queryByText(EXTRAS_TEXT)).not.toBeInTheDocument()
    expect(within(extra).getByText('3 extras')).toBeInTheDocument()
  })

  it('shows one line for a checkout, summing its courts (lead 2 + other 1 = "3 extras")', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([part({ extras_count: 1 }), lead({ extras_count: 2 })])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    expect(within(upcoming).getAllByRole('listitem')).toHaveLength(1)
    expect(within(upcoming).getAllByText(EXTRAS_TEXT)).toHaveLength(1)
    expect(within(upcoming).getByText('3 extras')).toBeInTheDocument()
  })

  it('shows "2 extras" once for a checkout whose extras sit on the lead only', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([part({ extras_count: 0 }), lead({ extras_count: 2 })])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    expect(within(upcoming).getAllByText(EXTRAS_TEXT)).toHaveLength(1)
    expect(within(upcoming).getByText('2 extras')).toBeInTheDocument()
  })

  it('shows nothing for a checkout without extras', async () => {
    vi.mocked(fetchMyBookings).mockResolvedValue([part(), lead({ extras_count: 0 })])
    renderPage()
    const upcoming = await screen.findByRole('list', { name: 'Upcoming bookings' })
    expect(within(upcoming).getAllByRole('listitem')).toHaveLength(1)
    expect(within(upcoming).queryByText(EXTRAS_TEXT)).not.toBeInTheDocument()
  })
})
