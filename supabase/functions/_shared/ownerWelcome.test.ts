import { describe, expect, it } from 'vitest'
import { ownerEmail } from './ownerInvite.ts'

// T53.4: the welcome email says how to sign in. The admin login has email and password only (no Google), so the old
// "usual email and password or Google account" line goes, and the new one points a missing password at the login's
// "Forgot your password?" link (T53.3). Owner and staff share the line (STAFF_COPY.welcome reuses COPY.welcome).
const SIGN_IN = 'https://forty.plotline.fit/admin'
const LINK = 'https://x.test/auth/v1/verify?a=1&b="2"'
const ADDRESS = 'forty.plotline.fit'
const base = { venueName: 'Forty Courts', venueUrl: SIGN_IN }

// Straight apostrophe and straight double quotes, one string (TASKS T53.4 Do).
const WELCOME_LINE =
  'The button opens the venue admin sign-in page. Sign in with your email and password. If you don\'t have a password yet, for example because you signed up with Google, choose "Forgot your password?" on that page to set one.'
// The same line after escapeHtml (_shared/emailTemplates.ts): ' becomes &#39; and " becomes &quot;.
const WELCOME_LINE_HTML =
  'The button opens the venue admin sign-in page. Sign in with your email and password. If you don&#39;t have a password yet, for example because you signed up with Google, choose &quot;Forgot your password?&quot; on that page to set one.'
const OLD_LINE = 'The button opens the venue admin sign-in page. Sign in with your usual email and password or Google account.'
// The invite and link line is unchanged (ONE_USE).
const ONE_USE =
  'Click the button to sign in and choose your password. This link works once, for 24 hours. If it no longer works, reply to this email and we’ll send you a new one.'

type Kind = 'invite' | 'link' | 'welcome'
type Role = 'owner' | 'staff'
type Extra = { venueAddress?: string; venueStatus?: string }

const roles: Role[] = ['owner', 'staff']
// Active and not active (draft, no status), with and without the venue address.
const variants: [string, Extra][] = [
  ['no status', {}],
  ['draft', { venueStatus: 'draft' }],
  ['draft with address', { venueStatus: 'draft', venueAddress: ADDRESS }],
  ['active', { venueStatus: 'active' }],
  ['active with address', { venueStatus: 'active', venueAddress: ADDRESS }],
]

const input = (kind: Kind, role: Role, extra: Extra = {}) => ({
  ...base,
  kind,
  role,
  ...(kind === 'welcome' ? {} : { link: LINK }),
  ...extra,
})

const urlsOfText = (text: string) => text.match(/https?:\/\/\S+/g) ?? []
const hrefsOfHtml = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
// The Google Drive links (the owner guide and the setup video) are in every body, so URLs are removed before looking
// for the word "Google".
const withoutUrlsText = (text: string) => text.replace(/https?:\/\/\S+/g, '')
const withoutHrefsHtml = (html: string) => html.replace(/href="[^"]*"/g, '')

describe.each(roles)('welcome email line, role %s (T53.4)', (role) => {
  describe.each(variants)('venue: %s', (_label, extra) => {
    const mail = ownerEmail(input('welcome', role, extra))

    it('text carries the new sign-in line verbatim as its own paragraph', () => {
      expect(mail.text.split('\n\n')).toContain(WELCOME_LINE)
    })
    it('html carries the new sign-in line, escaped, as its own paragraph', () => {
      expect(mail.html).toContain(`<p>${WELCOME_LINE_HTML}</p>`)
    })
    it('the line comes after the button and before "What happens next", in text and html', () => {
      expect(mail.text.indexOf(`: ${SIGN_IN}`)).toBeGreaterThan(-1)
      expect(mail.text.indexOf(WELCOME_LINE)).toBeGreaterThan(mail.text.indexOf(`: ${SIGN_IN}`))
      expect(mail.text.indexOf('What happens next')).toBeGreaterThan(mail.text.indexOf(WELCOME_LINE))
      expect(mail.html.indexOf(WELCOME_LINE_HTML)).toBeGreaterThan(mail.html.indexOf(`href="${SIGN_IN}"`))
      expect(mail.html.indexOf('What happens next')).toBeGreaterThan(mail.html.indexOf(WELCOME_LINE_HTML))
    })
    it('the old "usual email and password or Google account" line is gone', () => {
      for (const body of [mail.text, mail.html]) {
        expect(body).not.toContain('or Google account')
        expect(body).not.toContain('usual email and password')
        expect(body).not.toContain(OLD_LINE)
      }
    })
    it('the button still links the venue sign-in page and no link goes to a reset or accept page or carries a token', () => {
      expect(mail.html).toContain(`<a href="${SIGN_IN}"`)
      expect(mail.text).toContain(`: ${SIGN_IN}`)
      for (const url of [...hrefsOfHtml(mail.html), ...urlsOfText(mail.text)]) {
        expect(url).not.toMatch(/forgot|reset|accept|token|auth\/v1/i)
      }
      expect(mail.text).not.toMatch(/token|verify/i)
    })
    it('"Forgot your password?" is named only inside the new line, never as a link', () => {
      expect(mail.text.split(WELCOME_LINE).join('')).not.toMatch(/reset|forgot/i)
      expect(mail.html.split(WELCOME_LINE_HTML).join('')).not.toMatch(/reset|forgot/i)
    })
    it('"Google" appears only in the new line\'s "signed up with Google", once the Drive links are removed', () => {
      for (const [body, line] of [
        [withoutUrlsText(mail.text), WELCOME_LINE],
        [withoutHrefsHtml(mail.html), WELCOME_LINE_HTML],
      ] as const) {
        expect(body).toContain('signed up with Google')
        expect(body.split(line).join('')).not.toMatch(/google/i)
        expect(body.match(/google/gi)).toHaveLength(1)
      }
    })
  })
})

describe('welcome email line is the same for owner and staff (T53.4)', () => {
  it.each(variants)('%s: the owner and the staff email carry the same line', (_label, extra) => {
    const owner = ownerEmail(input('welcome', 'owner', extra))
    const staff = ownerEmail(input('welcome', 'staff', extra))
    expect(owner.text).toContain(WELCOME_LINE)
    expect(staff.text).toContain(WELCOME_LINE)
    expect(owner.html).toContain(WELCOME_LINE_HTML)
    expect(staff.html).toContain(WELCOME_LINE_HTML)
  })
  it('no role is the owner email', () => {
    const noRole = { ...base, kind: 'welcome' as const }
    expect(ownerEmail(noRole).text).toContain(WELCOME_LINE)
    expect(ownerEmail(noRole).html).toContain(WELCOME_LINE_HTML)
  })
})

describe.each(roles)('invite and link emails, role %s (T53.4)', (role) => {
  describe.each(variants)('venue: %s', (_label, extra) => {
    describe.each(['invite', 'link'] as const)('%s', (kind) => {
      const mail = ownerEmail(input(kind, role, extra))

      it('keeps its own line (unchanged) and does not take the welcome line', () => {
        expect(mail.text.split('\n\n')).toContain(ONE_USE)
        expect(mail.html).toContain(`<p>${ONE_USE}</p>`)
        for (const body of [mail.text, mail.html]) {
          expect(body).not.toContain('The button opens the venue admin sign-in page')
          expect(body).not.toMatch(/Forgot your password/i)
        }
      })
      it('offers no Google at all, once the Drive links are removed', () => {
        expect(withoutUrlsText(mail.text)).not.toMatch(/google/i)
        expect(withoutHrefsHtml(mail.html)).not.toMatch(/google/i)
      })
    })
  })
})
