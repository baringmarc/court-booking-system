// T43.1: AuthState.ownerVenueIds comes from the user's own owner rows in venue_members.
import { act, render, screen, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchAdminVenueIds, fetchOwnerVenueIds, fetchProfile } from './api'
import type { Profile } from './AuthContext'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './useAuth'

vi.mock('./api', () => ({ fetchProfile: vi.fn(), fetchAdminVenueIds: vi.fn(), fetchOwnerVenueIds: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: { user: { id: 'u1', email: 'ada@example.com' } } } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  },
}))

const profile: Profile = {
  id: 'u1', full_name: 'Ada', phone: null, created_at: '2030-01-01T00:00:00Z', updated_at: '2030-01-01T00:00:00Z',
}

let auth: ReturnType<typeof useAuth> | null = null
function Probe() {
  const value = useAuth()
  useLayoutEffect(() => {
    auth = value
  })
  return <p>{value.loading ? 'loading' : value.profileError ? 'error' : 'ready'}</p>
}

beforeEach(() => {
  auth = null
  vi.mocked(fetchProfile).mockReset().mockResolvedValue(profile)
  vi.mocked(fetchAdminVenueIds).mockReset()
  vi.mocked(fetchOwnerVenueIds).mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('AuthProvider ownerVenueIds (T43.1)', () => {
  it('lists the venues the user owns, next to venueIds', async () => {
    vi.mocked(fetchAdminVenueIds).mockResolvedValue(['venue-a', 'venue-b'])
    vi.mocked(fetchOwnerVenueIds).mockResolvedValue(['venue-a'])
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(await screen.findByText('ready')).toBeInTheDocument()
    expect(auth!.venueIds).toEqual(['venue-a', 'venue-b'])
    expect(auth!.ownerVenueIds).toEqual(['venue-a'])
    expect(fetchOwnerVenueIds).toHaveBeenCalledWith('u1')
  })

  it('a staff-only member has an empty ownerVenueIds but is still an admin', async () => {
    vi.mocked(fetchAdminVenueIds).mockResolvedValue(['venue-a'])
    vi.mocked(fetchOwnerVenueIds).mockResolvedValue([])
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(await screen.findByText('ready')).toBeInTheDocument()
    expect(auth!.ownerVenueIds).toEqual([])
    expect(auth!.isAdmin).toBe(true)
  })

  it('a failed owner load is the profile error, and recovers on retry', async () => {
    vi.mocked(fetchAdminVenueIds).mockResolvedValue(['venue-a'])
    vi.mocked(fetchOwnerVenueIds).mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(['venue-a'])
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(await screen.findByText('error')).toBeInTheDocument()
    expect(auth!.profileError?.message).toMatch(/couldn't load your account/i)
    expect(auth!.ownerVenueIds).toEqual([])

    await act(() => auth!.refreshProfile())
    await waitFor(() => expect(screen.getByText('ready')).toBeInTheDocument())
    expect(auth!.profileError).toBeNull()
    expect(auth!.ownerVenueIds).toEqual(['venue-a'])
  })
})
