// T13.4: admin means "member of THIS venue", not "member of any venue".
// T41.1: or a platform admin (Plotline support), read once for a non-member.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { VenueContext } from '../venue/VenueContext'
import { fetchIsPlatformAdmin } from './api'
import { AuthContext, type AuthState } from './AuthContext'
import { useIsVenueAdmin } from './useIsVenueAdmin'

vi.mock('./api', () => ({ fetchIsPlatformAdmin: vi.fn() }))
const platformRead = vi.mocked(fetchIsPlatformAdmin)

beforeEach(() => {
  platformRead.mockReset()
  platformRead.mockResolvedValue(false)
})

function Probe() {
  return <p>{useIsVenueAdmin() ? 'yes' : 'no'}</p>
}

function renderProbe(auth: AuthState, venueId = 'venue-a') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VenueContext.Provider value={{ id: venueId, slug: 'a-venue', status: 'active' }}>
        <AuthContext.Provider value={auth}><Probe /></AuthContext.Provider>
      </VenueContext.Provider>
    </QueryClientProvider>,
  )
}

describe('useIsVenueAdmin (T13.4)', () => {
  it('true for a member of this venue', () => {
    renderProbe(authState('admin', { venueIds: ['venue-a'] }))
    expect(screen.getByText('yes')).toBeInTheDocument()
  })

  it('true when this venue is one of several', () => {
    renderProbe(authState('admin', { venueIds: ['venue-b', 'venue-a'] }))
    expect(screen.getByText('yes')).toBeInTheDocument()
  })

  it('false for a member of another venue only, even though isAdmin is true', () => {
    renderProbe(authState('admin', { venueIds: ['venue-b'], isAdmin: true }))
    expect(screen.getByText('no')).toBeInTheDocument()
  })

  it('false for a player and for anon', () => {
    renderProbe(authState('player'))
    expect(screen.getByText('no')).toBeInTheDocument()
  })

  it('false for anon', () => {
    renderProbe(authState('anon'))
    expect(screen.getByText('no')).toBeInTheDocument()
  })
})

describe('useIsVenueAdmin for platform admins (T41.1)', () => {
  it('true for a platform admin who is not a member of this venue', async () => {
    platformRead.mockResolvedValue(true)
    renderProbe(authState('player'))
    expect(await screen.findByText('yes')).toBeInTheDocument()
    expect(platformRead).toHaveBeenCalledWith('player-id')
  })

  it('stays false for a non-member who is not a platform admin', async () => {
    renderProbe(authState('player'))
    await vi.waitFor(() => { expect(platformRead).toHaveBeenCalled() })
    expect(screen.getByText('no')).toBeInTheDocument()
  })

  it('does not read platform_admins for a member, nor for anon', () => {
    renderProbe(authState('admin', { venueIds: ['venue-a'] }))
    renderProbe(authState('anon'))
    expect(platformRead).not.toHaveBeenCalled()
  })
})
