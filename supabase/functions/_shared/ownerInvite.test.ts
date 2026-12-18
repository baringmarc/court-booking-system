import { describe, expect, it } from 'vitest'
import { acceptLinkUrl, inviteOutcome, inviteRedirectTo, normalizeInviteEmail, ownerEmail, parseInviteBody } from './ownerInvite.ts'

const ROOT = 'plotline.fit'
const ALLOW = 'http://localhost:5173,https://court-booking-system.vercel.app'
const VENUE = '3f2b8c1e-9d4a-4c55-8a1b-0123456789ab'

describe('normalizeInviteEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeInviteEmail('  Owner@Example.COM ')).toBe('owner@example.com')
  })
  it.each([[''], ['   '], ['no-at-sign'], ['a@b'], ['a b@example.com'], ['@example.com'], ['a@@example.com']])(
    'rejects %j',
    (v) => expect(normalizeInviteEmail(v)).toBeNull(),
  )
  it.each([[null], [undefined], [42], [{}], [['a@b.co']]])('rejects non-string %j', (v) =>
    expect(normalizeInviteEmail(v)).toBeNull(),
  )
  it('accepts 254 characters and rejects 255', () => {
    const at = (n: number) => `${'a'.repeat(n - '@example.com'.length)}@example.com`
    expect(normalizeInviteEmail(at(254))).toBe(at(254))
    expect(normalizeInviteEmail(at(255))).toBeNull()
  })
})

describe('inviteRedirectTo', () => {
  const base = { slug: 'claudex-courts', origin: null, rootDomain: ROOT, allowList: ALLOW }
  it('is the venue subdomain plus /admin', () => {
    expect(inviteRedirectTo(base)).toBe('https://claudex-courts.plotline.fit/admin')
  })
  it('uses the first allow-list site when there is no root domain (local)', () => {
    expect(inviteRedirectTo({ ...base, rootDomain: undefined })).toBe('http://localhost:5173/admin')
  })
  it('honours an exact allow-list origin, without doubling a trailing slash', () => {
    expect(inviteRedirectTo({ ...base, origin: 'https://court-booking-system.vercel.app/' })).toBe(
      'https://court-booking-system.vercel.app/admin',
    )
  })
  it('never follows a foreign origin', () => {
    expect(inviteRedirectTo({ ...base, origin: 'https://evil.com' })).toBe('https://claudex-courts.plotline.fit/admin')
  })
  it('is null when there is no base', () => {
    expect(inviteRedirectTo({ slug: null, origin: null, rootDomain: undefined, allowList: undefined })).toBeNull()
    expect(inviteRedirectTo({ slug: 'www', origin: null, rootDomain: ROOT, allowList: '' })).toBeNull()
  })
})

describe('parseInviteBody', () => {
  it('accepts a uuid and an email, normalizing the email', () => {
    expect(parseInviteBody({ venue_id: VENUE, email: ' Owner@Example.com ' })).toEqual({
      ok: true,
      venueId: VENUE,
      email: 'owner@example.com',
      role: 'owner',
    })
  })
  it.each([
    ['not an object', null],
    ['a string', 'x'],
    ['no venue_id', { email: 'a@b.co' }],
    ['venue_id not a uuid', { venue_id: 'claudex', email: 'a@b.co' }],
    ['venue_id not a string', { venue_id: 5, email: 'a@b.co' }],
    ['no email', { venue_id: VENUE }],
    ['bad email', { venue_id: VENUE, email: 'nope' }],
  ])('rejects %s with invalid_input', (_n, body) => {
    expect(parseInviteBody(body)).toEqual({ ok: false, error: 'invalid_input' })
  })
})

describe('inviteOutcome', () => {
  it('invites only when the email has no account', () => {
    expect(inviteOutcome(null)).toEqual({ invite: true })
    expect(inviteOutcome('00000000-0000-0000-0000-0000000057a1')).toEqual({ invite: false })
  })
})

// T53.1: the invite and fresh-link buttons open Plotline's own /admin/accept page, never Supabase's verify endpoint, so
// a mail scanner's GET can't use the one-time token up.
describe('acceptLinkUrl (T53.1)', () => {
  const ADMIN = 'https://claudex-courts.plotline.fit/admin'
  const HASH = '3f9a6c0e5d1b47a8b2c4e6f80a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d'

  it('is the venue admin url plus /accept, with the token hash and the type', () => {
    expect(acceptLinkUrl(ADMIN, HASH, 'invite')).toBe(`${ADMIN}/accept?token_hash=${HASH}&type=invite`)
    expect(acceptLinkUrl(ADMIN, HASH, 'magiclink')).toBe(`${ADMIN}/accept?token_hash=${HASH}&type=magiclink`)
  })

  it('is built from what inviteRedirectTo returns, keeping the venue origin and the /admin path', () => {
    const site = { slug: 'forty', origin: null, rootDomain: ROOT, allowList: ALLOW }
    const link = acceptLinkUrl(inviteRedirectTo(site)!, HASH, 'invite')!
    const url = new URL(link)
    expect(url.origin).toBe('https://forty.plotline.fit')
    expect(url.pathname).toBe('/admin/accept')
  })

  it('keeps a local origin with its port', () => {
    const link = acceptLinkUrl('http://localhost:5173/admin', HASH, 'magiclink')!
    const url = new URL(link)
    expect(url.origin).toBe('http://localhost:5173')
    expect(url.pathname).toBe('/admin/accept')
    expect(url.searchParams.get('type')).toBe('magiclink')
  })

  it.each([
    ['plus, slash and equals', 'a+b/c=d=='],
    ['an ampersand', 'abc&type=recovery&x=1'],
    ['a hash sign', 'abc#fragment'],
    ['a space and a percent sign', 'ab c%2Fd'],
    ['a question mark and a non-ascii letter', 'a?bé'],
  ])('encodes a token hash with %s so it reads back unchanged', (_name, hash) => {
    const link = acceptLinkUrl(ADMIN, hash, 'invite')!
    const url = new URL(link)
    expect(url.searchParams.get('token_hash')).toBe(hash)
    expect(url.searchParams.get('type')).toBe('invite')
    expect([...url.searchParams.keys()]).toEqual(['token_hash', 'type'])
    expect(url.hash).toBe('')
    expect(url.pathname).toBe('/admin/accept')
    expect(url.origin).toBe('https://claudex-courts.plotline.fit')
  })

  it.each([[''], ['   '], ['\t\n']])('is null for a blank token hash %j', (hash) => {
    expect(acceptLinkUrl(ADMIN, hash, 'invite')).toBeNull()
  })

  it.each([['recovery'], ['signup'], ['email'], ['email_change'], [''], ['Invite'], ['invite '], ['magic link']])(
    'is null for the type %j: only invite and magiclink are accepted',
    (type) => {
      expect(acceptLinkUrl(ADMIN, HASH, type)).toBeNull()
    },
  )

  it.each([[''], ['not a url'], ['/admin'], ['admin']])('is null when the admin url %j does not parse', (adminUrl) => {
    expect(acceptLinkUrl(adminUrl, HASH, 'invite')).toBeNull()
  })

  it('never points at the Supabase verify endpoint', () => {
    for (const type of ['invite', 'magiclink']) {
      expect(acceptLinkUrl(ADMIN, HASH, type)).not.toContain('/auth/v1/verify')
    }
  })

  it('goes into the owner and staff invite and fresh-link emails as the button link, with no verify link anywhere', () => {
    const site = { slug: 'forty', origin: null, rootDomain: ROOT, allowList: ALLOW }
    const adminUrl = inviteRedirectTo(site)!
    for (const [kind, type] of [['invite', 'invite'], ['link', 'magiclink']] as const) {
      const link = acceptLinkUrl(adminUrl, HASH, type)!
      for (const role of ['owner', 'staff'] as const) {
        const mail = ownerEmail({ kind, role, venueName: 'Forty Courts', venueUrl: adminUrl, link, venueStatus: 'draft' })
        expect(mail.text).toContain(link)
        expect(mail.html).toContain(`href="${link.replaceAll('&', '&amp;')}"`)
        expect(mail.text).not.toContain('/auth/v1/verify')
        expect(mail.html).not.toContain('/auth/v1/verify')
      }
    }
  })
})
