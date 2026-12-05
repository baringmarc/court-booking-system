import { useQuery } from '@tanstack/react-query'
import { useVenue } from '../venue/useVenue'
import { fetchIsPlatformAdmin } from './api'
import { useAuth } from './useAuth'

export type VenueAccess = {
  /** Staff or owner of the page's venue (a venue_members row). */
  isMember: boolean
  /** A Plotline platform admin. Read only for a signed-in user who isn't a member here. */
  isPlatformAdmin: boolean
  /** A platform admin working in a venue they don't belong to: the admin header says "Plotline support" (T41.1). */
  isSupport: boolean
  /** An owner of this venue, or support: may see Earnings, Reports, Settings and the setup checklist (T43.1). UI only. */
  isOwner: boolean
  /** May open this venue's admin pages. RLS (`private.is_venue_admin`) is the real check. */
  isAdmin: boolean
  /** The platform-admin read is still loading: show neither the pages nor "Admins only". */
  isPending: boolean
  error: Error | null
  refetch: () => void
}

/** Who the signed-in user is at this venue's admin pages (T41.1). */
export function useVenueAccess(): VenueAccess {
  const { user, venueIds, ownerVenueIds } = useAuth()
  const venue = useVenue()
  const isMember = venueIds.includes(venue.id)
  const userId = user?.id
  const enabled = !!userId && !isMember
  // Same key as the console's useIsPlatformAdmin, so either one's answer serves both.
  const query = useQuery({
    queryKey: ['platform-admin', userId ?? null],
    queryFn: () => fetchIsPlatformAdmin(userId!),
    enabled,
  })
  const isPlatformAdmin = enabled && query.data === true
  return {
    isMember,
    isPlatformAdmin,
    isSupport: isPlatformAdmin,
    isOwner: ownerVenueIds.includes(venue.id) || isPlatformAdmin,
    isAdmin: isMember || isPlatformAdmin,
    isPending: enabled && query.isPending,
    error: enabled ? query.error : null,
    refetch: () => { void query.refetch() },
  }
}
