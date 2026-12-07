// T42.5: on a phone the topbar's "View public site" link is hidden by CSS (e2e checks it); the open drawer carries one.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { VenueContext } from '../venue/VenueContext'
import { AdminLayout } from './AdminLayout'
import { subscribeToBookingChanges } from './api'

vi.mock('../auth/api', () => ({ fetchMemberVenues: vi.fn().mockResolvedValue([]), fetchIsPlatformAdmin: vi.fn().mockResolvedValue(false) }))
vi.mock('./api', async (original) => ({ ...(await original<object>()), subscribeToBookingChanges: vi.fn() }))
vi.mock('../catalog/hooks', async (original) => ({ ...(await original<object>()), useVenueSettings: () => ({ data: { name: 'Test Venue' } }) }))

const venue = { id: 'venue-a', slug: 'a-venue', status: 'active' as const }
beforeEach(() => {
  setCurrentVenue(venue)
  vi.mocked(subscribeToBookingChanges).mockReset().mockImplementation(() => () => {})
})

function mount() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <VenueContext.Provider value={venue}><AuthContext.Provider value={authState('admin')}>
      <MemoryRouter initialEntries={['/admin']}><Routes>
        <Route path="/admin" element={<AdminLayout />}><Route index element={<h1>Dashboard page</h1>} /></Route>
      </Routes></MemoryRouter>
    </AuthContext.Provider></VenueContext.Provider>
  </QueryClientProvider>)
}

describe('AdminLayout View public site (T42.5)', () => {
  it('keeps the topbar link and adds one to the open navigation drawer, to "/"', async () => {
    mount()
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'View public site' })).toHaveAttribute('href', '/')
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    const drawer = screen.getByRole('dialog')
    expect(within(drawer).getByRole('link', { name: 'View public site' })).toHaveAttribute('href', '/')
  })

  it('the drawer has no such link while it is closed', () => {
    mount()
    expect(document.querySelector('#admin-drawer')?.querySelector('a[href="/"]')).toBeNull()
  })
})
