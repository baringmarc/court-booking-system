// T53.3: the password-reset email links /admin/accept?token_hash=…&type=recovery. Like the invite link, opening it
// verifies nothing (a mail scanner's GET must leave the one-time token alone); the button does. Unlike the invite link, a
// verified recovery link does not sign the owner in yet: the page first asks for a new password (SetPasswordPrompt in
// recovery mode) and only then hands over to onSignedIn. The page is mounted outside the router and every provider.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../auth/api', () => ({ verifyEmailLink: vi.fn(), setPassword: vi.fn() }))

import { setPassword, verifyEmailLink } from '../auth/api'
import { AcceptLinkPage } from './AcceptLinkPage'

const verify = vi.mocked(verifyEmailLink)
const setPasswordMock = vi.mocked(setPassword)

const RECOVERY = '?token_hash=hash-abc&type=recovery'
const CONTINUE = 'Continue to reset your password'
const SAVE = 'Save new password'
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

async function fillNewPassword(password: string, confirm = password) {
  await userEvent.type(screen.getByLabelText('New password'), password)
  await userEvent.type(screen.getByLabelText('Confirm password'), confirm)
}

/** Opens the recovery link and presses its button, which verifies it; waits for the new-password step. */
async function reachNewPasswordStep(onSignedIn: () => void = vi.fn()) {
  verify.mockResolvedValue(undefined)
  renderPage(RECOVERY, onSignedIn)
  await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
  await screen.findByRole('heading', { level: 1, name: 'Choose a new password' })
  return { onSignedIn }
}

beforeEach(() => {
  verify.mockReset()
  setPasswordMock.mockReset()
  window.history.replaceState(null, '', '/')
})

describe('AcceptLinkPage recovery link, ready state (T53.3)', () => {
  it('asks to continue and choose a new password, with one button', () => {
    renderPage(RECOVERY)
    expect(screen.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeInTheDocument()
    expect(screen.getByText('Tap the button to continue and choose a new password.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: CONTINUE })).toBeEnabled()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Continue to your venue admin' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: "This link isn't valid" })).not.toBeInTheDocument()
  })

  it('verifies nothing on load and leaves the token in the address bar, so a reload keeps an unspent link', async () => {
    renderPage(RECOVERY)
    await settle()
    expect(verify).not.toHaveBeenCalled()
    expect(setPasswordMock).not.toHaveBeenCalled()
    expect(window.location.search).toBe(RECOVERY)
    expect(screen.getByRole('button', { name: CONTINUE })).toBeInTheDocument()
  })

  it('reads the link from window.location.search when no search is passed', async () => {
    window.history.replaceState(null, '', `/admin/accept${RECOVERY}`)
    verify.mockResolvedValue(undefined)
    render(<AcceptLinkPage onSignedIn={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(verify).toHaveBeenCalledWith('hash-abc', 'recovery')
  })

  it('keeps the invite and access links as they were (their own heading, copy and button)', () => {
    renderPage('?token_hash=hash-abc&type=invite')
    expect(screen.getByRole('heading', { level: 1, name: 'Set up your Plotline account' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue to your venue admin' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: CONTINUE })).not.toBeInTheDocument()
  })
})

describe('AcceptLinkPage recovery link, verifying (T53.3)', () => {
  it('the button verifies once with the token hash and the recovery type, and does not sign in yet', async () => {
    const { onSignedIn } = await reachNewPasswordStep()
    expect(verify).toHaveBeenCalledTimes(1)
    expect(verify).toHaveBeenCalledWith('hash-abc', 'recovery')
    await settle()
    expect(onSignedIn).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('decodes the token hash before verifying it', async () => {
    verify.mockResolvedValue(undefined)
    renderPage(`?token_hash=${encodeURIComponent('a+b/c=d&e')}&type=recovery`)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(verify).toHaveBeenCalledWith('a+b/c=d&e', 'recovery')
  })

  it('while it runs the single button is disabled and a second click verifies nothing more', async () => {
    let finish!: () => void
    verify.mockReturnValue(new Promise<void>((resolve) => { finish = resolve }))
    const { onSignedIn } = renderPage(RECOVERY)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))

    await waitFor(() => expect(screen.getByRole('button')).toBeDisabled())
    const busy = screen.getByRole('button')
    await userEvent.click(busy)
    await userEvent.click(busy)
    expect(verify).toHaveBeenCalledTimes(1)
    expect(onSignedIn).not.toHaveBeenCalled()

    await act(async () => {
      finish()
    })
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument()
    expect(verify).toHaveBeenCalledTimes(1)
  })
})

describe('AcceptLinkPage recovery link, choosing the new password (T53.3)', () => {
  it('shows the new-password step with no way to skip it', async () => {
    await reachNewPasswordStep()
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Reset your password' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('New password')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirm password')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: SAVE })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: CONTINUE })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'This link has expired' })).not.toBeInTheDocument()
  })

  it('takes token_hash out of the address bar once the link is verified, and stays on /admin/accept', async () => {
    await reachNewPasswordStep()
    expect(window.location.search).toBe('')
    expect(window.location.pathname).toBe('/admin/accept')
    expect(window.location.href).not.toContain('token_hash')
  })

  it('saving calls setPassword with the new password after the link was verified, then hands over to onSignedIn once', async () => {
    setPasswordMock.mockResolvedValue(undefined)
    const { onSignedIn } = await reachNewPasswordStep()
    await fillNewPassword('longenough1')
    expect(onSignedIn).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: SAVE }))

    expect(setPasswordMock).toHaveBeenCalledTimes(1)
    expect(setPasswordMock).toHaveBeenCalledWith('longenough1')
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1))
    expect(verify).toHaveBeenCalledTimes(1)
    expect(verify.mock.invocationCallOrder[0]).toBeLessThan(setPasswordMock.mock.invocationCallOrder[0])
    expect(setPasswordMock.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(onSignedIn).mock.invocationCallOrder[0])
  })

  it('mismatching passwords say so and neither save nor hand over', async () => {
    const { onSignedIn } = await reachNewPasswordStep()
    await fillNewPassword('longenough1', 'different123')
    await userEvent.click(screen.getByRole('button', { name: SAVE }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match')
    expect(setPasswordMock).not.toHaveBeenCalled()
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('a password under 8 characters says so and neither saves nor hands over', async () => {
    const { onSignedIn } = await reachNewPasswordStep()
    await fillNewPassword('short12')
    await userEvent.click(screen.getByRole('button', { name: SAVE }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Use at least 8 characters')
    expect(setPasswordMock).not.toHaveBeenCalled()
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('a refused password shows the error, stays on this step without verifying again, and a second try finishes', async () => {
    setPasswordMock
      .mockRejectedValueOnce(new Error('New password should be different from the old password.'))
      .mockResolvedValueOnce(undefined)
    const { onSignedIn } = await reachNewPasswordStep()
    await fillNewPassword('longenough1')
    await userEvent.click(screen.getByRole('button', { name: SAVE }))

    expect(await screen.findByRole('alert')).toHaveTextContent('New password should be different from the old password.')
    expect(onSignedIn).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'This link has expired' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: SAVE }))
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1))
    expect(setPasswordMock).toHaveBeenCalledTimes(2)
    expect(verify).toHaveBeenCalledTimes(1)
  })
})

describe('AcceptLinkPage recovery link, failures (T53.3)', () => {
  it.each([
    ['an AuthApiError with otp_expired', () => new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired')],
    ['any other error', () => new Error('boom')],
  ])('%s shows the expired state, a way back and no button, and never reaches the new-password step', async (_name, makeError) => {
    verify.mockRejectedValue(makeError())
    const { onSignedIn } = renderPage(RECOVERY)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))

    expect(await screen.findByRole('heading', { level: 1, name: 'This link has expired' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED_ALERT)
    expect(screen.getByRole('link', { name: 'Log in with your password' })).toHaveAttribute('href', '/admin/login')
    expect(screen.queryByRole('button', { name: CONTINUE })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Choose a new password' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
    expect(onSignedIn).not.toHaveBeenCalled()
    expect(setPasswordMock).not.toHaveBeenCalled()
    expect(verify).toHaveBeenCalledTimes(1)
    expect(verify).toHaveBeenCalledWith('hash-abc', 'recovery')
  })

  it('strips token_hash from the address bar once the link has failed', async () => {
    verify.mockRejectedValue(new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired'))
    renderPage(RECOVERY)
    expect(window.location.search).toContain('token_hash=hash-abc')
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    await screen.findByRole('heading', { name: 'This link has expired' })
    await waitFor(() => expect(window.location.search).not.toContain('token_hash'))
    expect(window.location.pathname).toBe('/admin/accept')
  })

  it('a network failure says so, brings the button back and keeps the token, because the link was not spent', async () => {
    verify.mockRejectedValue(new AuthRetryableFetchError('Failed to fetch', 0))
    const { onSignedIn } = renderPage(RECOVERY)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_ALERT)
    expect(screen.getByRole('button', { name: CONTINUE })).toBeEnabled()
    expect(screen.queryByRole('heading', { name: 'This link has expired' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Choose a new password' })).not.toBeInTheDocument()
    expect(window.location.search).toContain('token_hash=hash-abc')
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('after a network failure the same link tries again and reaches the new-password step', async () => {
    verify.mockRejectedValueOnce(new AuthRetryableFetchError('Failed to fetch', 0)).mockResolvedValueOnce(undefined)
    renderPage(RECOVERY)
    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    await screen.findByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: CONTINUE }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument()
    expect(verify).toHaveBeenCalledTimes(2)
    expect(verify).toHaveBeenLastCalledWith('hash-abc', 'recovery')
    expect(window.location.search).toBe('')
  })
})

describe('AcceptLinkPage invite and access links still sign in at once (T53.3)', () => {
  it.each([['invite'], ['magiclink']])('a %s link hands over after verifying, with no new-password step', async (type) => {
    verify.mockResolvedValue(undefined)
    const { onSignedIn } = renderPage(`?token_hash=hash-abc&type=${type}`)
    await userEvent.click(screen.getByRole('button', { name: 'Continue to your venue admin' }))
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1))
    expect(verify).toHaveBeenCalledWith('hash-abc', type)
    expect(screen.queryByRole('heading', { name: 'Choose a new password' })).not.toBeInTheDocument()
    expect(setPasswordMock).not.toHaveBeenCalled()
  })
})
