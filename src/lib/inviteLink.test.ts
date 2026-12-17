import { afterEach, describe, expect, it, vi } from 'vitest'
import { consumeExpiredLink, consumeInviteLink, isExpiredLinkHash, isExpiredLinkSearch, isInviteCallback, parseInviteHash } from './inviteLink'

const HASH = '#access_token=acc.tok.en&expires_at=1&expires_in=3600&refresh_token=ref123&sb=&token_type=bearer&type=invite'

describe('parseInviteHash (T14.5c)', () => {
  it('reads the tokens of an invite link', () => {
    expect(parseInviteHash(HASH)).toEqual({ accessToken: 'acc.tok.en', refreshToken: 'ref123' })
  })
  it('reads the tokens of a resent sign-in link', () => {
    expect(parseInviteHash(HASH.replace('type=invite', 'type=magiclink'))).toEqual({ accessToken: 'acc.tok.en', refreshToken: 'ref123' })
  })
  it('ignores other link types, missing tokens and empty hashes', () => {
    expect(parseInviteHash(HASH.replace('type=invite', 'type=recovery'))).toBeNull()
    expect(parseInviteHash('#access_token=a&type=invite')).toBeNull()
    expect(parseInviteHash('#refresh_token=r&type=invite')).toBeNull()
    expect(parseInviteHash('#type=invite')).toBeNull()
    expect(parseInviteHash('')).toBeNull()
    expect(parseInviteHash('#some-anchor')).toBeNull()
  })
})

describe('isInviteCallback', () => {
  it('is true only for the params of an invite link', () => {
    expect(isInviteCallback({ access_token: 'a', refresh_token: 'r', type: 'invite' })).toBe(true)
    expect(isInviteCallback({ access_token: 'a', refresh_token: 'r', type: 'magiclink' })).toBe(true)
    expect(isInviteCallback({ access_token: 'a', refresh_token: 'r', type: 'recovery' })).toBe(false)
    expect(isInviteCallback({ code: 'abc' })).toBe(false)
  })
})

describe('consumeInviteLink', () => {
  function setup(hash: string) {
    const setSession = vi.fn().mockResolvedValue({ error: null })
    const replaceState = vi.fn()
    const loc = { hash, pathname: '/admin', search: '?x=1' }
    return { setSession, replaceState, run: () => consumeInviteLink({ auth: { setSession } }, loc, { replaceState }) }
  }

  it('signs in with the link tokens and strips them from the address bar', async () => {
    const t = setup(HASH)
    await t.run()
    expect(t.setSession).toHaveBeenCalledWith({ access_token: 'acc.tok.en', refresh_token: 'ref123' })
    expect(t.replaceState).toHaveBeenCalledWith(null, '', '/admin?x=1')
  })
  it('does nothing for a page without an invite link', async () => {
    const t = setup('')
    await t.run()
    expect(t.setSession).not.toHaveBeenCalled()
    expect(t.replaceState).not.toHaveBeenCalled()
  })
  it('never throws: a failed sign-in still strips the tokens', async () => {
    const t = setup(HASH)
    t.setSession.mockRejectedValue(new Error('network'))
    await expect(t.run()).resolves.toBeUndefined()
    expect(t.replaceState).toHaveBeenCalledWith(null, '', '/admin?x=1')
  })
})

// T53.2: a link already sent goes through Supabase's verify endpoint; a used or expired one comes back to /admin with
// `#error=access_denied&error_code=otp_expired&error_description=…&sb=`, which nothing shows. main.tsx turns it into
// /admin/login?link=expired before render.
const EXPIRED_HASH = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb='

describe('isExpiredLinkHash (T53.2)', () => {
  it('is true for the hash Supabase sends back for a used or expired link', () => {
    expect(isExpiredLinkHash(EXPIRED_HASH)).toBe(true)
  })
  it('reads the params with or without the leading #', () => {
    expect(isExpiredLinkHash(EXPIRED_HASH.slice(1))).toBe(true)
    expect(isExpiredLinkHash('#error_code=otp_expired')).toBe(true)
  })
  it('finds error_code wherever it sits among the params', () => {
    expect(isExpiredLinkHash('#sb=&error_description=Email+link+is+invalid&error_code=otp_expired&error=access_denied')).toBe(true)
  })
  it('is false for a valid invite hash, which consumeInviteLink handles', () => {
    expect(isExpiredLinkHash(HASH)).toBe(false)
    expect(isExpiredLinkHash(HASH.replace('type=invite', 'type=magiclink'))).toBe(false)
  })
  it('is false for another error_code', () => {
    expect(isExpiredLinkHash('#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed&sb=')).toBe(false)
    expect(isExpiredLinkHash('#error=server_error&error_code=unexpected_failure&sb=')).toBe(false)
  })
  it('is false for an error without an error_code', () => {
    expect(isExpiredLinkHash('#error=access_denied&error_description=Email+link+is+invalid+or+has+expired&sb=')).toBe(false)
  })
  it('is false when the code only contains otp_expired', () => {
    expect(isExpiredLinkHash('#error_code=otp_expired_soon')).toBe(false)
    expect(isExpiredLinkHash('#error_code=not_otp_expired')).toBe(false)
    expect(isExpiredLinkHash('#error_description=otp_expired')).toBe(false)
  })
  it('is false for an empty hash and a plain anchor', () => {
    expect(isExpiredLinkHash('')).toBe(false)
    expect(isExpiredLinkHash('#')).toBe(false)
    expect(isExpiredLinkHash('#some-anchor')).toBe(false)
  })
})

describe('consumeExpiredLink (T53.2)', () => {
  function setup(hash: string, pathname: string, search = '') {
    const replaceState = vi.fn()
    return { replaceState, run: () => consumeExpiredLink({ hash, pathname, search }, { replaceState }) }
  }

  it('on /admin: replaces the URL once with the login page and returns it', () => {
    const t = setup(EXPIRED_HASH, '/admin')
    expect(t.run()).toBe('/admin/login?link=expired')
    expect(t.replaceState).toHaveBeenCalledTimes(1)
    expect(t.replaceState).toHaveBeenCalledWith(null, '', '/admin/login?link=expired')
  })
  it('keeps the other query params (the venue override) and adds link=expired', () => {
    const t = setup(EXPIRED_HASH, '/admin', '?venue=bay-courts')
    expect(t.run()).toBe('/admin/login?venue=bay-courts&link=expired')
    expect(t.replaceState).toHaveBeenCalledWith(null, '', '/admin/login?venue=bay-courts&link=expired')
  })
  it('does not carry the hash over, so no error is left in the address bar', () => {
    const url = setup(EXPIRED_HASH, '/admin', '?venue=bay-courts').run()
    expect(url).not.toContain('#')
    expect(url).not.toContain('error')
    expect(url).not.toContain('otp_expired')
  })
  it('sets link to expired when the search already has one, without duplicating it', () => {
    expect(setup(EXPIRED_HASH, '/admin', '?link=expired').run()).toBe('/admin/login?link=expired')
    const params = new URL(setup(EXPIRED_HASH, '/admin', '?link=other&venue=bay-courts').run()!, 'http://x.test').searchParams
    expect(params.getAll('link')).toEqual(['expired'])
    expect(params.get('venue')).toBe('bay-courts')
  })
  it.each(['/admin/', '/admin/login', '/admin/bookings', '/admin/settings/payments'])('also on %s (any /admin path)', (pathname) => {
    const t = setup(EXPIRED_HASH, pathname, '?x=1')
    expect(t.run()).toBe('/admin/login?x=1&link=expired')
    expect(t.replaceState).toHaveBeenCalledTimes(1)
  })
  it.each(['/', '/me/bookings', '/book', '/administrator', '/adminx/login', '/venues/admin'])('leaves the same hash alone on %s', (pathname) => {
    const t = setup(EXPIRED_HASH, pathname, '?venue=bay-courts')
    expect(t.run()).toBeNull()
    expect(t.replaceState).not.toHaveBeenCalled()
  })
  it.each([
    ['no hash', ''],
    ['a plain anchor', '#some-anchor'],
    ['a valid invite hash', HASH],
    ['another error_code', '#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed&sb='],
    ['an error without an error_code', '#error=access_denied&error_description=denied&sb='],
  ])('leaves %s alone on /admin', (_name, hash) => {
    const t = setup(hash, '/admin', '?venue=bay-courts')
    expect(t.run()).toBeNull()
    expect(t.replaceState).not.toHaveBeenCalled()
  })
  it('is synchronous', () => {
    const result = setup(EXPIRED_HASH, '/admin').run()
    expect(result).not.toBeInstanceOf(Promise)
    expect(typeof result).toBe('string')
  })
  it('never throws, even when the history refuses the change', () => {
    const replaceState = vi.fn(() => {
      throw new Error('SecurityError')
    })
    expect(() => consumeExpiredLink({ hash: EXPIRED_HASH, pathname: '/admin', search: '' }, { replaceState })).not.toThrow()
  })

  describe("with the page's own location and history", () => {
    afterEach(() => {
      window.history.replaceState(null, '', '/')
    })

    it('rewrites the address bar: login path, venue param kept, link=expired added, no hash', () => {
      window.history.replaceState(null, '', `/admin?venue=bay-courts${EXPIRED_HASH}`)
      expect(consumeExpiredLink()).toBe('/admin/login?venue=bay-courts&link=expired')
      expect(window.location.pathname).toBe('/admin/login')
      expect(window.location.search).toBe('?venue=bay-courts&link=expired')
      expect(window.location.hash).toBe('')
    })
    it('leaves the address bar alone off /admin', () => {
      window.history.replaceState(null, '', `/me/bookings${EXPIRED_HASH}`)
      expect(consumeExpiredLink()).toBeNull()
      expect(window.location.pathname).toBe('/me/bookings')
      expect(window.location.hash).toBe(EXPIRED_HASH)
    })
  })
})

describe('isExpiredLinkSearch (T53.2)', () => {
  it('is true for link=expired, with or without the leading ?', () => {
    expect(isExpiredLinkSearch('?link=expired')).toBe(true)
    expect(isExpiredLinkSearch('link=expired')).toBe(true)
  })
  it('is true when other params come before or after it', () => {
    expect(isExpiredLinkSearch('?venue=bay-courts&link=expired')).toBe(true)
    expect(isExpiredLinkSearch('?link=expired&venue=bay-courts')).toBe(true)
  })
  it('is false for another value, another name, no link param and an empty search', () => {
    expect(isExpiredLinkSearch('?link=other')).toBe(false)
    expect(isExpiredLinkSearch('?link=expiredd')).toBe(false)
    expect(isExpiredLinkSearch('?mylink=expired')).toBe(false)
    expect(isExpiredLinkSearch('?venue=bay-courts')).toBe(false)
    expect(isExpiredLinkSearch('?')).toBe(false)
    expect(isExpiredLinkSearch('')).toBe(false)
  })
})
