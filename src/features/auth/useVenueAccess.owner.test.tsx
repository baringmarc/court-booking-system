// T43.1: isOwner = owner of this venue, or Plotline support at a venue they don't belong to.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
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
  return <p>{`owner=${a.isOwner} member=${a.isMember} pending=${a.isPending}`}</p>
}

function renderProbe(auth: AuthState) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VenueContext.Provider value={{ id: 'venue-a', slug: 'a-venue', status: 'active' }}>
        <AuthContext.Provider value={auth}><Probe /></AuthContext.Provider>
      </VenueContext.Provider>
    </QueryClientProvider>,
  )
}

describe('useVenueAccess isOwner (T43.1)', () => {
  it('an owner of this venue is an owner', () => {
    renderProbe(authState('admin', { venueIds: ['venue-a'], ownerVenueIds: ['venue-a'] }))
    expect(screen.getByText('owner=true member=true pending=false')).toBeInTheDocument()
  })

  it('staff of this venue is a member but not an owner, and not pending', () => {
    renderProbe(authState('admin', { venueIds: ['venue-a'], ownerVenueIds: [] }))
    expect(screen.getByText('owner=false member=true pending=false')).toBeInTheDocument()
  })

  it('staff here who owns another venue is not an owner here', () => {
    renderProbe(authState('admin', { venueIds: ['venue-a', 'venue-b'], ownerVenueIds: ['venue-b'] }))
    expect(screen.getByText('owner=false member=true pending=false')).toBeInTheDocument()
  })

  it('a platform admin who is not a member counts as an owner once the read settles', async () => {
    platformRead.mockResolvedValue(true)
    renderProbe(authState('player'))
    expect(await screen.findByText('owner=true member=false pending=false')).toBeInTheDocument()
  })

  it('a non-member who is not a platform admin is not an owner', async () => {
    renderProbe(authState('player'))
    expect(await screen.findByText('owner=false member=false pending=false')).toBeInTheDocument()
  })
})
