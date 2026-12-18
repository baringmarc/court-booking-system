import { describe, expect, it } from 'vitest'
import { mergeMemberRole, ownerEmail, parseInviteBody, type MemberRole } from './ownerInvite.ts'

const VENUE_ID = '3f2b8c1e-9d4a-4c55-8a1b-0123456789ab'

describe('parseInviteBody role (T24.1)', () => {
  it('defaults an absent role to owner', () => {
    expect(parseInviteBody({ venue_id: VENUE_ID, email: 'a@b.co' })).toEqual({
      ok: true,
      venueId: VENUE_ID,
      email: 'a@b.co',
      role: 'owner',
    })
  })
  it.each<MemberRole>(['owner', 'staff'])('accepts role %s', (role) => {
    expect(parseInviteBody({ venue_id: VENUE_ID, email: 'a@b.co', role })).toEqual({
      ok: true,
      venueId: VENUE_ID,
      email: 'a@b.co',
      role,
    })
  })
  it.each([[null], [5], ['admin'], ['Staff'], ['OWNER'], [''], [' staff'], [{}], [['staff']]])(
    'rejects role %j with invalid_input',
    (role) => {
      expect(parseInviteBody({ venue_id: VENUE_ID, email: 'a@b.co', role })).toEqual({ ok: false, error: 'invalid_input' })
    },
  )
})

describe('mergeMemberRole (T24.1)', () => {
  it.each<[MemberRole | null, MemberRole, MemberRole]>([
    [null, 'owner', 'owner'],
    [null, 'staff', 'staff'],
    ['staff', 'owner', 'owner'],
    ['owner', 'staff', 'owner'],
    ['owner', 'owner', 'owner'],
    ['staff', 'staff', 'staff'],
  ])('existing %s + requested %s => %s', (existing, requested, expected) => {
    expect(mergeMemberRole(existing, requested)).toBe(expected)
  })
})

const GUIDE = 'https://drive.google.com/file/d/1MLtcztFnGKF5rvnp6bfBYt7C4t5Lxu67/view'
const SIGN_IN = 'https://forty.plotline.fit/admin'
const LINK = 'https://x.test/auth/v1/verify?a=1&b="2"'
const ADDRESS = 'forty.plotline.fit'
const base = { venueName: 'Forty <Degrees>\nCourts', venueUrl: SIGN_IN }
// T53.4: the welcome line (owner and staff). The admin login has no Google; a missing password is fixed with its "Forgot your password?" link.
const WELCOME_LINE =
  'The button opens the venue admin sign-in page. Sign in with your email and password. If you don\'t have a password yet, for example because you signed up with Google, choose "Forgot your password?" on that page to set one.'
const WELCOME_LINE_HTML =
  'The button opens the venue admin sign-in page. Sign in with your email and password. If you don&#39;t have a password yet, for example because you signed up with Google, choose &quot;Forgot your password?&quot; on that page to set one.'
// Every link in the welcome email: no reset, accept or Supabase verify page and no token (T53.4 keeps what T17.25 meant).
const linksOf = (mail: { text: string; html: string }) => [
  ...(mail.text.match(/https?:\/\/\S+/g) ?? []),
  ...[...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]),
]
const mk = (kind: 'invite' | 'link' | 'welcome', extra: { venueAddress?: string; venueStatus?: string } = {}) => ({
  ...base,
  kind,
  ...(kind === 'welcome' ? {} : { link: LINK }),
  ...extra,
})
const kinds = ['invite', 'link', 'welcome'] as const

describe('ownerEmail role owner is unchanged (T24.1)', () => {
  it.each(kinds)('%s: role owner equals no role', (kind) => {
    for (const extra of [{}, { venueAddress: ADDRESS, venueStatus: 'active' }, { venueAddress: ADDRESS, venueStatus: 'draft' }]) {
      const input = mk(kind, extra)
      expect(ownerEmail({ ...input, role: 'owner' })).toEqual(ownerEmail(input))
    }
  })
})

describe('ownerEmail role staff (T24.1)', () => {
  describe.each(kinds)('%s', (kind) => {
    const mail = ownerEmail({ ...mk(kind, { venueAddress: ADDRESS, venueStatus: 'draft' }), role: 'staff' })

    it('names the venue on one line and escapes it in the html', () => {
      expect(mail.subject).toContain('Forty <Degrees> Courts')
      expect(mail.text).toContain('Forty <Degrees> Courts')
      expect(mail.html).toContain('Forty &lt;Degrees&gt; Courts')
      expect(mail.html).not.toContain('<Degrees>')
    })

    it('says the person was added as staff, not as the owner', () => {
      expect(`${mail.subject}\n${mail.text}`).toMatch(/staff/i)
      expect(mail.html).toMatch(/staff/i)
      expect(mail.text).not.toMatch(/as the owner/i)
      expect(mail.html).not.toMatch(/as the owner/i)
      expect(mail.subject).not.toMatch(/as the owner/i)
    })

    it('links the Drive guide with the staff wording, no attachment or download claim, no /guides/ URL (T52.1)', () => {
      expect(mail.html).toContain(GUIDE)
      expect(mail.text).toContain(GUIDE)
      expect(mail.text).toContain(`The venue owner guide explains how the venue admin works: ${GUIDE}`)
      expect(mail.html).toContain(`The <a href="${GUIDE}">venue owner guide</a> explains how the venue admin works.`)
      for (const body of [mail.html, mail.text, mail.subject]) {
        expect(body).not.toMatch(/attach/i)
        expect(body).not.toMatch(/download/i)
        expect(body).not.toContain('/guides/')
      }
      expect(mail.text.indexOf(GUIDE)).toBeLessThan(mail.text.indexOf('plotline.admin1@gmail.com'))
    })

    it('has no setup checklist or publish steps', () => {
      for (const body of [mail.html, mail.text]) {
        expect(body).not.toMatch(/checklist/i)
        expect(body).not.toMatch(/publish/i)
      }
    })

    it('keeps support, Facebook, Messenger and the offer of a call', () => {
      for (const part of ['plotline.admin1@gmail.com', 'https://www.facebook.com/profile.php?id=61595759948011', 'https://m.me/61595759948011']) {
        expect(mail.html, part).toContain(part)
        expect(mail.text, part).toContain(part)
      }
      expect(mail.text).toMatch(/\bcall\b/i)
      expect(mail.html).toMatch(/\bcall\b/i)
    })

    it('states the 24-hour link expiry on invite and link only (T52.1)', () => {
      const line = 'Click the button to sign in and choose your password. This link works once, for 24 hours. If it no longer works, reply to this email and we’ll send you a new one.'
      expect(mail.text.includes(line)).toBe(kind !== 'welcome')
      expect(mail.html.includes(line)).toBe(kind !== 'welcome')
      expect(mail.text).not.toMatch(/a day/i)
    })

    it('names the venue address as plain text for a draft venue', () => {
      expect(mail.text).toContain(ADDRESS)
      expect(mail.html).toContain(ADDRESS)
      expect(mail.html).not.toContain('href="https://forty.plotline.fit/"')
    })

    it.each(['suspended', 'weird'])('status %s: address is plain text', (status) => {
      const m = ownerEmail({ ...mk(kind, { venueAddress: ADDRESS, venueStatus: status }), role: 'staff' })
      expect(m.html).toContain(ADDRESS)
      expect(m.html).not.toContain('href="https://forty.plotline.fit/"')
    })

    it('omitted status: address is plain text', () => {
      const m = ownerEmail({ ...mk(kind, { venueAddress: ADDRESS }), role: 'staff' })
      expect(m.html).toContain(ADDRESS)
      expect(m.text).toContain(ADDRESS)
      expect(m.html).not.toContain('href="https://forty.plotline.fit/"')
    })

    it('active: address is a link to the venue origin', () => {
      const m = ownerEmail({ ...mk(kind, { venueAddress: ADDRESS, venueStatus: 'active' }), role: 'staff' })
      expect(m.html).toContain('<a href="https://forty.plotline.fit/">forty.plotline.fit</a>')
      expect(m.text).toContain(ADDRESS)
      expect(m.html).not.toMatch(/checklist|publish|attach/i)
    })
  })

  it.each(['invite', 'link'] as const)('%s carries the link as the button, escaped', (kind) => {
    const mail = ownerEmail({ ...mk(kind), role: 'staff' })
    expect(mail.text).toContain(LINK)
    expect(mail.html).toContain('href="https://x.test/auth/v1/verify?a=1&amp;b=&quot;2&quot;"')
    expect(mail.text).toMatch(/once/i)
    expect(mail.text).toMatch(/24 hours/)
  })

  it('invite is about account setup and link about a fresh access link', () => {
    expect(ownerEmail({ ...mk('invite'), role: 'staff' }).text).toMatch(/account/i)
    expect(ownerEmail({ ...mk('link'), role: 'staff' }).text).toMatch(/fresh|new/i)
  })

  it('welcome links to the venue sign-in with no reset link and no token, and says how to sign in (T53.4)', () => {
    const mail = ownerEmail({ ...mk('welcome'), role: 'staff' })
    expect(mail.text).toContain(SIGN_IN)
    expect(mail.html).toContain(`href="${SIGN_IN}"`)
    expect(mail.text).toMatch(/sign in/i)
    expect(linksOf(mail).length).toBeGreaterThan(0)
    for (const link of linksOf(mail)) expect(link).not.toMatch(/forgot|reset|accept|token|auth\/v1/i)
    expect(mail.text).not.toMatch(/token|verify/i)
    expect(mail.text).toContain(WELCOME_LINE)
    expect(mail.html).toContain(WELCOME_LINE_HTML)
    expect(mail.text).not.toContain('or Google account')
    expect(mail.html).not.toContain('or Google account')
  })

  it('falls back to a generic venue name', () => {
    const mail = ownerEmail({ ...mk('welcome'), venueName: '  ', role: 'staff' })
    expect(mail.subject).toContain('your venue')
  })

  it('differs from the owner email', () => {
    for (const kind of kinds) {
      expect(ownerEmail({ ...mk(kind), role: 'staff' }).text).not.toBe(ownerEmail(mk(kind)).text)
    }
  })
})
