import { describe, expect, it } from 'vitest'
import { ownerEmail } from './ownerInvite.ts'

// T41.3: an owner email for an active venue asks the owner to check the booking page and
// promises a walkthrough, instead of the setup checklist and publish steps.
const GUIDE = 'https://drive.google.com/file/d/1MLtcztFnGKF5rvnp6bfBYt7C4t5Lxu67/view'
const SIGN_IN = 'https://forty.plotline.fit/admin'
const LINK = 'https://x.test/auth/v1/verify?a=1&b="2"'
const ADDRESS = 'forty.plotline.fit'
const base = { venueName: 'Forty Courts', venueUrl: SIGN_IN }
const kinds = ['invite', 'link', 'welcome'] as const

type Kind = (typeof kinds)[number]
const input = (kind: Kind, extra: { venueAddress?: string; venueStatus?: string; role?: 'owner' | 'staff' } = {}) => ({
  ...base,
  kind,
  ...(kind === 'welcome' ? {} : { link: LINK }),
  ...extra,
})

const stepsOf = (body: string) => body.slice(body.indexOf('What happens next'))
const ADDR_LINK = '<a href="https://forty.plotline.fit/">forty.plotline.fit</a>'

describe.each(kinds)('active owner email, %s (T41.3)', (kind) => {
  const withAddress = ownerEmail(input(kind, { venueAddress: ADDRESS, venueStatus: 'active' }))
  const noAddress = ownerEmail(input(kind, { venueStatus: 'active' }))
  const first = kind === 'welcome' ? 'Sign in with the button above.' : 'Set up your account with the button above.'

  it('keeps the "What happens next" heading after the button', () => {
    for (const m of [withAddress, noAddress]) {
      expect(m.text.indexOf('What happens next')).toBeGreaterThan(m.text.indexOf(kind === 'welcome' ? SIGN_IN : LINK))
      const buttonAt = m.html.indexOf(kind === 'welcome' ? `href="${SIGN_IN}"` : 'href="https://x.test/auth')
      expect(buttonAt).toBeGreaterThan(-1)
      expect(m.html.indexOf('What happens next')).toBeGreaterThan(buttonAt)
    }
  })

  it('text: three numbered steps, the first matching the account kind', () => {
    const t = stepsOf(withAddress.text)
    expect(t).toContain(`1. ${first}`)
    expect(t).toMatch(/\n2\. /)
    expect(t).toMatch(/\n3\. /)
    expect(t).not.toMatch(/\n4\. /)
  })

  it('html: an ordered list of exactly three steps', () => {
    for (const m of [withAddress, noAddress]) {
      const h = stepsOf(m.html)
      expect(h).toContain('<ol>')
      expect((h.match(/<li>/g) ?? []).length).toBe(3)
      expect(h).toContain(`<li>${first}</li>`)
    }
  })

  it('step 2 asks to check the booking page, courts, rates and payment instructions and to tell us what to change', () => {
    for (const m of [withAddress, noAddress]) {
      for (const body of [stepsOf(m.text), stepsOf(m.html)]) {
        expect(body).toMatch(/booking page/i)
        expect(body).toMatch(/courts/i)
        expect(body).toMatch(/rates/i)
        expect(body).toMatch(/payment instructions/i)
        expect(body).toMatch(/tell us what to change/i)
      }
    }
  })

  it('step 3 promises a joint launch and a walkthrough of payment proofs, rates and blocking a court', () => {
    for (const m of [withAddress, noAddress]) {
      for (const body of [stepsOf(m.text), stepsOf(m.html)]) {
        expect(body).toMatch(/we launch together/i)
        expect(body).toMatch(/walk your team through approving a payment proof, changing a rate and blocking a court/i)
      }
    }
  })

  it('with an address: step 2 links it in html and shows it plain in text', () => {
    expect(withAddress.html).toContain(ADDR_LINK)
    expect(withAddress.html.indexOf(ADDR_LINK)).toBeGreaterThan(withAddress.html.indexOf('What happens next'))
    expect(stepsOf(withAddress.text)).toContain(ADDRESS)
    expect(stepsOf(withAddress.text)).not.toContain('<a ')
  })

  it('without an address: still a sensible step 2, with no link', () => {
    expect(noAddress.html).not.toContain('href="https://forty.plotline.fit/"')
    expect(stepsOf(noAddress.html)).not.toMatch(/undefined|null|\bat \./)
    expect(stepsOf(noAddress.text)).not.toMatch(/undefined|null|\bat \./)
    expect(stepsOf(noAddress.text)).toMatch(/\n2\. .*booking page/i)
  })

  it('drops the old active steps', () => {
    for (const m of [withAddress, noAddress]) {
      for (const body of [m.text, m.html]) {
        expect(body).not.toMatch(/setup checklist on the dashboard/i)
        expect(body).not.toMatch(/booking page is live/i)
        expect(body).not.toMatch(/publish/i)
      }
    }
  })

  it('draft and other statuses keep the checklist and publish steps with a plain-text address', () => {
    for (const status of ['draft', 'suspended', undefined]) {
      const m = ownerEmail(input(kind, { venueAddress: ADDRESS, ...(status ? { venueStatus: status } : {}) }))
      for (const body of [stepsOf(m.text), stepsOf(m.html)]) {
        expect(body).toContain('Complete the setup checklist in your venue admin.')
        expect(body).toContain(`Publish your venue, and your booking page goes live at ${ADDRESS}.`)
        expect(body).not.toMatch(/tell us what to change/i)
        expect(body).not.toMatch(/walk your team through/i)
      }
      expect(m.html).not.toContain(ADDR_LINK)
    }
  })

  it('active owner subject is page-ready for invite and welcome, and link keeps its own (T52.1)', () => {
    const subject = ownerEmail(input(kind, { venueAddress: ADDRESS, venueStatus: 'active' })).subject
    expect(subject).toBe(kind === 'link' ? 'Your fresh Plotline access link for Forty Courts' : 'Your Forty Courts booking page is ready')
  })

  it('links the Drive guide and states the 24-hour expiry where a link is sent (T52.1)', () => {
    const line = 'Click the button to sign in and choose your password. This link works once, for 24 hours. If it no longer works, reply to this email and we’ll send you a new one.'
    for (const body of [withAddress.text, withAddress.html]) {
      expect(body).toContain(GUIDE)
      expect(body).not.toMatch(/attach|download/i)
      expect(body.includes(line)).toBe(kind !== 'welcome')
    }
  })

  it('staff emails for an active venue keep their own steps', () => {
    const m = ownerEmail(input(kind, { venueAddress: ADDRESS, venueStatus: 'active', role: 'staff' }))
    for (const body of [m.text, m.html]) {
      expect(body).not.toMatch(/tell us what to change/i)
      expect(body).not.toMatch(/walk your team through/i)
      expect(body).not.toMatch(/checklist|publish|attach/i)
    }
    expect(m.subject).not.toMatch(/page is ready/i)
  })
})
