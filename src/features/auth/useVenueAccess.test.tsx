// T41.1: one place that says whether the signed-in user is a member, support (platform admin, not a member) or neither.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { VenueContext } from '../venue/VenueContext'
import { fetchIsPlatformAdmin } from './api'
import { AuthContext, type AuthState } from './AuthContext'
import { useVenueAccess } from './useVenueAccess'

vi.mock('./api', () => ({ fetchIsPlatformAdmin: vi.fn() }))
const platformRead = vi.mocked(fetchIsPlatformAdmin)

beforeEach(() => {
  platformRead.mockReset()
  platformRead.mockResolvedValue(false)
})

function Probe() {
  const a = useVenueAccess()
  return (
    <>
      <p>{`member=${a.isMember} platform=${a.isPlatformAdmin} support=${a.isSupport} admin=${a.isAdmin} pending=${a.isPending} error=${a.error?.message ?? 'none'}`}</p>
      <button type="button" onClick={() => { a.refetch() }}>refetch</button>
    </>
  )
}

function renderProbe(auth: AuthState, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <VenueContext.Provider value={{ id: 'venue-a', slug: 'a-venue', status: 'active' }}>
        <AuthContext.Provider value={auth}><Probe /></AuthContext.Provider>
      </VenueContext.Provider>
    </QueryClientProvider>,
  )
  return client
}

describe('useVenueAccess (T41.1)', () => {
  it('a member: member and admin, not support, not pending, no platform read', () => {
    renderProbe(authState('admin', { venueIds: ['venue-a'] }))
    expect(screen.getByText('member=true platform=false support=false admin=true pending=false error=none')).toBeInTheDocument()
    expect(platformRead).not.toHaveBeenCalled()
  })

  it('a platform admin who is not a member: support and admin, once the read settles', async () => {
    platformRead.mockResolvedValue(true)
    renderProbe(authState('player'))
    expect(await screen.findByText('member=false platform=true support=true admin=true pending=false error=none')).toBeInTheDocument()
  })

  it('is pending (and not admin) while the platform read loads', async () => {
    platformRead.mockReturnValue(new Promise(() => {}))
    renderProbe(authState('player'))
    expect(await screen.findByText('member=false platform=false support=false admin=false pending=true error=none')).toBeInTheDocument()
  })

  it('a non-member who is not a platform admin: nothing, not pending once settled', async () => {
    renderProbe(authState('player'))
    expect(await screen.findByText('member=false platform=false support=false admin=false pending=false error=none')).toBeInTheDocument()
  })

  it('a member of another venue only is read like any non-member', async () => {
    platformRead.mockResolvedValue(true)
    renderProbe(authState('admin', { venueIds: ['venue-b'] }))
    expect(await screen.findByText('member=false platform=true support=true admin=true pending=false error=none')).toBeInTheDocument()
  })

  it('anon: no read, not pending, nothing', () => {
    renderProbe(authState('anon'))
    expect(screen.getByText('member=false platform=false support=false admin=false pending=false error=none')).toBeInTheDocument()
    expect(platformRead).not.toHaveBeenCalled()
  })

  it('exposes the read failure as error, and refetch tries again', async () => {
    platformRead.mockRejectedValueOnce(new Error('boom'))
    renderProbe(authState('player'))
    expect(await screen.findByText(/admin=false pending=false error=boom/)).toBeInTheDocument()
    platformRead.mockResolvedValue(true)
    screen.getByRole('button', { name: 'refetch' }).click()
    expect(await screen.findByText('member=false platform=true support=true admin=true pending=false error=none')).toBeInTheDocument()
  })

  it("shares the console's query key ['platform-admin', userId]", async () => {
    platformRead.mockResolvedValue(true)
    const client = renderProbe(authState('player'))
    await waitFor(() => { expect(client.getQueryData(['platform-admin', 'player-id'])).toBe(true) })
  })
})
