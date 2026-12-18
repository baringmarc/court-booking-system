// T53.1: what /admin/accept reads from its address. Only invite, magiclink and (T53.3) recovery links are accepted.
import { describe, expect, it } from 'vitest'
import { isAcceptPath, isForgotPasswordPath, parseAcceptParams } from './acceptLink'

describe('parseAcceptParams (T53.1)', () => {
  it('reads the token hash and the type of an invite link', () => {
    expect(parseAcceptParams('?token_hash=abc123&type=invite')).toEqual({ tokenHash: 'abc123', type: 'invite' })
  })

  it('reads a fresh access link (magiclink)', () => {
    expect(parseAcceptParams('?token_hash=abc123&type=magiclink')).toEqual({ tokenHash: 'abc123', type: 'magiclink' })
  })

  it('reads a password reset link (recovery, T53.3)', () => {
    expect(parseAcceptParams('?token_hash=abc123&type=recovery')).toEqual({ tokenHash: 'abc123', type: 'recovery' })
  })

  it('reads the recovery link the reset email builds ({{ .RedirectTo }}?token_hash=…&type=recovery), with the hash decoded exactly', () => {
    const link = new URL('https://forty.plotline.fit/admin/accept')
    link.searchParams.set('token_hash', 'r+e/c=ov&ery#1')
    link.searchParams.set('type', 'recovery')
    expect(parseAcceptParams(link.search)).toEqual({ tokenHash: 'r+e/c=ov&ery#1', type: 'recovery' })
  })

  it('works with or without the leading question mark, whatever the param order, for a recovery link too', () => {
    expect(parseAcceptParams('token_hash=abc123&type=recovery')).toEqual({ tokenHash: 'abc123', type: 'recovery' })
    expect(parseAcceptParams('?type=recovery&token_hash=abc123')).toEqual({ tokenHash: 'abc123', type: 'recovery' })
  })

  it('works with or without the leading question mark, whatever the param order', () => {
    expect(parseAcceptParams('token_hash=abc123&type=invite')).toEqual({ tokenHash: 'abc123', type: 'invite' })
    expect(parseAcceptParams('?type=magiclink&token_hash=abc123')).toEqual({ tokenHash: 'abc123', type: 'magiclink' })
  })

  it('decodes the token hash exactly, so +, /, =, & and # survive the round trip', () => {
    const hash = 'a+b/c=d&e#f g'
    const search = `?token_hash=${encodeURIComponent(hash)}&type=invite`
    expect(parseAcceptParams(search)).toEqual({ tokenHash: hash, type: 'invite' })
  })

  it('reads what acceptLinkUrl builds', () => {
    const link = new URL('https://forty.plotline.fit/admin/accept')
    link.searchParams.set('token_hash', 'x+y/z==')
    link.searchParams.set('type', 'magiclink')
    expect(parseAcceptParams(link.search)).toEqual({ tokenHash: 'x+y/z==', type: 'magiclink' })
  })

  it('ignores other params', () => {
    expect(parseAcceptParams('?utm_source=mail&token_hash=abc123&redirect_to=https://evil.test&type=invite&x=1')).toEqual({
      tokenHash: 'abc123',
      type: 'invite',
    })
  })

  it.each([
    ['an empty search', ''],
    ['only a question mark', '?'],
    ['no token_hash', '?type=invite'],
    ['an empty token_hash', '?token_hash=&type=invite'],
    ['a blank token_hash', '?token_hash=%20%20&type=invite'],
    ['a token_hash with no value', '?token_hash&type=invite'],
    ['a recovery link with no token_hash', '?type=recovery'],
    ['a recovery link with an empty token_hash', '?token_hash=&type=recovery'],
    ['a recovery link with a blank token_hash', '?token_hash=%20%20&type=recovery'],
  ])('is null for %s', (_name, search) => {
    expect(parseAcceptParams(search)).toBeNull()
  })

  it.each([
    ['no type', '?token_hash=abc123'],
    ['an empty type', '?token_hash=abc123&type='],
    ['signup', '?token_hash=abc123&type=signup'],
    ['email_change', '?token_hash=abc123&type=email_change'],
    ['an unknown type', '?token_hash=abc123&type=admin'],
  ])('is null for %s', (_name, search) => {
    expect(parseAcceptParams(search)).toBeNull()
  })
})

describe('isAcceptPath (T53.1)', () => {
  it.each([['/admin/accept'], ['/admin/accept/']])('is true for %s', (path) => {
    expect(isAcceptPath(path)).toBe(true)
  })

  it.each([
    ['/'],
    ['/admin'],
    ['/admin/'],
    ['/admin/login'],
    ['/admin/acceptance'],
    ['/admin/accept/x'],
    ['/admin/accept/login'],
    ['/accept'],
    ['/book/admin/accept'],
    ['/admin/settings'],
  ])('is false for %s', (path) => {
    expect(isAcceptPath(path)).toBe(false)
  })
})

// T53.3: the forgot-password page is a standalone page like /admin/accept: main.tsx mounts it before the venue lookup and
// the router, so a draft venue's owner (who sees only "Staff sign in" when signed out) can reach it.
describe('isForgotPasswordPath (T53.3)', () => {
  it.each([['/admin/forgot-password'], ['/admin/forgot-password/']])('is true for %s', (path) => {
    expect(isForgotPasswordPath(path)).toBe(true)
  })

  it.each([
    ['/'],
    ['/admin'],
    ['/admin/'],
    ['/admin/login'],
    ['/admin/accept'],
    ['/forgot-password'],
    ['/admin/forgot-password/x'],
    ['/admin/forgot-passwords'],
    ['/admin/forgot-password-now'],
    ['/admin/forgot'],
    ['/book/admin/forgot-password'],
    ['/admin/settings'],
  ])('is false for %s', (path) => {
    expect(isForgotPasswordPath(path)).toBe(false)
  })

  it('leaves isAcceptPath alone: the forgot page is not the accept page and the other way round', () => {
    expect(isAcceptPath('/admin/forgot-password')).toBe(false)
    expect(isForgotPasswordPath('/admin/accept')).toBe(false)
  })
})
