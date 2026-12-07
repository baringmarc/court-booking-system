// T43.1: Reports and Settings (and everything under them) are for owners; staff get "Owners only".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { fetchIsPlatformAdmin } from '../auth/api'
import { AuthContext, type AuthState } from '../auth/AuthContext'
import { VenueContext } from '../venue/VenueContext'
import { OwnerGuard } from './OwnerGuard'

vi.mock('../auth/api', () => ({ fetchIsPlatformAdmin: vi.fn() }))

beforeEach(() => {
  vi.mocked(fetchIsPlatformAdmin).mockReset()
  vi.mocked(fetchIsPlatformAdmin).mockResolvedValue(false)
})

function renderGuard(auth: AuthState) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VenueContext.Provider value={{ id: 'venue-a', slug: 'a-venue', status: 'active' }}>
        <AuthContext.Provider value={auth}>
          <MemoryRouter initialEntries={['/admin/settings']}>
            <Routes>
              <Route path="/admin" element={<h1>Dashboard</h1>} />
              <Route element={<OwnerGuard />}>
                <Route path="/admin/settings" element={<h1>Settings page</h1>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </VenueContext.Provider>
    </QueryClientProvider>,
  )
}

describe('OwnerGuard (T43.1)', () => {
  it('shows the page to an owner', () => {
    renderGuard(authState('admin'))
    expect(screen.getByRole('heading', { name: 'Settings page' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Owners only' })).not.toBeInTheDocument()
  })

  it('shows "Owners only" to staff, with a way back to the dashboard, and not the page', () => {
    renderGuard(authState('admin', { ownerVenueIds: [] }))
    expect(screen.getByRole('heading', { level: 1, name: 'Owners only' })).toBeInTheDocument()
    expect(screen.getByText("Your venue's owner manages this.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/admin')
    expect(screen.queryByRole('heading', { name: 'Settings page' })).not.toBeInTheDocument()
  })

  it('shows the page to Plotline support (a platform admin who is not a member)', async () => {
    vi.mocked(fetchIsPlatformAdmin).mockResolvedValue(true)
    renderGuard(authState('player'))
    expect(await screen.findByRole('heading', { name: 'Settings page' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Owners only' })).not.toBeInTheDocument()
  })

  it('shows neither the page nor "Owners only" while the platform read is pending', async () => {
    vi.mocked(fetchIsPlatformAdmin).mockReturnValue(new Promise(() => {}))
    renderGuard(authState('player'))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Settings page' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Owners only' })).not.toBeInTheDocument()
  })
})
