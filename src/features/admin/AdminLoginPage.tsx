import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { ExpiredLinkAlert } from '../../components/ExpiredLinkAlert'
import { PageLoader } from '../../components/PageLoader'
import { PlotlineLogo } from '../../components/PlotlineLogo'
import { isExpiredLinkSearch } from '../../lib/inviteLink'
import { signInWithPassword } from '../auth/api'
import { useAuth } from '../auth/useAuth'
import { useVenueAccess } from '../auth/useVenueAccess'
import { useVenueSettings } from '../catalog/hooks'
import { AccountLoadError, AdminsOnly } from './AdminGuard'

/** Staff sign-in: email + password only. There is no admin sign-up; admins are promoted in the database (SPEC §2). */
export function AdminLoginPage() {
  const { user, loading, profileError } = useAuth()
  const access = useVenueAccess()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/admin'
  const venueName = useVenueSettings().data?.name ?? ''
  const linkExpired = isExpiredLinkSearch(location.search)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setPending(true)
    setError(null)
    try {
      // On success the auth state changes and the checks below redirect or refuse.
      await signInWithPassword(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log in. Please try again.')
    } finally {
      setPending(false)
    }
  }

  if (loading) return <PageLoader />
  if (user && access.isAdmin) return <Navigate to={from} replace />
  if (user && profileError) return <AccountLoadError />
  if (user && access.isPending) return <PageLoader />
  if (user && access.error) return <AccountLoadError error={access.error} onRetry={access.refetch} />
  if (user) return <AdminsOnly />

  return (
    <section className="page narrow">
      <div className="admin-login-logo"><PlotlineLogo size={40} /></div>
      <h1>Admin log in</h1>
      <p className="muted">{venueName ? `For ${venueName} staff.` : 'For venue staff.'}</p>
      {/* A used or expired emailed link is sent here by main.tsx (T53.2). */}
      {linkExpired && <ExpiredLinkAlert />}

      <form className="card stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-block" disabled={pending}>
          {pending ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      {/* A standalone page outside the router (T53.3), so a plain link that loads it. */}
      <p><a href="/admin/forgot-password">Forgot your password?</a></p>
    </section>
  )
}
