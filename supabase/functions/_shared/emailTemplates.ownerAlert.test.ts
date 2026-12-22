// T56.2: the owner alert email (SPEC §8 "Owner alert"): payments waiting for confirmation, one email per owner.
import { describe, expect, it } from 'vitest'
import { ownerAlertLink, renderOwnerAlert } from './emailTemplates.ts'

const base = { venueName: 'Claudex Courts', site: 'https://claudex.plotline.fit', proofsWaiting: 3, refundsOwed: 0 }
const FOOTER = "You're getting this because you're an owner of Claudex Courts. We send it at most once an hour, during your opening hours, when a new payment comes in."

describe('ownerAlertLink (T56.2)', () => {
  it('is the site plus /admin/bookings', () => {
    expect(ownerAlertLink('https://claudex.plotline.fit')).toBe('https://claudex.plotline.fit/admin/bookings')
  })
  it('drops trailing slashes from the site', () => {
    expect(ownerAlertLink('https://claudex.plotline.fit/')).toBe('https://claudex.plotline.fit/admin/bookings')
    expect(ownerAlertLink('http://localhost:5173//')).toBe('http://localhost:5173/admin/bookings')
  })
})

describe('renderOwnerAlert (T56.2)', () => {
  it('names one payment in the singular', () => {
    const m = renderOwnerAlert({ ...base, proofsWaiting: 1 })
    expect(m.subject).toBe('You have 1 payment waiting for confirmation at Claudex Courts')
    expect(m.text).toContain("1 payment is waiting for confirmation. Until someone reviews the proof of payment, that player's booking stays unconfirmed.")
    expect(m.html).toContain('1 payment is waiting for confirmation. Until someone reviews the proof of payment, that player&#39;s booking stays unconfirmed.')
  })

  it('names several payments in the plural', () => {
    const m = renderOwnerAlert(base)
    expect(m.subject).toBe('You have 3 payments waiting for confirmation at Claudex Courts')
    expect(m.text).toContain("3 payments are waiting for confirmation. Until someone reviews the proof of payment, those players' bookings stay unconfirmed.")
    expect(m.html).toContain('those players&#39; bookings stay unconfirmed.')
  })

  it('greets with "Hi there," and signs off "— Plotline"', () => {
    const m = renderOwnerAlert(base)
    expect(m.text.startsWith('Hi there,')).toBe(true)
    expect(m.text.trimEnd().endsWith('— Plotline')).toBe(true)
    expect(m.html).toContain('Hi there,')
    expect(m.html).toContain('— Plotline')
  })

  it('has the Review payments button linking to /admin/bookings', () => {
    const m = renderOwnerAlert({ ...base, site: 'https://claudex.plotline.fit/' })
    expect(m.text).toContain('Review payments: https://claudex.plotline.fit/admin/bookings')
    expect(m.html).toMatch(/<a href="https:\/\/claudex\.plotline\.fit\/admin\/bookings"[^>]*>Review payments<\/a>/)
  })

  it('adds no refunds line when none are owed', () => {
    const m = renderOwnerAlert({ ...base, refundsOwed: 0 })
    expect(m.text).not.toMatch(/refund/i)
    expect(m.html).not.toMatch(/refund/i)
    expect(m.subject).not.toMatch(/refund/i)
  })

  it('adds "1 refund owed." for one refund', () => {
    const m = renderOwnerAlert({ ...base, refundsOwed: 1 })
    expect(m.text).toContain('1 refund owed.')
    expect(m.text).not.toContain('1 refunds owed.')
    expect(m.html).toContain('1 refund owed.')
  })

  it('adds "N refunds owed." for several', () => {
    const m = renderOwnerAlert({ ...base, refundsOwed: 2 })
    expect(m.text).toContain('2 refunds owed.')
    expect(m.html).toContain('2 refunds owed.')
    expect(m.subject).not.toMatch(/refund/i)
  })

  it('has the footer saying why the owner got it', () => {
    const m = renderOwnerAlert(base)
    expect(m.text).toContain(FOOTER)
    expect(m.html).toContain(FOOTER.replaceAll("'", '&#39;'))
  })

  it('shows the venue name as the card heading', () => {
    const m = renderOwnerAlert(base)
    expect(m.html).toMatch(/<p style="[^"]*font-size:20px[^"]*">Claudex Courts<\/p>/)
  })

  it('escapes the venue name in html, leaves it raw in text, and collapses whitespace in the subject', () => {
    const m = renderOwnerAlert({ ...base, venueName: `  Tom's <b> &  Co  ` })
    expect(m.subject).toBe("You have 3 payments waiting for confirmation at Tom's <b> & Co")
    expect(m.html).toContain('Tom&#39;s &lt;b&gt; &amp;')
    expect(m.html).not.toContain('<b>')
    expect(m.text).toContain("an owner of Tom's <b> & Co.")
  })

  it('carries no player name, amount or booking reference', () => {
    const m = renderOwnerAlert({ ...base, refundsOwed: 2 })
    expect(m.text).not.toMatch(/CB-[A-Z0-9]{6}|₱|PHP/)
    expect(m.html).not.toMatch(/CB-[A-Z0-9]{6}|₱|PHP/)
  })
})
