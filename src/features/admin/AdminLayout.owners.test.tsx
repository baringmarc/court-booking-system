// T43.1: Reports and Settings are in the admin nav for owners (and Plotline support) only.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'
import { authState } from '../../test/authState'
import { fetchIsPlatformAdmin } from '../auth/api'
import { AuthContext, type AuthState } from '../auth/AuthContext'
import { VenueContext } from '../venue/VenueContext'
import { AdminLayout } from './AdminLayout'

vi.mock('../auth/api', () => ({ fetchMemberVenues: vi.fn().mockResolvedValue([]), fetchIsPlatformAdmin: vi.fn().mockResolvedValue(false) }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), subscribeToBookingChanges: () => () => {} }))

const VENUE = { id: 'venue-a', slug: 'a-venue', status: 'active' as const }
beforeEach(() => {
  setCurrentVenue(VENUE)
  vi.mocked(fetchIsPlatformAdmin).mockReset()
  vi.mocked(fetchIsPlatformAdmin).mockResolvedValue(false)
})

function renderAdmin(auth: AuthState) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><VenueContext.Provider value={VENUE}><AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<h1>Dashboard</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider></VenueContext.Provider></QueryClientProvider>,
  )
}

const OPERATIONS = ['Dashboard', 'Bookings', 'Schedule', 'Open Play', 'Rentals & Extras', 'Courts']

describe('AdminLayout nav by role (T43.1)', () => {
  it('staff see the operations links but no Reports or Settings', async () => {
    renderAdmin(authState('admin', { ownerVenueIds: [] }))
    for (const name of OPERATIONS) expect((await screen.findAllByRole('link', { name })).length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('link', { name: 'Reports' })).toHaveLength(0)
    expect(screen.queryAllByRole('link', { name: 'Settings' })).toHaveLength(0)
    expect(document.querySelector('a[href="/admin/reports"], a[href="/admin/settings"]')).toBeNull()
  })

  it('an owner sees Reports and Settings besides the operations links', async () => {
    renderAdmin(authState('admin'))
    expect((await screen.findAllByRole('link', { name: 'Reports' })).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Settings' }).length).toBeGreaterThan(0)
    for (const name of OPERATIONS) expect(screen.getAllByRole('link', { name }).length).toBeGreaterThan(0)
  })

  it('a platform admin working here sees Reports and Settings', async () => {
    vi.mocked(fetchIsPlatformAdmin).mockResolvedValue(true)
    renderAdmin(authState('player'))
    expect((await screen.findAllByRole('link', { name: 'Reports' })).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Settings' }).length).toBeGreaterThan(0)
  })
})
