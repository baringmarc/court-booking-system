import { Link, Outlet } from 'react-router-dom'
import { PageLoader } from '../../components/PageLoader'
import { useVenueAccess } from '../auth/useVenueAccess'

/** Shown to a venue's staff on an owner-only page (T43.1). UI only: the database still admits staff. */
export function OwnersOnly() {
  return (
    <section className="page narrow">
      <h1>Owners only</h1>
      <p className="muted">Your venue's owner manages this.</p>
      <div className="form-actions">
        <Link to="/admin" className="btn btn-ghost">Back to dashboard</Link>
      </div>
    </section>
  )
}

/** Layout route around Reports, Statement and Settings: owners and platform admins only (T43.1). */
export function OwnerGuard() {
  const { isOwner, isPending } = useVenueAccess()
  if (isPending) return <PageLoader />
  if (!isOwner) return <OwnersOnly />
  return <Outlet />
}
