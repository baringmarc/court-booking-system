import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const resetPasswordForEmail = vi.fn()
vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { resetPasswordForEmail: (...a: unknown[]) => resetPasswordForEmail(...a) } },
}))

import { requestPasswordReset } from './api'

describe('requestPasswordReset (T53.3)', () => {
  beforeEach(() => {
    resetPasswordForEmail.mockReset()
  })

  it('asks Supabase to email a reset link that returns to this origin\'s /admin/accept page, with nothing else in the options', async () => {
    resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
    await expect(requestPasswordReset('ada@example.com')).resolves.toBeUndefined()
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(1)
    expect(resetPasswordForEmail).toHaveBeenCalledWith('ada@example.com', {
      redirectTo: `${window.location.origin}/admin/accept`,
    })
  })

  it('redirects to an absolute /admin/accept URL with no query: the template adds ?token_hash=… itself', async () => {
    resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
    await requestPasswordReset('ada@example.com')
    const options = resetPasswordForEmail.mock.calls[0][1] as { redirectTo: string }
    const target = new URL(options.redirectTo)
    expect(target.pathname).toBe('/admin/accept')
    expect(target.search).toBe('')
    expect(target.hash).toBe('')
    expect(target.origin).toBe(window.location.origin)
  })

  it('passes the address it is given through to Supabase', async () => {
    resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
    await requestPasswordReset('Owner.Name+tag@Example.com')
    expect(resetPasswordForEmail.mock.calls[0][0]).toBe('Owner.Name+tag@Example.com')
  })

  it.each([
    ['a throttled known address', () => new AuthApiError('email rate limit exceeded', 429, 'over_email_send_rate_limit')],
    ['a rejected address', () => new AuthApiError('Unable to validate email address: invalid format', 400, 'validation_failed')],
    ['a network failure', () => new AuthRetryableFetchError('Failed to fetch', 0)],
  ])('throws the AuthError itself for %s, so the page can tell a network failure from the rest', async (_name, makeError) => {
    const err = makeError()
    resetPasswordForEmail.mockResolvedValue({ data: null, error: err })
    await expect(requestPasswordReset('ada@example.com')).rejects.toBe(err)
  })
})
