import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { OWNER_LINK_HOURS, OWNER_MANUAL_URL, OWNER_SETUP_VIDEO_URL, ownerEmail, ownerLinkAction } from './ownerInvite.ts'

describe('ownerLinkAction (T17.25)', () => {
  it('invites an email with no account', () => {
    expect(ownerLinkAction(null)).toBe('invite')
  })
  it('sends a fresh link to an invited account without a password', () => {
    expect(ownerLinkAction({ invited_at: '2026-11-02T00:00:00Z', user_metadata: {} })).toBe('link')
    expect(ownerLinkAction({ invited_at: '2026-11-02T00:00:00Z', user_metadata: null })).toBe('link')
    expect(ownerLinkAction({ invited_at: '2026-11-02T00:00:00Z', user_metadata: { password_set: 'yes' } })).toBe('link')
  })
  it('sends a welcome email to every other existing account', () => {
    expect(ownerLinkAction({ invited_at: '2026-11-02T00:00:00Z', user_metadata: { password_set: true } })).toBe('welcome')
    expect(ownerLinkAction({ invited_at: null, user_metadata: {} })).toBe('welcome')
    expect(ownerLinkAction({})).toBe('welcome')
  })
})

const GUIDE = 'https://drive.google.com/file/d/1MLtcztFnGKF5rvnp6bfBYt7C4t5Lxu67/view'
const SIGN_IN = 'https://forty.plotline.fit/admin'
const LINK = 'https://x.test/auth/v1/verify?a=1&b="2"'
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

describe('ownerEmail (T17.25)', () => {
  const kinds = [
    ['invite', { ...base, kind: 'invite' as const, link: LINK }],
    ['link', { ...base, kind: 'link' as const, link: LINK }],
    ['welcome', { ...base, kind: 'welcome' as const }],
  ] as const

  describe.each(kinds)('%s', (_name, input) => {
    const mail = ownerEmail(input)
    it('names the venue on one line and escapes it in the html', () => {
      expect(mail.subject).toContain('Forty <Degrees> Courts')
      expect(mail.text).toContain('Forty <Degrees> Courts')
      expect(mail.html).toContain('Forty &lt;Degrees&gt; Courts')
      expect(mail.html).not.toContain('<Degrees>')
    })
    it('links to the guide, support, Facebook and Messenger in html and text', () => {
      expect(OWNER_MANUAL_URL).toBe(GUIDE)
      for (const part of [GUIDE, 'plotline.admin1@gmail.com', 'https://www.facebook.com/profile.php?id=61595759948011', 'https://m.me/61595759948011']) {
        expect(mail.html, part).toContain(part)
        expect(mail.text, part).toContain(part)
      }
    })
    it('links the Drive guide, never a site /guides/ URL or an attachment (T52.1)', () => {
      for (const body of [mail.html, mail.text]) {
        expect(body).toContain(OWNER_MANUAL_URL)
        expect(body).not.toContain('/guides/')
        expect(body).not.toMatch(/attach/i)
        expect(body).not.toMatch(/download/i)
      }
      expect(mail.text).toContain(`Our venue owner guide helps you get started, from setting up your venue to managing day-to-day operations: ${GUIDE}`)
      expect(mail.html).toContain(`Our <a href="${GUIDE}">venue owner guide</a> helps you get started, from setting up your venue to managing day-to-day operations.`)
    })
    it('offers to arrange a call by contacting support', () => {
      expect(mail.text).toMatch(/\bcall\b/i)
      expect(mail.html).toMatch(/\bcall\b/i)
    })
  })

  it.each(['invite', 'link'] as const)('%s carries the link as the button and a neutral expiry', (kind) => {
    const mail = ownerEmail({ ...base, kind, link: LINK })
    expect(mail.text).toContain(LINK)
    expect(mail.html).toContain('href="https://x.test/auth/v1/verify?a=1&amp;b=&quot;2&quot;"')
    expect(mail.text).toMatch(/password/i)
    expect(OWNER_LINK_HOURS).toBe(24)
    const line = 'Click the button to sign in and choose your password. This link works once, for 24 hours. If it no longer works, reply to this email and we’ll send you a new one.'
    expect(mail.text).toContain(line)
    expect(mail.html).toContain(line)
  })
  it('supabase/config.toml otp_expiry matches the 24-hour link (T52.1)', () => {
    const toml = readFileSync(resolve(__dirname, '..', '..', 'config.toml'), 'utf8')
    const section = toml.match(/\[auth\.email\]([\s\S]*?)(?=\n\[|$)/)?.[1] ?? ''
    expect(Number(section.match(/^otp_expiry\s*=\s*(\d+)/m)?.[1])).toBe(OWNER_LINK_HOURS * 3600)
  })
  it('invite is about account setup and link about a fresh access link', () => {
    expect(ownerEmail({ ...base, kind: 'invite', link: LINK }).text).toMatch(/account/i)
    expect(ownerEmail({ ...base, kind: 'link', link: LINK }).text).toMatch(/fresh|new/i)
  })

  it('welcome links to the venue sign-in with no reset link and no token, and says how to sign in (T53.4)', () => {
    const mail = ownerEmail({ ...base, kind: 'welcome' })
    expect(mail.text).toContain(SIGN_IN)
    expect(mail.html).toContain(`href="${SIGN_IN}"`)
    expect(linksOf(mail).length).toBeGreaterThan(0)
    for (const link of linksOf(mail)) expect(link).not.toMatch(/forgot|reset|accept|token|auth\/v1/i)
    expect(mail.text).not.toMatch(/token|verify/i)
    expect(mail.text).toContain(WELCOME_LINE)
    expect(mail.html).toContain(WELCOME_LINE_HTML)
    expect(mail.text).not.toContain('or Google account')
    expect(mail.html).not.toContain('or Google account')
  })

  it.each(['invite', 'link', 'welcome'] as const)('%s links the owner setup video, after the guide and before support', (kind) => {
    const mail = ownerEmail({ ...base, kind, link: LINK })
    for (const body of [mail.text, mail.html]) {
      expect(body).toContain(OWNER_SETUP_VIDEO_URL)
      expect(body).toMatch(/alongside/i)
      expect(body.indexOf(OWNER_MANUAL_URL)).toBeGreaterThan(-1)
      expect(body.indexOf(OWNER_MANUAL_URL)).toBeLessThan(body.indexOf(OWNER_SETUP_VIDEO_URL))
      expect(body.indexOf(OWNER_SETUP_VIDEO_URL)).toBeLessThan(body.indexOf('plotline.admin1@gmail.com'))
    }
    expect(mail.html).toContain(`href="${OWNER_SETUP_VIDEO_URL}"`)
  })
  it('staff emails leave the owner setup video out', () => {
    const mail = ownerEmail({ ...base, kind: 'invite', link: LINK, role: 'staff' })
    expect(mail.text).not.toContain(OWNER_SETUP_VIDEO_URL)
    expect(mail.html).not.toContain(OWNER_SETUP_VIDEO_URL)
  })

  it('an active venue gets the page-ready subject on invite and welcome, link keeps its own (T52.1)', () => {
    const active = { ...base, venueStatus: 'active' }
    expect(ownerEmail({ ...active, kind: 'invite', link: LINK }).subject).toBe('Your Forty <Degrees> Courts booking page is ready')
    expect(ownerEmail({ ...active, kind: 'welcome' }).subject).toBe('Your Forty <Degrees> Courts booking page is ready')
    expect(ownerEmail({ ...active, venueName: '  ', kind: 'invite', link: LINK }).subject).toBe('Your your venue booking page is ready')
    expect(ownerEmail({ ...active, kind: 'link', link: LINK }).subject).toBe('Your fresh Plotline access link for Forty <Degrees> Courts')
  })
  it('a non-active venue keeps the old owner subjects (T52.1)', () => {
    for (const venueStatus of ['draft', undefined]) {
      const extra = venueStatus ? { venueStatus } : {}
      expect(ownerEmail({ ...base, ...extra, kind: 'invite', link: LINK }).subject).toBe('Set up your Plotline account for Forty <Degrees> Courts')
      expect(ownerEmail({ ...base, ...extra, kind: 'link', link: LINK }).subject).toBe('Your fresh Plotline access link for Forty <Degrees> Courts')
      expect(ownerEmail({ ...base, ...extra, kind: 'welcome' }).subject).toBe('Welcome to Forty <Degrees> Courts on Plotline')
    }
  })
  it('staff subjects ignore the venue status (T52.1)', () => {
    for (const venueStatus of ['active', 'draft']) {
      const s = (kind: 'invite' | 'link' | 'welcome') => ownerEmail({ ...base, venueStatus, kind, link: LINK, role: 'staff' }).subject
      expect(s('invite')).toBe('Set up your Plotline staff account for Forty <Degrees> Courts')
      expect(s('link')).toBe('Your fresh Plotline staff access link for Forty <Degrees> Courts')
      expect(s('welcome')).toBe("You've been added as staff at Forty <Degrees> Courts on Plotline")
    }
  })
  it('falls back to a generic venue name', () => {
    expect(ownerEmail({ ...base, venueName: '  ', kind: 'welcome' }).subject).toContain('your venue')
  })
})

describe('ownerEmail next steps and venue address (T16.6)', () => {
  const ADDRESS = 'forty.plotline.fit'
  const full = (kind: 'invite' | 'link' | 'welcome', venueStatus?: string) => ({
    ...base,
    kind,
    ...(kind === 'welcome' ? {} : { link: LINK }),
    venueAddress: ADDRESS,
    ...(venueStatus === undefined ? {} : { venueStatus }),
  })
  const button = (kind: 'invite' | 'link' | 'welcome') => (kind === 'welcome' ? SIGN_IN : LINK)
  const kinds3 = ['invite', 'link', 'welcome'] as const

  describe.each(kinds3)('%s', (kind) => {
    const mail = ownerEmail(full(kind, 'draft'))

    it('lists three steps under "What happens next", after the button and before the address', () => {
      for (const body of [mail.text, mail.html]) {
        const heading = body.indexOf('What happens next')
        expect(heading, 'heading').toBeGreaterThan(-1)
        expect(body.indexOf(ADDRESS, heading), 'address after steps').toBeGreaterThan(heading)
        expect(body).toMatch(/checklist/i)
        expect(body).toMatch(/publish/i)
      }
      expect(mail.text.indexOf(button(kind))).toBeLessThan(mail.text.indexOf('What happens next'))
      const buttonAt = mail.html.indexOf(kind === 'welcome' ? `href="${SIGN_IN}"` : 'href="https://x.test/auth')
      expect(buttonAt).toBeGreaterThan(-1)
      expect(buttonAt).toBeLessThan(mail.html.indexOf('What happens next'))
    })

    it('puts the button before any venue-address mention, and the intro first', () => {
      const buttonAt = mail.text.indexOf(button(kind))
      expect(buttonAt).toBeGreaterThan(-1)
      expect(mail.text.indexOf(ADDRESS)).toBeGreaterThan(buttonAt)
      expect(mail.text.indexOf('Forty <Degrees> Courts')).toBeLessThan(buttonAt)
    })

    it('keeps the address after the steps and before the guide, support and sign-off', () => {
      const t = mail.text
      expect(t.indexOf('What happens next')).toBeGreaterThan(-1)
      expect(t.indexOf(ADDRESS, t.indexOf('What happens next'))).toBeLessThan(t.indexOf(GUIDE))
      expect(t.indexOf(GUIDE)).toBeLessThan(t.indexOf('plotline.admin1@gmail.com'))
      expect(t.indexOf('plotline.admin1@gmail.com')).toBeLessThan(t.indexOf('See you on court'))
    })

    it('styles the button as a pill', () => {
      const anchor = mail.html.match(/<a [^>]*style="[^"]*"[^>]*>[^<]*<\/a>/g)?.find((a) => a.includes(kind === 'welcome' ? SIGN_IN : 'x.test'))
      expect(anchor, 'button anchor with a style').toBeTruthy()
      expect(anchor).toContain('border-radius:999px')
      expect(anchor).toContain('display:inline-block')
      expect(anchor).toContain('background:#b7c4a8')
    })

    it('states the 24-hour link expiry on invite and link only (T52.1)', () => {
      const has = kind !== 'welcome'
      expect(mail.text.includes('This link works once, for 24 hours.')).toBe(has)
      expect(mail.html.includes('This link works once, for 24 hours.')).toBe(has)
      expect(mail.text).not.toMatch(/a day/i)
    })

    it('draft: the address is plain text, not a link, and goes live on publishing', () => {
      expect(mail.html).toContain(ADDRESS)
      expect(mail.html).not.toMatch(new RegExp(`<a [^>]*>[^<]*${ADDRESS.replace(/\./g, '\\.')}`))
      expect(mail.html).not.toContain('href="https://forty.plotline.fit/"')
      expect(mail.text).toMatch(/publish/i)
      expect(mail.html).toMatch(/goes live|go live|live/i)
    })

    it.each(['suspended', 'closed', 'weird'])('status %s: the address is plain text', (status) => {
      const m = ownerEmail(full(kind, status))
      expect(m.html).not.toContain('href="https://forty.plotline.fit/"')
      expect(m.html).toContain(ADDRESS)
    })

    it('omitted status: the address is plain text', () => {
      const m = ownerEmail(full(kind))
      expect(m.html).not.toContain('href="https://forty.plotline.fit/"')
      expect(m.html).toContain(ADDRESS)
    })

    it('active: the address is a link to the venue origin', () => {
      const m = ownerEmail(full(kind, 'active'))
      expect(m.html).toContain('<a href="https://forty.plotline.fit/">forty.plotline.fit</a>')
      expect(m.text).toContain(ADDRESS)
      expect(m.html.indexOf('What happens next')).toBeGreaterThan(-1)
      expect(m.html.indexOf('What happens next')).toBeLessThan(m.html.indexOf('<a href="https://forty.plotline.fit/">'))
    })
  })
})
