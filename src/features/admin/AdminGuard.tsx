import { useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { useAuth } from '../auth/useAuth'
import { needsPassword } from '../auth/needsPassword'
import { useVenueAccess } from '../auth/useVenueAccess'
import { SetPasswordPrompt } from './SetPasswordPrompt'

/** Shown to a signed-in account that isn't an admin. Admin access itself is enforced by RLS (`private.is_venue_admin`). */
export function AdminsOnly() {
  const { user, signOut } = useAuth()
  return (
    <section className="page narrow">
      <h1>Admins only</h1>
      <p className="muted">
        You're signed in as {user?.email}, which isn't an admin account.
      </p>
      <div className="form-actions">
        <button type="button" className="btn" onClick={signOut}>Log out</button>
        <Link to="/" className="btn btn-ghost">Back to site</Link>
      </div>
    </section>
  )
}

/**
 * The account (profile and venue memberships, or the platform-admin read) couldn't be loaded: don't claim it isn't an
 * admin, offer a retry. With no props it retries the profile; the platform-admin read passes its own error and refetch.
 */
export function AccountLoadError({ error, onRetry }: { error?: Error | null; onRetry?: () => void } = {}) {
  const { profileError, refreshProfile, signOut } = useAuth()
  const [retrying, setRetrying] = useState(false)
  async function retry() {
    setRetrying(true)
    try {
      await refreshProfile()
    } finally {
      setRetrying(false)
    }
  }
  if (retrying) return <PageLoader />
  return (
    <section className="page narrow">
      <h1>Couldn't load your account</h1>
      <ErrorMessage error={onRetry ? error : profileError} onRetry={onRetry ?? retry} />
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={signOut}>Log out</button>
      </div>
    </section>
  )
}

/** Layout route for every admin page except /admin/login. */
export function AdminGuard() {
  const { user, loading, profileError } = useAuth()
  const access = useVenueAccess()
  const location = useLocation()
  const [passwordHandled, setPasswordHandled] = useState(false)

  if (loading) return <PageLoader />
  if (!user) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname + location.search }} />
  }
  if (profileError) return <AccountLoadError />
  if (access.isPending) return <PageLoader />
  if (access.error) return <AccountLoadError error={access.error} onRetry={access.refetch} />
  if (!access.isAdmin) return <AdminsOnly />
  if (!passwordHandled && needsPassword(user)) return <SetPasswordPrompt onDone={() => setPasswordHandled(true)} />
  return <Outlet />
}
