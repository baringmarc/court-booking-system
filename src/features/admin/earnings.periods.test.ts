// T42.6: Insights' periods run to today, are compared with the same days before, and Earnings reads as one receipt.
import { describe, expect, it } from 'vitest'
import {
  averagePerDay, comparisonRange, parseEarnings, periodEnd, periodFromParam, periodRange, previousLabel, rangeDays,
  withComparison, yourEarnings,
} from './earnings'

// 2026-10-25 is a Sunday, so 2026-10-26 is a Monday and 2026-12-28 a Monday; 2027-01-01 is a Friday.
describe('periodRange: This week, This month and Last month run to date (T42.6)', () => {
  it('This week is Monday to today', () => {
    expect(periodRange('week', '2026-10-26')).toEqual({ from: '2026-10-26', to: '2026-10-26' }) // a Monday: one day
    expect(periodRange('week', '2026-10-28')).toEqual({ from: '2026-10-26', to: '2026-10-28' }) // mid-week
    expect(periodRange('week', '2026-10-25')).toEqual({ from: '2026-10-19', to: '2026-10-25' }) // a Sunday: the whole week
    expect(periodRange('week', '2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-01' }) // across the year
  })

  it('This month is the 1st to today: on the 1st, mid-month and on the last day', () => {
    expect(periodRange('month', '2026-11-01')).toEqual({ from: '2026-11-01', to: '2026-11-01' })
    expect(periodRange('month', '2026-10-25')).toEqual({ from: '2026-10-01', to: '2026-10-25' })
    expect(periodRange('month', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodRange('month', '2028-02-29')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('Last month is the whole previous calendar month: on the 1st, mid-month and on the last day', () => {
    expect(periodRange('last-month', '2026-11-01')).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(periodRange('last-month', '2026-10-25')).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(periodRange('last-month', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(periodRange('last-month', '2028-03-15')).toEqual({ from: '2028-02-01', to: '2028-02-29' }) // a leap year
  })

  it('Last month in January is December of the year before', () => {
    expect(periodRange('last-month', '2027-01-01')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodRange('last-month', '2027-01-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('Today and Custom are unchanged', () => {
    expect(periodRange('today', '2026-10-28')).toEqual({ from: '2026-10-28', to: '2026-10-28' })
    expect(periodRange('custom', '2026-10-25', { from: '2026-09-01', to: '2026-09-15' })).toEqual({ from: '2026-09-01', to: '2026-09-15' })
  })
})

describe('comparisonRange: the same days of the period before (T42.6)', () => {
  it('is null for Today and Custom (get_earnings\' own previous range is already right)', () => {
    expect(comparisonRange('today', '2026-10-25')).toBeNull()
    expect(comparisonRange('custom', '2026-10-25', { from: '2026-09-01', to: '2026-09-15' })).toBeNull()
  })

  it('This week compares with the same number of days of the week before', () => {
    expect(comparisonRange('week', '2026-10-25')).toEqual({ from: '2026-10-12', to: '2026-10-18' }) // Sunday: 7 days
    expect(comparisonRange('week', '2026-10-28')).toEqual({ from: '2026-10-19', to: '2026-10-21' }) // Wednesday: 3 days
    expect(comparisonRange('week', '2026-10-26')).toEqual({ from: '2026-10-19', to: '2026-10-19' }) // Monday: 1 day
    expect(comparisonRange('week', '2027-01-01')).toEqual({ from: '2026-12-21', to: '2026-12-25' }) // across the year
  })

  it('This month compares with the same days of last month, clamped to its last day', () => {
    expect(comparisonRange('month', '2026-10-25')).toEqual({ from: '2026-09-01', to: '2026-09-25' })
    expect(comparisonRange('month', '2026-11-01')).toEqual({ from: '2026-10-01', to: '2026-10-01' })
    expect(comparisonRange('month', '2026-10-31')).toEqual({ from: '2026-09-01', to: '2026-09-30' }) // Sept has 30 days
    expect(comparisonRange('month', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(comparisonRange('month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-15' }) // January rolls back a year
  })

  it('Last month compares with the whole month before it', () => {
    expect(comparisonRange('last-month', '2026-10-25')).toEqual({ from: '2026-08-01', to: '2026-08-31' })
    expect(comparisonRange('last-month', '2027-01-10')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(comparisonRange('last-month', '2026-02-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(comparisonRange('last-month', '2026-03-15')).toEqual({ from: '2026-01-01', to: '2026-01-31' })
  })

  it('has as many days as the period it is compared with (except a clamped month)', () => {
    for (const today of ['2026-10-25', '2026-10-26', '2026-10-28', '2027-01-01']) {
      expect(rangeDays(comparisonRange('week', today)!)).toBe(rangeDays(periodRange('week', today)))
    }
  })
})

describe('periodEnd: where the chart axis runs to (T42.6)', () => {
  it('is the Sunday of the week for This week', () => {
    expect(periodEnd('week', '2026-10-25')).toBe('2026-10-25')
    expect(periodEnd('week', '2026-10-28')).toBe('2026-11-01')
    expect(periodEnd('week', '2026-10-26')).toBe('2026-11-01')
  })

  it('is the last day of the month for This month', () => {
    expect(periodEnd('month', '2026-10-25')).toBe('2026-10-31')
    expect(periodEnd('month', '2026-11-01')).toBe('2026-11-30')
    expect(periodEnd('month', '2028-02-10')).toBe('2028-02-29')
  })

  it('is the range end for Today and Last month', () => {
    expect(periodEnd('today', '2026-10-25')).toBe('2026-10-25')
    expect(periodEnd('last-month', '2026-10-25')).toBe('2026-09-30')
  })
})

describe('previousLabel (T42.6)', () => {
  it('names each comparison', () => {
    expect(previousLabel('today', 1)).toBe('yesterday')
    expect(previousLabel('week', 3)).toBe('last week')
    expect(previousLabel('month', 25)).toBe('last month')
    expect(previousLabel('last-month', 30)).toBe('the month before')
    expect(previousLabel('custom', 12)).toBe('the previous 12 days')
  })
})

describe('periodFromParam (T42.6)', () => {
  it('reads the four presets', () => {
    expect(periodFromParam('today')).toBe('today')
    expect(periodFromParam('week')).toBe('week')
    expect(periodFromParam('month')).toBe('month')
    expect(periodFromParam('last-month')).toBe('last-month')
  })

  it('reads no, an unknown or a custom value as This month', () => {
    expect(periodFromParam(null)).toBe('month')
    expect(periodFromParam('')).toBe('month')
    expect(periodFromParam('bogus')).toBe('month')
    expect(periodFromParam('custom')).toBe('month')
    expect(periodFromParam('WEEK')).toBe('month')
  })
})

describe('average per day over the days so far (T42.6)', () => {
  it('divides This month by the days up to today, not the whole month', () => {
    const days = rangeDays(periodRange('month', '2026-10-25'))
    expect(days).toBe(25)
    expect(averagePerDay(1500, days)).toBe(60)
  })

  it('on the 1st it is the day\'s whole total', () => {
    expect(averagePerDay(900, rangeDays(periodRange('month', '2026-11-01')))).toBe(900)
  })

  it('divides This week by the days since Monday', () => {
    expect(averagePerDay(1000, rangeDays(periodRange('week', '2026-10-28')))).toBe(333.33)
  })
})

describe('yourEarnings: the owner\'s earnings less what was refunded (T42.6)', () => {
  const split = { totalRevenue: 1500, ownerEarnings: 1480, plotlineFees: 20 }

  it('is the owner earnings when nothing was refunded', () => {
    expect(yourEarnings(split, 0)).toBe(1480)
  })

  it('takes the refunded total off', () => {
    expect(yourEarnings(split, 200)).toBe(1280)
    expect(yourEarnings(split, 1480)).toBe(0)
  })

  it('rounds to the centavo', () => {
    expect(yourEarnings({ totalRevenue: 1, ownerEarnings: 0.3, plotlineFees: 0 }, 0.1)).toBe(0.2)
    expect(yourEarnings({ totalRevenue: 100.1, ownerEarnings: 100.1, plotlineFees: 0 }, 0.2)).toBe(99.9)
  })

  it('adds up: collected less refunded less fees', () => {
    const collected = 1500
    const refunded = 150.5
    expect(yourEarnings(split, refunded)).toBe(Math.round((collected - refunded - split.plotlineFees) * 100) / 100)
  })
})

describe('withComparison: the period with another range\'s figures as the comparison (T42.6)', () => {
  const earnings = (from: string, to: string, total: number, refunded: number, fees: number) => parseEarnings({
    from, to,
    collected: { total, count: 3, by_method: [{ method: 'cash', amount: total, count: 3 }] },
    previous: { from: '2000-01-01', to: '2000-01-02', total: 1, count: 1, by_method: [] },
    refunded: { total: refunded, count: 1, by_method: [{ method: 'gcash', amount: refunded, count: 1 }], previous: { from: '2000-01-01', to: '2000-01-02', total: 1, count: 1, by_method: [] } },
    net: { total: total - refunded, previous: { total: 1 } },
    daily: [{ date: from, collected: total, sold_hours: 2 }],
    split: { total_revenue: total, plotline_fees: fees, owner_earnings: total - fees, previous: { total_revenue: 1, plotline_fees: 0, owner_earnings: 1 } },
  })

  const current = earnings('2026-10-01', '2026-10-25', 1500, 200, 20)
  const other = earnings('2026-09-01', '2026-09-25', 1000, 100, 10)

  it('takes the collected figures and dates of the other range as previous', () => {
    const merged = withComparison(current, other)
    expect(merged.previous).toMatchObject({ from: '2026-09-01', to: '2026-09-25', total: 1000, count: 3 })
    expect(merged.previous.byMethod).toEqual(other.collected.byMethod)
  })

  it('takes refunded, net and split previous from the other range\'s current figures', () => {
    const merged = withComparison(current, other)
    expect(merged.refunded.previous).toMatchObject({ from: '2026-09-01', to: '2026-09-25', total: 100, count: 1 })
    expect(merged.net.previous).toEqual({ total: 900 })
    expect(merged.split.previous).toEqual({ totalRevenue: 1000, ownerEarnings: 990, plotlineFees: 10 })
  })

  it('keeps the period\'s own figures', () => {
    const merged = withComparison(current, other)
    expect(merged.from).toBe('2026-10-01')
    expect(merged.to).toBe('2026-10-25')
    expect(merged.collected).toEqual(current.collected)
    expect(merged.refunded.total).toBe(200)
    expect(merged.net.total).toBe(1300)
    expect(merged.split.current).toEqual(current.split.current)
    expect(merged.daily).toEqual(current.daily)
  })

  it('does not change either argument', () => {
    const before = JSON.stringify([current, other])
    withComparison(current, other)
    expect(JSON.stringify([current, other])).toBe(before)
  })
})
