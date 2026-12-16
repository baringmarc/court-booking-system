import { useRef, useState } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { PlotlineLogo } from '../../components/PlotlineLogo'
import { parseAcceptParams, type AcceptType } from '../../lib/acceptLink'
import { verifyEmailLink } from '../auth/api'

const COPY: Record<AcceptType, { title: string; lead: string }> = {
  invite: { title: 'Set up your Plotline account', lead: 'Tap the button to sign in and choose your password.' },
  magiclink: { title: 'Sign in to Plotline', lead: 'Tap the button to sign in.' },
}

type Status = 'ready' | 'pending' | 'network' | 'expired'

type Props = {
  /** The page's query; defaults to the address bar's. */
  search?: string
  /** Where a signed-in owner goes; defaults to a full load of `/admin` that replaces this page in the history. */
  onSignedIn?: () => void
}

/**
 * The page an emailed invite or fresh access link opens (T53.1). Loading it verifies nothing, so a mail scanner's or
 * preview's GET leaves the one-time token alone; the button signs the owner in. `main.tsx` mounts it on its own,
 * outside the venue and the router: a draft venue is invisible to a signed-out visitor, and `VenueProvider` would show
 * its staff sign-in form instead. The token stays in the address bar until the button is used, so a reload keeps an
 * unspent link; a failed link strips it.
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
    onSignedIn()
  }

  const logIn = <p><a href="/admin/login">Log in with your password</a></p>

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
        <p className="form-error" role="alert">
          This link was already used or has expired. Reply to the email we sent you and we'll send a new one.
        </p>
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
            {status === 'pending' ? 'Signing in…' : 'Continue to your venue admin'}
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
