import { useRef, useState, type FormEvent } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { PlotlineLogo } from '../../components/PlotlineLogo'
import { requestPasswordReset } from '../auth/api'

type Result = 'sent' | 'network' | null

/**
 * Where an owner or staff member who forgot their password asks for a reset link (T53.3). `main.tsx` mounts it on its
 * own, outside the venue and the router, like `/admin/accept`: a draft venue is invisible to a signed-out visitor, so
 * its owner would never reach a page inside the app.
 *
 * Supabase answers 200 for an address with no account, but a throttled request (429 `over_email_send_rate_limit`) only
 * for an address that has one, so every error except a network failure gets the success wording: anything else would
 * tell a visitor whether an address is registered. A network failure is the same for every address and nothing was
 * sent, so it says so.
 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [result, setResult] = useState<Result>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy.current) return
    busy.current = true
    setPending(true)
    try {
      await requestPasswordReset(email.trim())
      setResult('sent')
    } catch (err) {
      setResult(isAuthRetryableFetchError(err) ? 'network' : 'sent')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <main id="main" className="container main">
      <section className="page narrow">
        <div className="admin-login-logo"><PlotlineLogo size={40} /></div>
        <h1>Reset your password</h1>
        <p className="muted">Enter the email you log in with and we'll send you a link to choose a new password.</p>

        <form className="card stack" onSubmit={handleSubmit}>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {result === 'network' && (
            <p className="form-error" role="alert">We couldn't send the email. Check your connection and try again.</p>
          )}
          {result === 'sent' && (
            <p className="alert alert-info" role="status">If that email has an account, a reset link is on its way.</p>
          )}
          <button type="submit" className="btn btn-block" disabled={pending}>
            {pending ? 'Sending…' : 'Email me a reset link'}
          </button>
        </form>

        <p><a href="/admin/login">Back to log in</a></p>
      </section>
    </main>
  )
}
