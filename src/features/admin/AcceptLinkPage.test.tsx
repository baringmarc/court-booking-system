// T53.1: /admin/accept is Plotline's own page for an emailed invite or access link (T53.3 adds the password-reset link,
// tested in AcceptLinkPage.recovery.test.tsx). Opening it verifies nothing (a mail
// scanner's GET must leave the one-time token alone); the button does. It is mounted by main.tsx outside the router and
// every provider, so it renders here bare and its links are plain anchors.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// setPassword: the page renders SetPasswordPrompt after a recovery link (T53.3; AcceptLinkPage.recovery.test.tsx).
vi.mock('../auth/api', () => ({ verifyEmailLink: vi.fn(), setPassword: vi.fn() }))

import { verifyEmailLink } from '../auth/api'
import { AcceptLinkPage } from './AcceptLinkPage'

const verify = vi.mocked(verifyEmailLink)

const INVITE = '?token_hash=hash-abc&type=invite'
const MAGIC = '?token_hash=hash-abc&type=magiclink'
const CONTINUE = 'Continue to your venue admin'
const EXPIRED_ALERT = "This link was already used or has expired. Reply to the email we sent you and we'll send a new one."
const NETWORK_ALERT = "We couldn't sign you in. Check your connection and try again."

/** Puts `search` in the address bar, as a browser that opened the link would have it, and renders the page bare. */
function renderPage(search: string, onSignedIn: () => void = vi.fn()) {
  window.history.replaceState(null, '', `/admin/accept${search}`)
  render(<AcceptLinkPage search={search} onSignedIn={onSignedIn} />)
  return { onSignedIn }
}

/** Lets anything the page does on load (an effect, a timer) run before a "nothing happened" check. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

beforeEach(() => {
  verify.mockReset()
  window.history.replaceState(null, '', '/')
})

describe('AcceptLinkPage ready state (T53.1)', () => {
  it('invite link: asks the owner to set up the account with one button', () => {
    renderPage(INVITE)
    expect(screen.getByRole('heading', { level: 1, name: 'Set up your Plotline account' })).toBeInTheDocument()
    expect(screen.getByText('Tap the button to sign in and choose your password.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: CONTINUE })).toBeEnabled()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('access link (magiclink): asks the owner to sign in', () => {
    renderPage(MAGIC)
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Plotline' })).toBeInTheDocument()
    expect(screen.getByText('Tap the button to sign in.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: CONTINUE })).toBeEnabled()
  })

  it('reads the link from window.location.search when no search is passed', async () => {
    window.history.replaceState(null, '', `/admin/accept${INVITE}`)
    const onSignedIn = vi.fn()
    verify.mockResolvedValue(undefined)
    render(<AcceptLinkPage onSignedIn={onSignedIn} />)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(verify).toHaveBeenCalledWith('hash-abc', 'invite')
    expect(onSignedIn).toHaveBeenCalledOnce()
  })

  it('verifies nothing on load and leaves the token in the address bar, so a reload keeps an unspent link', async () => {
    renderPage(INVITE)
    await settle()
    expect(verify).not.toHaveBeenCalled()
    expect(window.location.search).toBe(INVITE)
    expect(screen.getByRole('button', { name: CONTINUE })).toBeInTheDocument()
  })
})

describe('AcceptLinkPage signing in (T53.1)', () => {
  it('the button verifies the link once with the parsed token hash and type, then hands over to onSignedIn once', async () => {
    verify.mockResolvedValue(undefined)
    const { onSignedIn } = renderPage(INVITE)
    expect(onSignedIn).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(verify).toHaveBeenCalledOnce()
    expect(verify).toHaveBeenCalledWith('hash-abc', 'invite')
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('passes the magiclink type of a fresh access link', async () => {
    verify.mockResolvedValue(undefined)
    renderPage(MAGIC)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(verify).toHaveBeenCalledWith('hash-abc', 'magiclink')
  })

  it('decodes the token hash before verifying it', async () => {
    verify.mockResolvedValue(undefined)
    renderPage(`?token_hash=${encodeURIComponent('a+b/c=d&e')}&type=invite`)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(verify).toHaveBeenCalledWith('a+b/c=d&e', 'invite')
  })

  it('while it runs the button is disabled and says "Signing in…", and a second click does nothing', async () => {
    let finish!: () => void
    verify.mockReturnValue(new Promise<void>((resolve) => { finish = resolve }))
    const { onSignedIn } = renderPage(INVITE)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))

    const busy = await screen.findByRole('button', { name: 'Signing in…' })
    expect(busy).toBeDisabled()
    expect(screen.queryByRole('button', { name: CONTINUE })).not.toBeInTheDocument()
    await userEvent.click(busy)
    await userEvent.click(busy)
    expect(verify).toHaveBeenCalledOnce()
    expect(onSignedIn).not.toHaveBeenCalled()

    await act(async () => {
      finish()
    })
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce())
    expect(verify).toHaveBeenCalledOnce()
  })
})

describe('AcceptLinkPage network failure (T53.1)', () => {
  it('says so, brings the button back and keeps the token in the address bar, because the link was not spent', async () => {
    verify.mockRejectedValue(new AuthRetryableFetchError('Failed to fetch', 0))
    const { onSignedIn } = renderPage(INVITE)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_ALERT)
    expect(screen.getByRole('button', { name: CONTINUE })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Signing in…' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'This link has expired' })).not.toBeInTheDocument()
    expect(window.location.search).toContain('token_hash=hash-abc')
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('lets the owner try again with the same link', async () => {
    verify.mockRejectedValueOnce(new AuthRetryableFetchError('Failed to fetch', 0)).mockResolvedValueOnce(undefined)
    const { onSignedIn } = renderPage(INVITE)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    await screen.findByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce())
    expect(verify).toHaveBeenCalledTimes(2)
    expect(verify).toHaveBeenLastCalledWith('hash-abc', 'invite')
  })
})

describe('AcceptLinkPage expired link (T53.1)', () => {
  it.each([
    ['an AuthApiError with otp_expired', () => new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired')],
    ['any other error', () => new Error('boom')],
  ])('%s shows the expired state, a way back and no button', async (_name, makeError) => {
    verify.mockRejectedValue(makeError())
    const { onSignedIn } = renderPage(INVITE)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))

    expect(await screen.findByRole('heading', { level: 1, name: 'This link has expired' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED_ALERT)
    expect(screen.getByRole('link', { name: 'Log in with your password' })).toHaveAttribute('href', '/admin/login')
    expect(screen.queryByRole('button', { name: CONTINUE })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Signing in…' })).not.toBeInTheDocument()
    expect(onSignedIn).not.toHaveBeenCalled()
    expect(verify).toHaveBeenCalledOnce()
  })

  it('strips token_hash from the address bar once the link has failed', async () => {
    verify.mockRejectedValue(new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired'))
    renderPage(INVITE)
    expect(window.location.search).toContain('token_hash=hash-abc')
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    await screen.findByRole('heading', { name: 'This link has expired' })
    await waitFor(() => expect(window.location.search).not.toContain('token_hash'))
  })

  it('also shows the expired state for a fresh access link that was already used', async () => {
    verify.mockRejectedValue(new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired'))
    renderPage(MAGIC)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED_ALERT)
    expect(verify).toHaveBeenCalledWith('hash-abc', 'magiclink')
  })
})

describe('AcceptLinkPage invalid link (T53.1)', () => {
  it.each([
    ['no params at all', ''],
    ['no token_hash', '?type=invite'],
    ['a blank token_hash', '?token_hash=%20&type=invite'],
    ['no type', '?token_hash=hash-abc'],
    ['an email_change link, which this page does not take', '?token_hash=hash-abc&type=email_change'],
    ['an unknown type', '?token_hash=hash-abc&type=signup'],
  ])('%s says the link is not valid, offers the password log in and has no button', async (_name, search) => {
    renderPage(search)
    expect(screen.getByRole('heading', { level: 1, name: "This link isn't valid" })).toBeInTheDocument()
    expect(screen.getByText("Open the link in the email we sent you, or reply to it and we'll send a new one.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Log in with your password' })).toHaveAttribute('href', '/admin/login')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'This link has expired' })).not.toBeInTheDocument()
    await settle()
    expect(verify).not.toHaveBeenCalled()
  })
})
