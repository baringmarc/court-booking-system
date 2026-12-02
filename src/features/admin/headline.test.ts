// T40.4: the pure helpers behind the dashboard's headline numbers.
import { describe, expect, it } from 'vitest'
import {
  bookingsPerDay, collectedBetween, compareValues, comparisonText, dailyTrend, lastDays, monthToDate, playedAndToCome,
  sameTimeWindows, stillToCollect,
} from './headline'

const money = (n: number) => `₱${n}`

describe('compareValues', () => {
  it('up: the signed difference', () => {
    expect(compareValues(1250, 600)).toEqual({ direction: 'up', diff: 650 })
  })
  it('down', () => {
    expect(compareValues(3, 5)).toEqual({ direction: 'down', diff: -2 })
  })
  it('same, also when float noise rounds away', () => {
    expect(compareValues(4, 4)).toEqual({ direction: 'same', diff: 0 })
    expect(compareValues(0.1 + 0.2, 0.3)).toEqual({ direction: 'same', diff: 0 })
  })
  it('nothing to compare with: a null previous', () => {
    expect(compareValues(5, null).direction).toBe('none')
  })
  it('a previous of zero is something to compare with', () => {
    expect(compareValues(5, 0)).toEqual({ direction: 'up', diff: 5 })
    expect(compareValues(0, 0)).toEqual({ direction: 'same', diff: 0 })
  })
  it('rounds the difference to 2 decimals', () => {
    expect(compareValues(10.456, 10).diff).toBe(0.46)
  })
})

describe('comparisonText', () => {
  it('up', () => {
    expect(comparisonText({ direction: 'up', diff: 650 }, money, 'yesterday by 4 PM')).toEqual({
      visual: '▲ ₱650 vs yesterday by 4 PM',
      text: 'Up ₱650 on yesterday by 4 PM',
    })
  })
  it('down formats the absolute difference', () => {
    expect(comparisonText({ direction: 'down', diff: -2 }, (n) => String(n), 'yesterday')).toEqual({
      visual: '▼ 2 vs yesterday',
      text: 'Down 2 on yesterday',
    })
  })
  it('same has no arrow', () => {
    expect(comparisonText({ direction: 'same', diff: 0 }, money, 'yesterday')).toEqual({
      visual: 'the same as yesterday',
      text: 'The same as yesterday',
    })
  })
  it('none', () => {
    expect(comparisonText({ direction: 'none', diff: 0 }, money, 'yesterday')).toEqual({
      visual: 'nothing to compare with yesterday',
      text: 'Nothing to compare with yesterday',
    })
  })
})

describe('sameTimeWindows (Asia/Manila is UTC+8)', () => {
  it('cuts yesterday at the same time of day as now', () => {
    // 16:00 on 2030-01-07 in Manila.
    const w = sameTimeWindows('2030-01-07', new Date('2030-01-07T08:00:00.000Z'), 'Asia/Manila')
    expect(w).toEqual({
      todayStart: '2030-01-06T16:00:00.000Z',
      todayCut: '2030-01-07T08:00:00.000Z',
      yesterdayStart: '2030-01-05T16:00:00.000Z',
      yesterdayCut: '2030-01-06T08:00:00.000Z',
    })
  })
  it('early morning: 6 AM local is still the previous UTC day', () => {
    const w = sameTimeWindows('2030-01-07', new Date('2030-01-06T22:00:00.000Z'), 'Asia/Manila')
    expect(w.todayStart).toBe('2030-01-06T16:00:00.000Z')
    expect(w.yesterdayCut).toBe('2030-01-05T22:00:00.000Z')
  })
  it('just after midnight local', () => {
    const w = sameTimeWindows('2030-01-07', new Date('2030-01-06T16:30:00.000Z'), 'Asia/Manila')
    expect(w.yesterdayCut).toBe('2030-01-05T16:30:00.000Z')
  })
  it('an overnight day (now is past the next midnight) caps the yesterday cut at the start of today', () => {
    // Operating day 2030-01-07 still running at 1 AM on the 8th, Manila.
    const w = sameTimeWindows('2030-01-07', new Date('2030-01-07T17:00:00.000Z'), 'Asia/Manila')
    expect(w.todayCut).toBe('2030-01-07T17:00:00.000Z')
    expect(w.yesterdayCut).toBe('2030-01-06T16:00:00.000Z')
  })
})

describe('collectedBetween', () => {
  const p = (amount: number, received_at: string | null, review_status = 'approved') => ({ amount, received_at, review_status })
  it('sums approved payments with start <= received_at < end', () => {
    const rows = [
      p(100, '2030-01-07T00:00:00.000Z'), // start: included
      p(50.5, '2030-01-07T05:00:00.000Z'),
      p(70, '2030-01-07T08:00:00.000Z'), // end: excluded
      p(10, '2029-12-31T23:59:59.000Z'), // before
    ]
    expect(collectedBetween(rows, '2030-01-07T00:00:00.000Z', '2030-01-07T08:00:00.000Z')).toBe(150.5)
  })
  it('ignores rejected and pending payments and ones without a received time', () => {
    const rows = [p(100, '2030-01-07T01:00:00.000Z', 'rejected'), p(30, '2030-01-07T01:00:00.000Z', 'pending'), p(20, null), p(5, '2030-01-07T01:00:00.000Z')]
    expect(collectedBetween(rows, '2030-01-07T00:00:00.000Z', '2030-01-07T08:00:00.000Z')).toBe(5)
  })
  it('is 0 for no rows', () => {
    expect(collectedBetween([], 'a', 'b')).toBe(0)
  })
})

describe('monthToDate', () => {
  it('the 1st: one day against the 1st of last month', () => {
    expect(monthToDate('2030-05-01')).toEqual({ current: { from: '2030-05-01', to: '2030-05-01' }, previous: { from: '2030-04-01', to: '2030-04-01' } })
  })
  it('mid month', () => {
    expect(monthToDate('2030-02-15')).toEqual({ current: { from: '2030-02-01', to: '2030-02-15' }, previous: { from: '2030-01-01', to: '2030-01-15' } })
  })
  it('the 31st after a 30-day month clamps to its last day', () => {
    expect(monthToDate('2030-05-31').previous).toEqual({ from: '2030-04-01', to: '2030-04-30' })
  })
  it('the 29th, 30th and 31st after February', () => {
    expect(monthToDate('2030-03-29').previous).toEqual({ from: '2030-02-01', to: '2030-02-28' })
    expect(monthToDate('2030-03-30').previous).toEqual({ from: '2030-02-01', to: '2030-02-28' })
    expect(monthToDate('2030-03-31').previous).toEqual({ from: '2030-02-01', to: '2030-02-28' })
  })
  it('after a leap February', () => {
    expect(monthToDate('2032-03-29').previous).toEqual({ from: '2032-02-01', to: '2032-02-29' })
    expect(monthToDate('2032-03-31').previous).toEqual({ from: '2032-02-01', to: '2032-02-29' })
    expect(monthToDate('2032-03-28').previous).toEqual({ from: '2032-02-01', to: '2032-02-28' })
  })
  it('January compares with December of the year before', () => {
    expect(monthToDate('2030-01-31')).toEqual({ current: { from: '2030-01-01', to: '2030-01-31' }, previous: { from: '2029-12-01', to: '2029-12-31' } })
    expect(monthToDate('2030-01-01').previous).toEqual({ from: '2029-12-01', to: '2029-12-01' })
  })
})

describe('lastDays', () => {
  it('ascending, ending today, across a year boundary', () => {
    const days = lastDays('2030-01-07', 14)
    expect(days).toHaveLength(14)
    expect(days[0]).toBe('2029-12-25')
    expect(days[13]).toBe('2030-01-07')
    expect(days[1]).toBe('2029-12-26')
  })
  it('a count of 1 is today', () => {
    expect(lastDays('2030-01-07', 1)).toEqual(['2030-01-07'])
  })
})

describe('dailyTrend', () => {
  const daily = [
    { date: '2030-01-05', collected: 100, soldHours: 3 },
    { date: '2030-01-07', collected: 250.5, soldHours: 5.5 },
  ]
  const dates = ['2030-01-05', '2030-01-06', '2030-01-07']
  it('reads collected, with a missing date as 0', () => {
    expect(dailyTrend(daily, dates, 'collected')).toEqual([100, 0, 250.5])
  })
  it('reads soldHours', () => {
    expect(dailyTrend(daily, dates, 'soldHours')).toEqual([3, 0, 5.5])
  })
  it('empty daily gives zeros', () => {
    expect(dailyTrend([], dates, 'collected')).toEqual([0, 0, 0])
  })
})

describe('bookingsPerDay (venue calendar dates)', () => {
  const dates = ['2030-01-06', '2030-01-07', '2030-01-08']
  const b = (slot_start: string, status = 'confirmed') => ({ slot_start, status })
  it('counts by the date in the venue zone, not UTC', () => {
    const rows = [
      b('2030-01-06T17:00:00.000Z'), // 1 AM on the 7th in Manila
      b('2030-01-07T15:59:00.000Z'), // 11:59 PM on the 7th
      b('2030-01-07T16:00:00.000Z'), // midnight: the 8th
      b('2030-01-06T01:00:00.000Z'), // 9 AM on the 6th
    ]
    expect(bookingsPerDay(rows, dates, 'Asia/Manila')).toEqual([1, 2, 1])
  })
  it('counts only pending_payment, payment_submitted, confirmed and completed', () => {
    const at = '2030-01-07T02:00:00.000Z'
    const rows = [
      b(at, 'pending_payment'), b(at, 'payment_submitted'), b(at, 'confirmed'), b(at, 'completed'),
      b(at, 'cancelled'), b(at, 'expired'), b(at, 'rejected'),
    ]
    expect(bookingsPerDay(rows, dates, 'Asia/Manila')).toEqual([0, 4, 0])
  })
  it('ignores dates outside the list', () => {
    expect(bookingsPerDay([b('2030-02-01T02:00:00.000Z')], dates, 'Asia/Manila')).toEqual([0, 0, 0])
  })
})

describe('playedAndToCome', () => {
  it('played once the slot has ended (end <= now), the rest to come', () => {
    const now = new Date('2030-01-07T05:00:00.000Z')
    const rows = [
      { slot_end: '2030-01-07T03:00:00.000Z' },
      { slot_end: '2030-01-07T05:00:00.000Z' }, // ends exactly now: played
      { slot_end: '2030-01-07T05:00:01.000Z' },
      { slot_end: '2030-01-07T09:00:00.000Z' },
    ]
    expect(playedAndToCome(rows, now)).toEqual({ played: 2, toCome: 2 })
  })
  it('none', () => {
    expect(playedAndToCome([], new Date())).toEqual({ played: 0, toCome: 0 })
  })
})

describe('stillToCollect', () => {
  it('sums amount_due of pending_payment and payment_submitted only', () => {
    expect(stillToCollect([
      { status: 'pending_payment', amount_due: 100 },
      { status: 'payment_submitted', amount_due: 50.5 },
      { status: 'confirmed', amount_due: 40 },
      { status: 'completed', amount_due: 30 },
    ])).toBe(150.5)
  })
  it('is 0 for nothing unpaid', () => {
    expect(stillToCollect([])).toBe(0)
  })
})
