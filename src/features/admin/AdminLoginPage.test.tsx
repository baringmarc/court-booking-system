import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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

function renderLogin(auth: AuthState, from?: string, search = '') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <VenueContext.Provider value={{ id: 'venue-a', slug: 'a-venue', status: 'active' }}><AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[{ pathname: '/admin/login', search, state: from ? { from } : null }]}>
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

// T53.2: an already-sent link that was used or has expired is sent to /admin/login?link=expired (main.tsx), which says so.
describe('AdminLoginPage expired link (T53.2)', () => {
  const EXPIRED_ALERT = "This link was already used or has expired. Reply to the email we sent you and we'll send a new one."

  beforeEach(() => {
    signIn.mockReset()
    platformRead.mockReset()
    platformRead.mockResolvedValue(false)
  })

  it('?link=expired shows the expired-link message in an alert above the form, with the heading and the form', async () => {
    renderLogin(authState('anon'), undefined, '?link=expired')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(EXPIRED_ALERT)
    expect(screen.getByRole('heading', { name: 'Admin log in' })).toBeInTheDocument()
    const email = screen.getByLabelText('Email')
    expect(alert.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled()
  })

  it('shows the message when link=expired sits among other params', async () => {
    renderLogin(authState('anon'), undefined, '?venue=bay-courts&link=expired')
    expect((await screen.findByRole('alert')).textContent).toBe(EXPIRED_ALERT)
  })

  it.each([['no query', ''], ['another link value', '?link=other'], ['another param', '?venue=bay-courts']])(
    'shows no alert with %s',
    async (_name, search) => {
      renderLogin(authState('anon'), undefined, search)
      expect(await screen.findByRole('heading', { name: 'Admin log in' })).toBeInTheDocument()
      expect(await screen.findByText('For Rally Point staff.')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    },
  )

  it('still signs in with the entered credentials', async () => {
    signIn.mockResolvedValue()
    renderLogin(authState('anon'), undefined, '?link=expired')
    await screen.findByRole('alert')
    await submit('ada@example.com', 'secret-123')
    expect(signIn).toHaveBeenCalledWith('ada@example.com', 'secret-123')
  })

  it('a wrong password adds its own error next to the expired-link message', async () => {
    signIn.mockRejectedValue(new Error('Invalid login credentials'))
    renderLogin(authState('anon'), undefined, '?link=expired')
    await screen.findByRole('alert')
    await submit('ada@example.com', 'wrong')
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2))
    const texts = screen.getAllByRole('alert').map((a) => a.textContent)
    expect(texts).toContain('Invalid login credentials')
    expect(texts).toContain(EXPIRED_ALERT)
  })

  it('a signed-in admin is still sent to the dashboard, with no alert', () => {
    renderLogin(authState('admin'), undefined, '?link=expired')
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a signed-in admin is still sent to the page they asked for, with no alert', () => {
    renderLogin(authState('admin'), '/admin/bookings', '?link=expired')
    expect(screen.getByText('Bookings page')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

// T53.3: a "Forgot your password?" link under the form opens /admin/forgot-password, a standalone page that main.tsx
// mounts outside the router (like /admin/accept). So the link must be a plain anchor that leaves the page, never a
// router <Link> (which would stay inside the router, where that path matches no route).
describe('AdminLoginPage forgot password link (T53.3)', () => {
  const EXPIRED_ALERT = "This link was already used or has expired. Reply to the email we sent you and we'll send a new one."

  beforeEach(() => {
    signIn.mockReset()
    platformRead.mockReset()
    platformRead.mockResolvedValue(false)
  })

  /** Clicks `link`; says whether the app took the click over (a router Link calls preventDefault) instead of leaving it to the browser. jsdom can't navigate, so the click is stopped here. */
  async function clickAndSeeIfAppHandled(link: HTMLElement) {
    let handled = false
    const watch = (e: Event) => {
      handled = e.defaultPrevented
      e.preventDefault()
    }
    document.addEventListener('click', watch, { once: true })
    await userEvent.click(link)
    document.removeEventListener('click', watch)
    return handled
  }

  it('shows a "Forgot your password?" link to /admin/forgot-password after the form, outside it and not as a button', async () => {
    renderLogin(authState('anon'))
    const link = await screen.findByRole('link', { name: 'Forgot your password?' })
    expect(link).toHaveAttribute('href', '/admin/forgot-password')
    const form = screen.getByRole('button', { name: 'Log in' }).closest('form')!
    expect(form).not.toContainElement(link)
    expect(form.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: /forgot/i })).not.toBeInTheDocument()
  })

  it('the link is a plain anchor the browser follows with a full page load, and clicking it signs nobody in', async () => {
    renderLogin(authState('anon'))
    const link = await screen.findByRole('link', { name: 'Forgot your password?' })
    expect(await clickAndSeeIfAppHandled(link)).toBe(false)
    expect(signIn).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('is there next to the expired-link message too, after the form', async () => {
    renderLogin(authState('anon'), undefined, '?link=expired')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(EXPIRED_ALERT)
    const link = screen.getByRole('link', { name: 'Forgot your password?' })
    expect(link).toHaveAttribute('href', '/admin/forgot-password')
    expect(alert.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const form = screen.getByRole('button', { name: 'Log in' }).closest('form')!
    expect(form.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps the form as it was: one Email and one Password field and the Log in button', async () => {
    renderLogin(authState('anon'))
    await screen.findByRole('link', { name: 'Forgot your password?' })
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled()
  })
})
