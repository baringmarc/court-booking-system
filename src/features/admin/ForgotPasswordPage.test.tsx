// T53.3: /admin/forgot-password is Plotline's own page, mounted by main.tsx outside the router and every provider (like
// /admin/accept), so it renders bare here and its link is a plain anchor. Supabase answers a throttled request (429) only
// for an address that has an account, so every error except a network failure says the same thing as success: any other
// message would tell a visitor whether an address is registered.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../auth/api', () => ({ requestPasswordReset: vi.fn() }))

import { requestPasswordReset } from '../auth/api'
import { ForgotPasswordPage } from './ForgotPasswordPage'

const request = vi.mocked(requestPasswordReset)

const GENERIC = 'If that email has an account, a reset link is on its way.'
const NETWORK = "We couldn't send the email. Check your connection and try again."
const SUBMIT = 'Email me a reset link'

async function submit(email: string) {
  const field = screen.getByLabelText('Email')
  await userEvent.clear(field)
  await userEvent.type(field, email)
  await userEvent.click(screen.getByRole('button', { name: SUBMIT }))
}

beforeEach(() => {
  request.mockReset()
})

describe('ForgotPasswordPage form (T53.3)', () => {
  it('asks for an email on a page of its own: heading, one required email field, the submit button and a way back', () => {
    render(<ForgotPasswordPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeInTheDocument()
    const field = screen.getByLabelText('Email')
    expect(field).toHaveAttribute('type', 'email')
    expect(field).toBeRequired()
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(screen.getByRole('button', { name: SUBMIT })).toBeEnabled()
    const back = screen.getByRole('link', { name: 'Back to log in' })
    expect(back).toHaveAttribute('href', '/admin/login')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends nothing on load', async () => {
    render(<ForgotPasswordPage />)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('submitting calls requestPasswordReset once with the address typed', async () => {
    request.mockResolvedValue(undefined)
    render(<ForgotPasswordPage />)
    await submit('ada@example.com')
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('ada@example.com')
  })

  it('trims the address before sending it', async () => {
    request.mockResolvedValue(undefined)
    render(<ForgotPasswordPage />)
    await userEvent.type(screen.getByLabelText('Email'), '  ada@example.com  ')
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }))
    expect(request).toHaveBeenCalledWith('ada@example.com')
  })

  it('while the request runs the button is disabled and says "Sending…", and a second click sends nothing more', async () => {
    let finish!: () => void
    request.mockReturnValue(new Promise<void>((resolve) => { finish = resolve }))
    render(<ForgotPasswordPage />)
    await submit('ada@example.com')

    const busy = await screen.findByRole('button', { name: 'Sending…' })
    expect(busy).toBeDisabled()
    expect(screen.queryByRole('button', { name: SUBMIT })).not.toBeInTheDocument()
    await userEvent.click(busy)
    await userEvent.click(busy)
    expect(request).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    await act(async () => {
      finish()
    })
    expect(await screen.findByRole('status')).toHaveTextContent(GENERIC)
    expect(request).toHaveBeenCalledTimes(1)
  })
})

describe('ForgotPasswordPage answers (T53.3)', () => {
  it('success: says a reset link is on its way, in a status, with no alert', async () => {
    request.mockResolvedValue(undefined)
    render(<ForgotPasswordPage />)
    await submit('ada@example.com')

    const status = await screen.findByRole('status')
    expect(status.textContent?.trim()).toBe(GENERIC)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(NETWORK)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to log in' })).toHaveAttribute('href', '/admin/login')
  })

  // The same words for every failure that isn't a network failure, so the page never reveals whether the account exists.
  it.each([
    ['a throttled known address (429 over_email_send_rate_limit)', () => new AuthApiError('email rate limit exceeded', 429, 'over_email_send_rate_limit')],
    ['another AuthApiError (400 validation_failed)', () => new AuthApiError('Unable to validate email address: invalid format', 400, 'validation_failed')],
    ['a server error (500)', () => new AuthApiError('Error sending recovery email', 500, 'unexpected_failure')],
    ['a generic Error', () => new Error('boom')],
  ])('%s shows exactly the success text, in a status, and no alert', async (_name, makeError) => {
    request.mockRejectedValue(makeError())
    render(<ForgotPasswordPage />)
    await submit('ada@example.com')

    const status = await screen.findByRole('status')
    expect(status.textContent?.trim()).toBe(GENERIC)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(NETWORK)).not.toBeInTheDocument()
    expect(screen.queryByText(/rate limit|exceeded|boom|invalid|unexpected|error sending/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to log in' })).toHaveAttribute('href', '/admin/login')
  })

  it('a network failure says the email was not sent, in an alert, and not the success text', async () => {
    request.mockRejectedValue(new AuthRetryableFetchError('Failed to fetch', 0))
    render(<ForgotPasswordPage />)
    await submit('ada@example.com')

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText(GENERIC)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: SUBMIT })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Sending…' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to log in' })).toHaveAttribute('href', '/admin/login')
  })

  it('after a network failure the visitor can try again, and the alert gives way to the success text', async () => {
    request.mockRejectedValueOnce(new AuthRetryableFetchError('Failed to fetch', 0)).mockResolvedValueOnce(undefined)
    render(<ForgotPasswordPage />)
    await submit('ada@example.com')
    await screen.findByRole('alert')

    await submit('ada@example.com')
    expect(await screen.findByRole('status')).toHaveTextContent(GENERIC)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(request).toHaveBeenCalledTimes(2)
  })
})
