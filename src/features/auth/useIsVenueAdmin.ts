import { useVenueAccess } from './useVenueAccess'

/** Staff or owner of the page's venue, or a Plotline platform admin (T41.1). A member of another venue only is not an admin here. RLS is the real check. */
export function useIsVenueAdmin(): boolean {
  return useVenueAccess().isAdmin
}
