// T37.4: extras in the booking emails (SPEC §5 rule 11, §8). One fact row per extra, "<name> × <quantity>" with its
// amount, after the Court price row and before the Booking fee row; Total still comes from amount_due. The reminder
// has no price rows, so its extras go after the court rows (before Address); a reschedule's go at the end.
// Without extras (absent or []) every email is byte-identical to today's.
import { describe, expect, it } from 'vitest'
import { renderEmail, type BookingStatus, type EmailData, type EmailKind } from './emailTemplates.ts'

const site = 'https://claudex.example'
const TOKEN = 'tok_SECRET-123'

const BALLS = { name: 'Balls', quantity: 1, price: 30, price_unit: 'per_booking', amount: 30 }
const PADDLE = { name: 'Paddle', quantity: 2, price: '50.00', price_unit: 'per_hour', amount: '200.00' }
const EXTRAS = [BALLS, PADDLE]

const base: EmailData = {
  reference_code: 'CB-7KQ2XD',
  venue_name: 'Claudex Courts',
  timezone: 'Asia/Manila',
  court_name: 'Badminton 1',
  sport: 'badminton',
  starts_at: '2030-01-07T10:00:00+00:00', // 6:00 PM in Manila
  ends_at: '2030-01-07T12:00:00+00:00',
  total_amount: 200,
  booking_fee: 10,
  amount_due: 440,
  status: 'pending_payment',
  expires_at: '2030-01-06T05:00:00+00:00',
  name: 'Gina Guest',
  address: 'Court Rd, Quezon City',
}
// The extras keys are not on EmailData until the task adds them; the cast keeps this file compiling before and after.
const withExtras = (extras: unknown, over: Record<string, unknown> = {}) =>
  ({ ...base, extras_amount: 230, extras, ...over }) as unknown as EmailData
const plain = (over: Record<string, unknown> = {}) => ({ ...base, ...over }) as EmailData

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

type Case = { kind: EmailKind; extra: Record<string, unknown>; currentStatus?: BookingStatus }
const PRICE_CASES: Case[] = [
  { kind: 'booking_created', extra: {} },
  { kind: 'booking_created', extra: {}, currentStatus: 'payment_submitted' },
  { kind: 'booking_created', extra: { status: 'confirmed' }, currentStatus: 'confirmed' },
  { kind: 'payment_confirmed', extra: { status: 'confirmed' } },
  { kind: 'proof_rejected', extra: { note: 'Blurry', final: false } },
  { kind: 'proof_rejected', extra: { note: 'Wrong amount', final: true } },
  { kind: 'booking_cancelled', extra: { status: 'cancelled', cancelled_by_venue: true, reason: 'Rain' } },
]
const ALL: EmailKind[] = ['booking_created', 'payment_confirmed', 'proof_rejected', 'booking_cancelled', 'booking_rescheduled', 'booking_reminder']
const reschedule = {
  old_court_name: 'Badminton 1',
  old_starts_at: '2030-01-07T10:00:00+00:00',
  old_ends_at: '2030-01-07T12:00:00+00:00',
  new_court_name: 'Badminton 2',
  new_starts_at: '2030-01-08T08:00:00+00:00',
  new_ends_at: '2030-01-08T10:00:00+00:00',
}

describe.each(PRICE_CASES)('extras in $kind ($currentStatus)', ({ kind, extra, currentStatus }) => {
  const render = (data: EmailData, forGuest = false) => renderEmail({ kind, data, site, forGuest, currentStatus, guestToken: forGuest ? TOKEN : null })

  it('puts one row per extra after Court price and before Booking fee, in the text', () => {
    const facts = textFacts(render(withExtras(EXTRAS, extra)).text)
    expect(labels(facts)).toEqual(['Reference', 'Court', 'When', 'Court price', 'Balls × 1', 'Paddle × 2', 'Booking fee', 'Total'])
    expect(value(facts, 'Balls × 1')).toBe('₱30.00')
    expect(value(facts, 'Paddle × 2')).toBe('₱200.00')
  })

  it('puts the same rows in the html', () => {
    const facts = htmlFacts(render(withExtras(EXTRAS, extra)).html)
    expect(labels(facts)).toEqual(['Reference', 'Court', 'When', 'Court price', 'Balls × 1', 'Paddle × 2', 'Booking fee', 'Total'])
    expect(value(facts, 'Balls × 1')).toBe('₱30.00')
    expect(value(facts, 'Paddle × 2')).toBe('₱200.00')
  })

  it('takes the Total from amount_due and never sums the rows', () => {
    const odd = withExtras(EXTRAS, { ...extra, amount_due: 999 })
    expect(value(textFacts(render(odd).text), 'Total')).toBe('₱999.00')
    expect(value(htmlFacts(render(odd).html), 'Total')).toBe('₱999.00')
    expect(value(textFacts(render(withExtras(EXTRAS, extra)).text), 'Total')).toBe('₱440.00')
    expect(value(textFacts(render(withExtras(EXTRAS, extra)).text), 'Court price')).toBe('₱200.00')
  })

  it('shows them for a guest too, and keeps the extras rows when there is no booking fee', () => {
    expect(labels(textFacts(render(withExtras(EXTRAS, extra), true).text))).toContain('Paddle × 2')
    const noFee = textFacts(render(withExtras(EXTRAS, { ...extra, booking_fee: 0, amount_due: 430 })).text)
    expect(labels(noFee)).toEqual(['Reference', 'Court', 'When', 'Court price', 'Balls × 1', 'Paddle × 2', 'Total'])
  })

  it('is byte-identical to today with extras: [] or without the keys', () => {
    const today = render(plain(extra))
    expect(render(withExtras([], { ...extra, extras_amount: 0 }))).toEqual(today)
    expect(render(withExtras([], extra))).toEqual(today)
    expect(labels(textFacts(today.text))).toEqual(['Reference', 'Court', 'When', 'Court price', 'Booking fee', 'Total'])
  })
})

describe('extras row formatting', () => {
  const facts = (extras: unknown) => textFacts(renderEmail({ kind: 'payment_confirmed', data: withExtras(extras, { status: 'confirmed' }), site, forGuest: false }).text)

  it('formats the amount as PHP currency, including fractions and thousands', () => {
    const f = facts([
      { name: 'Towel', quantity: 3, price: 16.83, price_unit: 'per_booking', amount: '50.50' },
      { name: 'Coach', quantity: 1, price: 1234.5, price_unit: 'per_hour', amount: 1234.5 },
    ])
    expect(value(f, 'Towel × 3')).toBe('₱50.50')
    expect(value(f, 'Coach × 1')).toBe('₱1,234.50')
  })

  it('keeps the list order it is given', () => {
    expect(labels(facts([PADDLE, BALLS])).slice(4, 6)).toEqual(['Paddle × 2', 'Balls × 1'])
  })

  it('escapes an extra name in the html and leaves the text as typed', () => {
    const evil = [{ name: '<b>Bag</b> & "co"', quantity: 2, price: 5, price_unit: 'per_booking', amount: 10 }]
    const out = renderEmail({ kind: 'booking_created', data: withExtras(evil), site, forGuest: false })
    expect(out.html).toContain('&lt;b&gt;Bag&lt;/b&gt; &amp; &quot;co&quot; × 2')
    expect(out.html).not.toContain('<b>Bag</b>')
    expect(out.text).toContain('<b>Bag</b> & "co" × 2: ₱10.00')
  })

  it('does not touch the paragraphs, subject or links', () => {
    for (const c of PRICE_CASES) {
      const a = renderEmail({ kind: c.kind, data: withExtras(EXTRAS, c.extra), site, forGuest: false, currentStatus: c.currentStatus })
      const b = renderEmail({ kind: c.kind, data: plain(c.extra), site, forGuest: false, currentStatus: c.currentStatus })
      expect(a.subject).toBe(b.subject)
      expect(a.text.split('\n').filter((l) => !/(Balls|Paddle) × /.test(l))).toEqual(b.text.split('\n'))
    }
  })
})

describe('extras in booking_reminder', () => {
  const data = (extras: unknown, over: Record<string, unknown> = {}) => withExtras(extras, { status: 'confirmed', ...over })
  const render = (d: EmailData) => renderEmail({ kind: 'booking_reminder', data: d, site, forGuest: false })

  it('lists them after the court rows and before the Address, with no price rows', () => {
    for (const f of [textFacts(render(data(EXTRAS)).text), htmlFacts(render(data(EXTRAS)).html)]) {
      expect(labels(f)).toEqual(['Reference', 'Court', 'Sport', 'When', 'Balls × 1', 'Paddle × 2', 'Address'])
      expect(value(f, 'Balls × 1')).toBe('₱30.00')
      expect(value(f, 'Paddle × 2')).toBe('₱200.00')
      expect(labels(f)).not.toContain('Total')
    }
  })

  it('puts them at the end when there is no address', () => {
    const f = textFacts(render(data(EXTRAS, { address: null })).text)
    expect(labels(f)).toEqual(['Reference', 'Court', 'Sport', 'When', 'Balls × 1', 'Paddle × 2'])
  })

  it('is byte-identical with extras: [] or without the keys, early-morning start included', () => {
    // 7:00 AM Manila is 23:00 UTC the day before.
    const early = { starts_at: '2030-01-06T23:00:00+00:00', ends_at: '2030-01-07T00:00:00+00:00' }
    expect(render(data([], { ...early, extras_amount: 0 }))).toEqual(render(plain({ status: 'confirmed', ...early })))
    expect(render(data([]))).toEqual(render(plain({ status: 'confirmed' })))
    expect(textFacts(render(data(EXTRAS, early)).text)).toContainEqual(['When', expect.stringMatching(/^Mon, Jan 7, 2030, 7:00\s?AM–8:00\s?AM$/)])
  })

  it('escapes the name in the html', () => {
    const out = render(data([{ name: '<i>x</i>', quantity: 1, price: 1, price_unit: 'per_booking', amount: 1 }]))
    expect(out.html).toContain('&lt;i&gt;x&lt;/i&gt; × 1')
    expect(out.html).not.toContain('<i>x</i>')
  })
})

describe('extras in booking_rescheduled', () => {
  const render = (d: EmailData) => renderEmail({ kind: 'booking_rescheduled', data: d, site, forGuest: false })

  it('adds them after the Moved to and Was rows', () => {
    for (const f of [textFacts(render(withExtras(EXTRAS, reschedule)).text), htmlFacts(render(withExtras(EXTRAS, reschedule)).html)]) {
      expect(labels(f)).toEqual(['Reference', 'Moved to', 'Was', 'Balls × 1', 'Paddle × 2'])
      expect(value(f, 'Paddle × 2')).toBe('₱200.00')
    }
  })

  it('adds them at the end when there is no Was row', () => {
    const f = textFacts(render(withExtras(EXTRAS, { ...reschedule, old_starts_at: undefined, old_ends_at: undefined })).text)
    expect(labels(f)).toEqual(['Reference', 'Moved to', 'Balls × 1', 'Paddle × 2'])
  })

  it('is byte-identical with extras: [] or without the keys', () => {
    expect(render(withExtras([], { ...reschedule, extras_amount: 0 }))).toEqual(render(plain(reschedule)))
  })
})

describe('no extras anywhere', () => {
  it('extras: [] and extras_amount: 0 change no email of any kind, for a guest and a player', () => {
    for (const kind of ALL) {
      for (const forGuest of [true, false]) {
        const extra = { ...reschedule, note: 'n', final: false, status: 'confirmed' }
        const today = renderEmail({ kind, data: plain(extra), site, forGuest, guestToken: TOKEN })
        const empty = renderEmail({ kind, data: withExtras([], { ...extra, extras_amount: 0 }), site, forGuest, guestToken: TOKEN })
        expect(empty, `${kind} guest=${forGuest}`).toEqual(today)
      }
    }
  })

  it('a non-array extras value is ignored like none', () => {
    const today = renderEmail({ kind: 'payment_confirmed', data: plain({ status: 'confirmed' }), site, forGuest: false })
    expect(renderEmail({ kind: 'payment_confirmed', data: withExtras(null, { status: 'confirmed' }), site, forGuest: false })).toEqual(today)
  })
})
