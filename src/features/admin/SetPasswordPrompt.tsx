import { useState, type FormEvent } from 'react'
import { PlotlineLogo } from '../../components/PlotlineLogo'
import { setPassword } from '../auth/api'

type Props = {
  onDone: () => void
  /**
   * The step after a password-reset link is verified (T53.3): the owner chose to reset, so there is nothing to skip. It
   * runs on the standalone `/admin/accept` page, outside the admin shell, so it carries the logo itself.
   */
  recovery?: boolean
}

/** Lets an invited owner choose a password so `/admin/login` works later (T14.5b), or a new one after a reset link (T53.3). */
export function SetPasswordPrompt({ onDone, recovery = false }: Props) {
  const [password, setPasswordValue] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }
    if (password.length < 8) {
      setError('Use at least 8 characters')
      return
    }
    setPending(true)
    try {
      await setPassword(password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set the password. Please try again.')
      setPending(false)
      return
    }
    onDone()
  }

  return (
    <section className="page narrow">
      {recovery && <div className="admin-login-logo"><PlotlineLogo size={40} /></div>}
      <h1>{recovery ? 'Choose a new password' : 'Set your password'}</h1>
      <p className="muted">
        {recovery
          ? 'Choose a new password so you can log in at /admin/login with it.'
          : 'Choose a password so you can log in at /admin/login next time.'}
      </p>
      <form className="card stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>New password</span>
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPasswordValue(e.target.value)} />
        </label>
        <label className="field">
          <span>Confirm password</span>
          <input type="password" autoComplete="new-password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="submit" className="btn" disabled={pending}>
            {pending ? 'Saving…' : recovery ? 'Save new password' : 'Set password'}
          </button>
          {!recovery && <button type="button" className="btn btn-ghost" onClick={onDone}>Skip for now</button>}
        </div>
      </form>
    </section>
  )
}
