import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { fetchIsPlatformAdmin, signInWithPassword } from '../auth/api'
import { AuthContext, type AuthState } from '../auth/AuthContext'
import { VenueContext } from '../venue/VenueContext'
import { AdminLoginPage } from './AdminLoginPage'

vi.mock('../auth/api', () => ({ signInWithPassword: vi.fn(), fetchIsPlatformAdmin: vi.fn() }))
vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchVenueSettings: vi.fn().mockResolvedValue({ name: 'Rally Point' }),
}))
const signIn = vi.mocked(signInWithPassword)
const platformRead = vi.mocked(fetchIsPlatformAdmin)

function renderLogin(auth: AuthState, from?: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <VenueContext.Provider value={{ id: 'venue-a', slug: 'a-venue', status: 'active' }}><AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[{ pathname: '/admin/login', state: from ? { from } : null }]}>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin" element={<p>Dashboard</p>} />
          <Route path="/admin/bookings" element={<p>Bookings page</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider></VenueContext.Provider>
    </QueryClientProvider>,
  )
}

async function submit(email: string, password: string) {
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.type(screen.getByLabelText('Password'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
}

describe('AdminLoginPage', () => {
  beforeEach(() => {
    signIn.mockReset()
    platformRead.mockReset()
    platformRead.mockResolvedValue(false)
  })

  it('offers email + password only: no Google and no sign-up', () => {
    renderLogin(authState('anon'))
    expect(screen.getByRole('heading', { name: 'Admin log in' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /google/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /sign up/i })).not.toBeInTheDocument()
  })

  it("shows the Plotline logo and names the venue's staff (T11.5)", async () => {
    renderLogin(authState('anon'))
    expect(screen.getByText('plotline')).toBeInTheDocument()
    expect(await screen.findByText('For Rally Point staff.')).toBeInTheDocument()
  })

  it('signs in with the entered credentials', async () => {
    signIn.mockResolvedValue()
    renderLogin(authState('anon'))
    await submit('ada@example.com', 'secret-123')
    expect(signIn).toHaveBeenCalledWith('ada@example.com', 'secret-123')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the sign-in error', async () => {
    signIn.mockRejectedValue(new Error('Invalid login credentials'))
    renderLogin(authState('anon'))
    await submit('ada@example.com', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid login credentials')
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled()
  })

  it('sends a signed-in admin to the page they asked for', () => {
    renderLogin(authState('admin'), '/admin/bookings')
    expect(screen.getByText('Bookings page')).toBeInTheDocument()
  })

  it('defaults to the dashboard', () => {
    renderLogin(authState('admin'))
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
  })

  it('refuses a signed-in non-admin', async () => {
    renderLogin(authState('player'))
    expect(await screen.findByRole('heading', { name: 'Admins only' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it('shows a retryable error, not "Admins only", when the profile failed to load', () => {
    renderLogin(authState('player', { profile: null, isAdmin: false, profileError: new Error("We couldn't load your account.") }))
    expect(screen.getByRole('heading', { name: "Couldn't load your account" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Admins only' })).not.toBeInTheDocument()
  })

  it('refuses a signed-in admin of another venue only (T13.4)', async () => {
    renderLogin(authState('admin', { venueIds: ['venue-b'] }))
    expect(await screen.findByRole('heading', { name: 'Admins only' })).toBeInTheDocument()
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument()
  })

  it('T41.1: sends a signed-in platform admin who is not a member to the page they asked for', async () => {
    platformRead.mockResolvedValue(true)
    renderLogin(authState('player'), '/admin/bookings')
    expect(await screen.findByText('Bookings page')).toBeInTheDocument()
  })

  it('T41.1: a platform admin non-member lands on the dashboard by default', async () => {
    platformRead.mockResolvedValue(true)
    renderLogin(authState('player'))
    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })

  it('T41.1: shows the loader, not "Admins only", while the platform read is pending', async () => {
    platformRead.mockReturnValue(new Promise(() => {}))
    renderLogin(authState('player'))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Admins only' })).not.toBeInTheDocument()
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument()
  })

  it('T41.1: a member never triggers the platform read', () => {
    renderLogin(authState('admin'))
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(platformRead).not.toHaveBeenCalled()
  })
})
