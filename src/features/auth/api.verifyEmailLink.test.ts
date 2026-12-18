import { beforeEach, describe, expect, it, vi } from 'vitest'

const verifyOtp = vi.fn()
vi.mock('../../lib/supabase', () => ({ supabase: { auth: { verifyOtp: (...a: unknown[]) => verifyOtp(...a) } } }))

import { verifyEmailLink } from './api'

describe('verifyEmailLink (T53.1)', () => {
  beforeEach(() => {
    verifyOtp.mockReset()
  })

  it('signs in through supabase.auth.verifyOtp with the token hash and the type, nothing else', async () => {
    verifyOtp.mockResolvedValue({ data: { session: { access_token: 'a' }, user: { id: 'u1' } }, error: null })
    await expect(verifyEmailLink('hash-1', 'invite')).resolves.toBeUndefined()
    expect(verifyOtp).toHaveBeenCalledTimes(1)
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-1', type: 'invite' })
  })

  it('passes the magiclink type through', async () => {
    verifyOtp.mockResolvedValue({ data: { session: { access_token: 'a' }, user: { id: 'u1' } }, error: null })
    await verifyEmailLink('hash-2', 'magiclink')
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-2', type: 'magiclink' })
  })

  it('passes the recovery type of a password reset link through (T53.3)', async () => {
    verifyOtp.mockResolvedValue({ data: { session: { access_token: 'a' }, user: { id: 'u1' } }, error: null })
    await expect(verifyEmailLink('hash-3', 'recovery')).resolves.toBeUndefined()
    expect(verifyOtp).toHaveBeenCalledTimes(1)
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-3', type: 'recovery' })
  })

  it('throws the AuthError itself when Supabase rejects the link, so the page can tell a network failure from an expired link', async () => {
    const err = Object.assign(new Error('Email link is invalid or has expired'), { status: 403, code: 'otp_expired' })
    verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: err })
    await expect(verifyEmailLink('hash-1', 'invite')).rejects.toBe(err)
  })

  it('throws an Error when there is no error but no session either', async () => {
    verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: null })
    const outcome = verifyEmailLink('hash-1', 'invite')
    await expect(outcome).rejects.toBeInstanceOf(Error)
  })
})
