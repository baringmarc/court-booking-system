// T37.4: extras as PayMongo line items. The request body's lines must add up to the stored amount_due, in the order
// court line(s), extras, Booking fee (SPEC §5 rule 11, §8). The helpers are pure; the Edge Function builds the labels.
import { describe, expect, it } from 'vitest'
import * as paymongo from './paymongo.ts'
import { checkoutRequestBody, groupCheckoutRequestBody, toCentavos } from './paymongo.ts'

type Extra = { label: string; centavos: number }
type ExtraRow = { name: string; quantity: number; amount: number | string }
// The helpers are looked up at run time so this file type-checks before and after they exist.
const { extraLineItems, feeCentavosFor } = paymongo as unknown as {
  extraLineItems: (rows: ExtraRow[]) => Extra[]
  feeCentavosFor: (input: { amountDueCentavos: number; courtCentavos: number; extrasCentavos: number }) => number
}

const base = 'https://claudex.example'
const EXTRAS: Extra[] = [
  { label: 'Paddle × 2', centavos: 20000 },
  { label: 'Balls × 1', centavos: 3050 },
]
const sum = (lines: { amount: number }[]) => lines.reduce((n, l) => n + l.amount, 0)

// Optional inputs go through a variable (not a fresh literal) so the file compiles before the field exists.
const single = (extras?: Extra[]) => {
  const input = { bookingId: 'b-1', referenceCode: 'CB-AAA111', courtCentavos: 20000, feeCentavos: 1000, base, ...(extras ? { extras } : {}) }
  return checkoutRequestBody(input).data.attributes
}
const group = (extras?: Extra[]) => {
  const input = {
    leadBookingId: 'b-1',
    referenceCode: 'CB-AAA111',
    courts: [
      { label: 'Court A', centavos: 10000 },
      { label: 'Court B', centavos: 20000 },
    ],
    feeCentavos: 1000,
    base,
    ...(extras ? { extras } : {}),
  }
  return groupCheckoutRequestBody(input).data.attributes
}

describe('checkoutRequestBody with extras', () => {
  it('adds one line item per extra after the court line and before the Booking fee, quantity 1', () => {
    const lines = single(EXTRAS).line_items
    expect(lines).toEqual([
      { name: 'Court booking CB-AAA111', amount: 20000, currency: 'PHP', quantity: 1 },
      { name: 'Paddle × 2', amount: 20000, currency: 'PHP', quantity: 1 },
      { name: 'Balls × 1', amount: 3050, currency: 'PHP', quantity: 1 },
      { name: 'Booking fee', amount: 1000, currency: 'PHP', quantity: 1 },
    ])
  })

  it('the lines add up to court + extras + fee (the stored amount_due)', () => {
    expect(sum(single(EXTRAS).line_items)).toBe(20000 + 20000 + 3050 + 1000)
  })

  it('keeps the extras lines when the booking fee is 0, and leaves the fee line out', () => {
    const input = { bookingId: 'b-1', referenceCode: 'CB-AAA111', courtCentavos: 20000, feeCentavos: 0, base, extras: EXTRAS }
    const lines = checkoutRequestBody(input).data.attributes.line_items
    expect(lines.map((l) => l.name)).toEqual(['Court booking CB-AAA111', 'Paddle × 2', 'Balls × 1'])
  })

  it('is exactly today\'s body with no extras, omitted or empty', () => {
    expect(single([])).toEqual(single())
    expect(single().line_items).toEqual([
      { name: 'Court booking CB-AAA111', amount: 20000, currency: 'PHP', quantity: 1 },
      { name: 'Booking fee', amount: 1000, currency: 'PHP', quantity: 1 },
    ])
  })

  it('changes nothing but the line items', () => {
    const { line_items: a, ...restWith } = single(EXTRAS)
    const { line_items: b, ...restWithout } = single()
    expect(restWith).toEqual(restWithout)
    expect(a.length).toBe(b.length + 2)
  })
})

describe('groupCheckoutRequestBody with extras', () => {
  it('orders the court lines, then the extras, then the Booking fee', () => {
    expect(group(EXTRAS).line_items.map((l) => l.name)).toEqual(['Court A', 'Court B', 'Paddle × 2', 'Balls × 1', 'Booking fee'])
  })

  it('the lines add up to the courts + extras + fee', () => {
    expect(sum(group(EXTRAS).line_items)).toBe(10000 + 20000 + 20000 + 3050 + 1000)
  })

  it('every extra is one line with quantity 1, in PHP', () => {
    const extraLines = group(EXTRAS).line_items.filter((l) => l.name.includes('×'))
    expect(extraLines).toEqual([
      { name: 'Paddle × 2', amount: 20000, currency: 'PHP', quantity: 1 },
      { name: 'Balls × 1', amount: 3050, currency: 'PHP', quantity: 1 },
    ])
  })

  it('is exactly today\'s body with no extras, omitted or empty', () => {
    expect(group([])).toEqual(group())
    expect(group().line_items.map((l) => l.name)).toEqual(['Court A', 'Court B', 'Booking fee'])
    expect(sum(group().line_items)).toBe(31000)
  })
})

describe('extraLineItems', () => {
  it('labels each row "name × quantity" and converts the amount to centavos', () => {
    expect(
      extraLineItems([
        { name: 'Paddle', quantity: 2, amount: 200 },
        { name: 'Balls', quantity: 1, amount: '30.00' },
      ]),
    ).toEqual([
      { label: 'Paddle × 2', centavos: 20000 },
      { label: 'Balls × 1', centavos: 3000 },
    ])
  })

  it('rounds fractional amounts like 50.50 through toCentavos, with no float drift', () => {
    const [row] = extraLineItems([{ name: 'Towel', quantity: 3, amount: 50.5 }])
    expect(row.centavos).toBe(5050)
    expect(row.centavos).toBe(toCentavos(50.5))
    expect(extraLineItems([{ name: 'Towel', quantity: 1, amount: '0.29' }])[0].centavos).toBe(29)
    expect(extraLineItems([{ name: 'Towel', quantity: 1, amount: 1.005 }])[0].centavos).toBe(toCentavos(1.005))
  })

  it('keeps the order of the rows and returns nothing for no rows', () => {
    expect(extraLineItems([])).toEqual([])
    expect(extraLineItems([{ name: 'B', quantity: 1, amount: 1 }, { name: 'A', quantity: 1, amount: 2 }]).map((r) => r.label)).toEqual(['B × 1', 'A × 1'])
  })

  it('rejects an invalid amount like toCentavos does', () => {
    expect(() => extraLineItems([{ name: 'Bad', quantity: 1, amount: -1 }])).toThrow(/Invalid amount/)
  })
})

describe('feeCentavosFor', () => {
  it('is amount due minus the court price minus the extras', () => {
    expect(feeCentavosFor({ amountDueCentavos: 44000, courtCentavos: 20000, extrasCentavos: 23000 })).toBe(1000)
  })

  it('is 0 when nothing is left for the fee', () => {
    expect(feeCentavosFor({ amountDueCentavos: 43000, courtCentavos: 20000, extrasCentavos: 23000 })).toBe(0)
  })

  it('works with no extras (today\'s fee)', () => {
    expect(feeCentavosFor({ amountDueCentavos: 21000, courtCentavos: 20000, extrasCentavos: 0 })).toBe(1000)
  })

  it('throws when the result would be negative (the lines would not match what is stored)', () => {
    expect(feeCentavosFor({ amountDueCentavos: 43000, courtCentavos: 20000, extrasCentavos: 23000 })).toBe(0)
    expect(() => feeCentavosFor({ amountDueCentavos: 42999, courtCentavos: 20000, extrasCentavos: 23000 })).toThrow(Error)
  })

  it('adds up with the line items so the session total equals amount_due', () => {
    const items = extraLineItems([{ name: 'Paddle', quantity: 2, amount: 200 }, { name: 'Towel', quantity: 1, amount: 50.5 }])
    const extrasCentavos = items.reduce((n, i) => n + i.centavos, 0)
    const fee = feeCentavosFor({ amountDueCentavos: toCentavos('260.50'), courtCentavos: 1000, extrasCentavos })
    expect(fee).toBe(0) // 260.50 = 10 + 200 + 50.50 + 0
    expect(extrasCentavos).toBe(25050)
  })
})
