// T44.4 (F8): which bookings the glance's "Payments received today" money is for.
import { describe, expect, it } from 'vitest'
import { paymentsForText } from './headline'

// Asia/Manila Monday 2030-01-07: the day runs 2030-01-06T16:00Z to now (08:00Z).
const START = '2030-01-06T16:00:00.000Z'
const END = '2030-01-07T08:00:00.000Z'
const pay = (booking_reference: string, received_at: string | null = '2030-01-07T02:00:00.000Z', review_status = 'approved') =>
  ({ booking_reference, amount: 100, received_at, review_status })
const refs = (...r: string[]) => new Set(r)

describe('paymentsForText', () => {
  it('none: null when nothing was received in the window', () => {
    expect(paymentsForText([], START, END, refs())).toBeNull()
  })
  it('all for bookings played today: "For N bookings today"', () => {
    expect(paymentsForText([pay('A'), pay('B')], START, END, refs('A', 'B'))).toBe('For 2 bookings today')
  })
  it('mixed: "For N bookings, M on other days"', () => {
    expect(paymentsForText([pay('A'), pay('B'), pay('C')], START, END, refs('A'))).toBe('For 3 bookings, 2 on other days')
  })
  it('all for other days: "For N bookings on other days"', () => {
    expect(paymentsForText([pay('X'), pay('Y')], START, END, refs('A'))).toBe('For 2 bookings on other days')
  })
  it('singular: 1 booking today and 1 booking on other days', () => {
    expect(paymentsForText([pay('A')], START, END, refs('A'))).toBe('For 1 booking today')
    expect(paymentsForText([pay('X')], START, END, refs('A'))).toBe('For 1 booking on other days')
  })
  it('two payments for one booking count once', () => {
    expect(paymentsForText([pay('A'), pay('A')], START, END, refs('A'))).toBe('For 1 booking today')
    expect(paymentsForText([pay('A'), pay('A'), pay('X'), pay('X')], START, END, refs('A'))).toBe('For 2 bookings, 1 on other days')
  })
  it('rejected, unreceived and outside-window payments are ignored', () => {
    const list = [
      pay('A'),
      pay('R', '2030-01-07T03:00:00.000Z', 'rejected'),
      pay('P', '2030-01-07T03:00:00.000Z', 'pending'),
      pay('N', null),
      pay('Y', '2030-01-06T15:59:59.000Z'), // 11:59 PM yesterday in Manila: before the window
      pay('L', '2030-01-07T08:00:00.000Z'), // at the end: the window is half open
    ]
    expect(paymentsForText(list, START, END, refs('A', 'R', 'P', 'N', 'Y', 'L'))).toBe('For 1 booking today')
    expect(paymentsForText(list.slice(1), START, END, refs('A'))).toBeNull()
  })
  it('early-morning payment (7 AM Manila, previous day in UTC) is inside today', () => {
    expect(paymentsForText([pay('A', '2030-01-06T23:00:00.000Z')], START, END, refs('A'))).toBe('For 1 booking today')
  })
})
