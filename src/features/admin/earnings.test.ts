import { describe, expect, it } from 'vitest'
import {
  barShares, formatHours, formatShare, occupancy, parseEarnings, periodRange, previousLabel, rangeDays,
  rangeProblem, weekStart,
} from './earnings'

describe('periods', () => {
  it('starts weeks on Monday', () => {
    expect(weekStart('2026-10-26')).toBe('2026-10-26') // a Monday
    expect(weekStart('2026-10-25')).toBe('2026-10-19') // a Sunday belongs to the week before
    expect(weekStart('2026-10-28')).toBe('2026-10-26')
    expect(weekStart('2027-01-01')).toBe('2026-12-28') // across a year
  })

  it('covers the periods to date (T42.6: the whole-week and whole-month ranges are gone)', () => {
    expect(periodRange('today', '2026-10-28')).toEqual({ from: '2026-10-28', to: '2026-10-28' })
    expect(periodRange('week', '2026-10-25')).toEqual({ from: '2026-10-19', to: '2026-10-25' })
    expect(periodRange('month', '2026-10-25')).toEqual({ from: '2026-10-01', to: '2026-10-25' })
    expect(periodRange('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-10' }) // a leap year
    expect(periodRange('month', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodRange('last-month', '2026-11-10')).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(periodRange('custom', '2026-10-25', { from: '2026-09-01', to: '2026-09-15' })).toEqual({ from: '2026-09-01', to: '2026-09-15' })
  })

  it('counts days and checks custom ranges', () => {
    expect(rangeDays({ from: '2026-10-25', to: '2026-10-25' })).toBe(1)
    expect(rangeDays({ from: '2026-01-01', to: '2026-12-31' })).toBe(365)
    expect(rangeProblem({ from: '2026-10-25', to: '2026-10-24' })).toBe('The end date is before the start date.')
    expect(rangeProblem({ from: '2026-01-01', to: '2027-01-01' })).toBe(null) // 366 days
    expect(rangeProblem({ from: '2026-01-01', to: '2027-01-02' })).toBe('Choose a range of up to 366 days.')
  })

  it('names the previous period', () => {
    expect(previousLabel('today', 1)).toBe('yesterday')
    expect(previousLabel('week', 7)).toBe('last week')
    expect(previousLabel('month', 31)).toBe('last month')
    expect(previousLabel('last-month', 30)).toBe('the month before')
    expect(previousLabel('custom', 31)).toBe('the previous 31 days')
  })
})

describe('parseEarnings', () => {
  it('reads the RPC result into numbers', () => {
    const e = parseEarnings({
      from: '2026-10-19', to: '2026-10-25', timezone: 'Asia/Manila',
      collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 600, count: 1 }] },
      previous: { from: '2026-10-12', to: '2026-10-18', total: 250, count: 1, by_method: [] },
      refunds_due: { count: 1, total: 300 },
      daily: [{ date: '2026-10-19', collected: 400, sold_hours: 2 }],
      courts: [{ court_id: 'A', name: 'Court 1', sport: 'tennis', open_hours: 104, blackout_hours: 8, sold_hours: 3, open_play_hours: 0 }],
      sports: [{ sport: 'tennis', open_hours: 104, blackout_hours: 8, sold_hours: 3, open_play_hours: 0 }],
      coming_up: { count: 2, value: 1300 },
    })
    expect(e.collected).toEqual({ total: 1500, count: 3, byMethod: [{ method: 'cash', paidWith: null, amount: 600, count: 1 }] })
    expect(e.previous).toMatchObject({ from: '2026-10-12', to: '2026-10-18', total: 250 })
    expect(e.refundsDue).toEqual({ count: 1, total: 300 })
    expect(e.daily).toEqual([{ date: '2026-10-19', collected: 400, soldHours: 2 }])
    expect(e.courts[0]).toEqual({ courtId: 'A', name: 'Court 1', sport: 'tennis', openHours: 104, blackoutHours: 8, soldHours: 3, openPlayHours: 0 })
    expect(e.comingUp).toEqual({ count: 2, value: 1300 })
  })

  it('reads numeric strings and treats missing parts as empty', () => {
    const e = parseEarnings({ collected: { total: '12.50' }, courts: null })
    expect(e.collected).toEqual({ total: 12.5, count: 0, byMethod: [] })
    expect(e.courts).toEqual([])
    expect(e.daily).toEqual([])
    expect(e.comingUp).toEqual({ count: 0, value: 0 })
  })

  it('reads the revenue split for the period and the one before (T11.14)', () => {
    const e = parseEarnings({
      collected: { total: 1500, count: 3, by_method: [] },
      split: {
        total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480,
        previous: { total_revenue: '1000.00', plotline_fees: '10.00', owner_earnings: '990.00' },
      },
    })
    expect(e.split).toEqual({
      current: { totalRevenue: 1500, ownerEarnings: 1480, plotlineFees: 20 },
      previous: { totalRevenue: 1000, ownerEarnings: 990, plotlineFees: 10 },
    })
  })

  it('reads a missing split, or missing parts of it, as zero (T11.14)', () => {
    const zero = { totalRevenue: 0, ownerEarnings: 0, plotlineFees: 0 }
    expect(parseEarnings({}).split).toEqual({ current: zero, previous: zero })
    expect(parseEarnings({ split: null }).split).toEqual({ current: zero, previous: zero })
    expect(parseEarnings({ split: { total_revenue: 350, plotline_fees: 10 } }).split).toEqual({
      current: { totalRevenue: 350, ownerEarnings: 0, plotlineFees: 10 },
      previous: zero,
    })
  })
})

describe('figures', () => {
  const h = (openHours: number, blackoutHours: number, soldHours: number) => ({ openHours, blackoutHours, soldHours, openPlayHours: 0 })

  it('works out occupancy from bookable hours', () => {
    expect(occupancy(h(100, 20, 40))).toBe(0.5)
    expect(occupancy(h(16, 0, 0))).toBe(0)
  })

  it('has no occupancy when nothing was bookable', () => {
    expect(occupancy(h(0, 0, 0))).toBeNull()
    expect(occupancy(h(16, 16, 0))).toBeNull()
  })

  it('caps occupancy at 100% (a booking under a blackout counts as both)', () => {
    expect(occupancy(h(10, 8, 4))).toBe(1)
  })

  it('formats shares and hours', () => {
    expect(formatShare(0.426)).toBe('43%')
    expect(formatShare(null)).toBe('—')
    // T42.7: a share above 0 that rounds to 0% reads "<1%"; exactly 0 stays "0%".
    expect(formatShare(0.004)).toBe('<1%')
    expect(formatShare(0.0001)).toBe('<1%')
    expect(formatShare(0)).toBe('0%')
    expect(formatShare(0.005)).toBe('1%')
    expect(formatShare(0.01)).toBe('1%')
    expect(formatShare(1)).toBe('100%')
    expect(formatHours(12)).toBe('12 h')
    expect(formatHours(1.25)).toBe('1.3 h')
  })

  it('sizes bars against the best day', () => {
    expect(barShares([0, 50, 100])).toEqual([0, 0.5, 1])
    expect(barShares([0, 0])).toEqual([0, 0])
    expect(barShares([])).toEqual([])
  })
})

