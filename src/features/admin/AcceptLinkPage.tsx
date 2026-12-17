import { useRef, useState } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { ExpiredLinkAlert } from '../../components/ExpiredLinkAlert'
import { PlotlineLogo } from '../../components/PlotlineLogo'
import { parseAcceptParams, type AcceptType } from '../../lib/acceptLink'
import { verifyEmailLink } from '../auth/api'
import { SetPasswordPrompt } from './SetPasswordPrompt'

const COPY: Record<AcceptType, { title: string; lead: string; button: string; pending: string }> = {
  invite: {
    title: 'Set up your Plotline account',
    lead: 'Tap the button to sign in and choose your password.',
    button: 'Continue to your venue admin',
    pending: 'Signing in…',
  },
  magiclink: { title: 'Sign in to Plotline', lead: 'Tap the button to sign in.', button: 'Continue to your venue admin', pending: 'Signing in…' },
  recovery: {
    title: 'Reset your password',
    lead: 'Tap the button to continue and choose a new password.',
    button: 'Continue to reset your password',
    pending: 'Checking the link…',
  },
}

type Status = 'ready' | 'pending' | 'network' | 'expired' | 'password'

type Props = {
  /** The page's query; defaults to the address bar's. */
  search?: string
  /** Where a signed-in owner goes; defaults to a full load of `/admin` that replaces this page in the history. */
  onSignedIn?: () => void
}

/**
 * The page an emailed invite, fresh access or password-reset link opens (T53.1, T53.3). Loading it verifies nothing, so
 * a mail scanner's or preview's GET leaves the one-time token alone; the button signs the owner in. A reset link then
 * asks for a new password before it hands over (nothing to skip: the owner chose to reset). `main.tsx` mounts it on its
 * own, outside the venue and the router: a draft venue is invisible to a signed-out visitor, and `VenueProvider` would
 * show its staff sign-in form instead. The token stays in the address bar until the button is used, so a reload keeps an
 * unspent link; a used or failed link strips it.
 */
export function AcceptLinkPage({ search, onSignedIn = () => window.location.replace('/admin') }: Props) {
  const [link] = useState(() => parseAcceptParams(search ?? window.location.search))
  const [status, setStatus] = useState<Status>('ready')
  const busy = useRef(false)

  async function handleContinue() {
    if (!link || busy.current) return
    busy.current = true
    setStatus('pending')
    try {
      await verifyEmailLink(link.tokenHash, link.type)
    } catch (err) {
      busy.current = false
      if (isAuthRetryableFetchError(err)) {
        // Nothing reached Supabase's verify step, so the link is still good: keep it for a retry or a reload.
        setStatus('network')
        return
      }
      window.history.replaceState(null, '', window.location.pathname)
      setStatus('expired')
      return
    }
    if (link.type === 'recovery') {
      // The link is spent and the session is in place: the new password comes before the hand-over, and the token leaves the address bar.
      window.history.replaceState(null, '', window.location.pathname)
      setStatus('password')
      return
    }
    onSignedIn()
  }

  // Where a visitor goes when the link isn't usable: back to the password log in, or to the page that emails a fresh link.
  const logIn = (
    <>
      <p><a href="/admin/login">Log in with your password</a></p>
      <p><a href="/admin/forgot-password">Forgot your password?</a></p>
    </>
  )

  if (status === 'password') {
    return (
      <main id="main" className="container main">
        <SetPasswordPrompt recovery onDone={onSignedIn} />
      </main>
    )
  }

  let body
  if (!link) {
    body = (
      <>
        <h1>This link isn't valid</h1>
        <p className="muted">Open the link in the email we sent you, or reply to it and we'll send a new one.</p>
        {logIn}
      </>
    )
  } else if (status === 'expired') {
    body = (
      <>
        <h1>This link has expired</h1>
        <ExpiredLinkAlert />
        {logIn}
      </>
    )
  } else {
    const copy = COPY[link.type]
    body = (
      <>
        <h1>{copy.title}</h1>
        <p className="muted">{copy.lead}</p>
        <div className="card stack">
          {status === 'network' && (
            <p className="form-error" role="alert">We couldn't sign you in. Check your connection and try again.</p>
          )}
          <button type="button" className="btn btn-block" disabled={status === 'pending'} onClick={() => void handleContinue()}>
            {status === 'pending' ? copy.pending : copy.button}
          </button>
        </div>
      </>
    )
  }

  return (
    <main id="main" className="container main">
      <section className="page narrow">
        <div className="admin-login-logo"><PlotlineLogo size={40} /></div>
        {body}
      </section>
    </main>
  )
}
