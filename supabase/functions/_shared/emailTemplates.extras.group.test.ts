// T37.4: extras in a booking group's emails. The group's one email (at the lead) lists the checkout's extras ONCE, not
// per court: after the Court price row (booking_created, payment_confirmed, proof_rejected, booking_cancelled) or after
// the court rows and before Address (booking_reminder). Total still comes from amount_due (SPEC §5 rule 11, §8).
import { describe, expect, it } from 'vitest'
import { renderEmail, type EmailData, type EmailKind, type GroupCourt } from './emailTemplates.ts'

const site = 'https://claudex.example'
const TOKEN = 'tok_SECRET-123'

const PICKLE: GroupCourt = {
  booking_id: '11111111-1111-4111-8111-111111111111',
  reference_code: 'CB-AAA111',
  court_name: 'Pickle 1',
  sport: 'pickleball',
  starts_at: '2030-01-07T10:00:00+00:00', // 6:00 PM in Manila
  ends_at: '2030-01-07T12:00:00+00:00',
  total_amount: 700,
}
const TENNIS: GroupCourt = {
  booking_id: '22222222-2222-4222-8222-222222222222',
  reference_code: 'CB-BBB222',
  court_name: 'Tennis 2',
  sport: 'tennis',
  starts_at: '2030-01-07T12:00:00+00:00',
  ends_at: '2030-01-07T13:00:00+00:00',
  total_amount: '400.00',
}
// Courts 1,100 + extras 110 + fee 10 = 1,220.
const EXTRAS = [
  { name: 'Balls', quantity: 2, price: 30, price_unit: 'per_booking', amount: 60 },
  { name: 'Paddle', quantity: 1, price: '50.00', price_unit: 'per_hour', amount: '50.00' },
]
const lead: EmailData = {
  reference_code: 'CB-AAA111',
  venue_name: 'Claudex Courts',
  timezone: 'Asia/Manila',
  court_name: 'Pickle 1',
  sport: 'pickleball',
  starts_at: PICKLE.starts_at,
  ends_at: PICKLE.ends_at,
  total_amount: 1100,
  booking_fee: 10,
  amount_due: 1220,
  status: 'pending_payment',
  expires_at: '2030-01-06T05:45:00+00:00',
  name: 'Gina Guest',
  address: 'Court Rd, Quezon City',
  courts: [PICKLE, TENNIS],
}
// The extras keys are not on EmailData until the task adds them; the cast keeps this file compiling before and after.
const group = (extras: unknown, over: Record<string, unknown> = {}) => ({ ...lead, extras_amount: 110, extras, ...over }) as unknown as EmailData
const plain = (over: Record<string, unknown> = {}) => ({ ...lead, ...over }) as EmailData

const unescape = (s: string) => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&')
const htmlFacts = (html: string): [string, string][] =>
  [...html.matchAll(/<tr><td[^>]*>([^<]*)<\/td><td[^>]*>([^<]*)<\/td><\/tr>/g)].map((m) => [unescape(m[1]), unescape(m[2])])
const textFacts = (text: string): [string, string][] => {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => l.startsWith('Reference: '))
  const end = lines.indexOf('', start)
  return lines.slice(start, end === -1 ? undefined : end).map((l) => [l.slice(0, l.indexOf(': ')), l.slice(l.indexOf(': ') + 2)] as [string, string])
}
const value = (facts: [string, string][], label: string) => facts.find(([k]) => k === label)?.[1]
const labels = (facts: [string, string][]) => facts.map(([k]) => k)

type Case = { kind: EmailKind; extra: Record<string, unknown> }
const PRICE_CASES: Case[] = [
  { kind: 'booking_created', extra: {} },
  { kind: 'payment_confirmed', extra: { status: 'confirmed' } },
  { kind: 'proof_rejected', extra: { note: 'Blurry', final: false } },
  { kind: 'booking_cancelled', extra: { status: 'cancelled', cancelled_by_venue: true, reason: 'Rain' } },
]
const WITH = ['Reference', 'Pickle 1', 'Tennis 2', 'Court price', 'Balls × 2', 'Paddle × 1', 'Booking fee', 'Total']

describe.each(PRICE_CASES)('group $kind with extras', ({ kind, extra }) => {
  const render = (d: EmailData, forGuest = false) => renderEmail({ kind, data: d, site, forGuest, guestToken: forGuest ? TOKEN : null })

  it('lists the extras once, after Court price and before Booking fee, in the text and the html', () => {
    for (const forGuest of [false, true]) {
      const out = render(group(EXTRAS, extra), forGuest)
      for (const f of [textFacts(out.text), htmlFacts(out.html)]) {
        expect(labels(f)).toEqual(WITH)
        expect(value(f, 'Balls × 2')).toBe('₱60.00')
        expect(value(f, 'Paddle × 1')).toBe('₱50.00')
        expect(value(f, 'Court price')).toBe('₱1,100.00')
        expect(value(f, 'Total')).toBe('₱1,220.00')
      }
    }
  })

  it('shows each extra exactly once, not once per court', () => {
    const out = render(group(EXTRAS, extra))
    expect(out.text.split('\n').filter((l) => l.startsWith('Paddle × 1: '))).toHaveLength(1)
    expect(htmlFacts(out.html).filter(([k]) => k === 'Paddle × 1')).toHaveLength(1)
  })

  it('takes Total from amount_due, never from the rows', () => {
    expect(value(textFacts(render(group(EXTRAS, { ...extra, amount_due: 1500 })).text), 'Total')).toBe('₱1,500.00')
  })

  it('is byte-identical to today with extras: [] or without the keys', () => {
    const today = render(plain(extra))
    expect(render(group([], { ...extra, extras_amount: 0 }))).toEqual(today)
    expect(labels(textFacts(today.text))).toEqual(['Reference', 'Pickle 1', 'Tennis 2', 'Court price', 'Booking fee', 'Total'])
  })

  it('keeps the court rows with their own times', () => {
    const f = textFacts(render(group(EXTRAS, extra)).text)
    expect(value(f, 'Pickle 1')).toMatch(/^Mon, Jan 7, 2030, 6:00\s?PM–8:00\s?PM$/)
    expect(value(f, 'Tennis 2')).toMatch(/^Mon, Jan 7, 2030, 8:00\s?PM–9:00\s?PM$/)
  })
})

describe('group booking_reminder with extras', () => {
  const render = (d: EmailData) => renderEmail({ kind: 'booking_reminder', data: d, site, forGuest: false })

  it('lists them once after the court rows and before the Address', () => {
    const out = render(group(EXTRAS, { status: 'confirmed' }))
    for (const f of [textFacts(out.text), htmlFacts(out.html)]) {
      expect(labels(f)).toEqual(['Reference', 'Pickle 1', 'Tennis 2', 'Balls × 2', 'Paddle × 1', 'Address'])
      expect(value(f, 'Paddle × 1')).toBe('₱50.00')
    }
  })

  it('is byte-identical with extras: [] or without the keys', () => {
    expect(render(group([], { status: 'confirmed', extras_amount: 0 }))).toEqual(render(plain({ status: 'confirmed' })))
  })

  it('shows the extras once for an early-morning (7 AM Manila = 23:00 UTC the day before) group too', () => {
    const early: GroupCourt = { ...PICKLE, starts_at: '2030-01-06T23:00:00+00:00', ends_at: '2030-01-07T00:00:00+00:00' }
    const out = render(group(EXTRAS, { status: 'confirmed', courts: [early, TENNIS] }))
    const f = textFacts(out.text)
    expect(value(f, 'Pickle 1')).toMatch(/^Mon, Jan 7, 2030, 7:00\s?AM–8:00\s?AM$/)
    expect(labels(f).filter((l) => l === 'Paddle × 1')).toHaveLength(1)
  })
})

describe('group extras escaping', () => {
  it('escapes an extra name in the html and leaves the text as typed', () => {
    const evil = [{ name: 'Racket <b>"X"</b> & Co', quantity: 1, price: 5, price_unit: 'per_booking', amount: 5 }]
    const out = renderEmail({ kind: 'booking_created', data: group(evil), site, forGuest: false })
    expect(out.html).toContain('Racket &lt;b&gt;&quot;X&quot;&lt;/b&gt; &amp; Co × 1')
    expect(out.html).not.toContain('<b>"X"</b>')
    expect(out.text).toContain('Racket <b>"X"</b> & Co × 1: ₱5.00')
  })
})
