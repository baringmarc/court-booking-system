import { describe, expect, it } from 'vitest'
import { averagePerDay, chartMax, revenueChartPoints } from './earnings'

const day = (date: string, collected: number, soldHours = 0) => ({ date, collected, soldHours })

describe('revenueChartPoints (T40.5)', () => {
  it('pairs day i with the previous period day i', () => {
    const current = [day('2026-10-19', 400, 2), day('2026-10-20', 0, 0), day('2026-10-21', 250, 1.5)]
    const previous = [day('2026-10-12', 300), day('2026-10-13', 100), day('2026-10-14', 0)]
    expect(revenueChartPoints(current, previous)).toEqual([
      { date: '2026-10-19', collected: 400, soldHours: 2, previousDate: '2026-10-12', previousCollected: 300, toCome: false },
      { date: '2026-10-20', collected: 0, soldHours: 0, previousDate: '2026-10-13', previousCollected: 100, toCome: false },
      { date: '2026-10-21', collected: 250, soldHours: 1.5, previousDate: '2026-10-14', previousCollected: 0, toCome: false },
    ])
  })

  it('has null previous fields when there is no previous period', () => {
    expect(revenueChartPoints([day('2026-10-19', 400, 2)], undefined)).toEqual([
      { date: '2026-10-19', collected: 400, soldHours: 2, previousDate: null, previousCollected: null, toCome: false },
    ])
  })

  it('has null previous fields past the end of a shorter previous period', () => {
    const points = revenueChartPoints([day('2026-10-19', 1), day('2026-10-20', 2), day('2026-10-21', 3)], [day('2026-10-12', 9)])
    expect(points.map((p) => [p.previousDate, p.previousCollected])).toEqual([['2026-10-12', 9], [null, null], [null, null]])
  })

  it('is empty for no days', () => {
    expect(revenueChartPoints([], [day('2026-10-12', 9)])).toEqual([])
  })
})

describe('revenueChartPoints axis end (T42.6)', () => {
  const current = [day('2026-10-26', 400, 2), day('2026-10-27', 150, 1), day('2026-10-28', 250, 1.5)]
  const previous = [day('2026-10-19', 300), day('2026-10-20', 100), day('2026-10-21', 50)]

  it('appends the days after the last one up to the axis end as to come, with nothing collected', () => {
    const points = revenueChartPoints(current, previous, '2026-11-01')
    expect(points.map((p) => p.date)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01'])
    expect(points.map((p) => p.toCome)).toEqual([false, false, false, true, true, true, true])
    for (const p of points.slice(3)) {
      expect(p).toMatchObject({ collected: 0, soldHours: 0, toCome: true })
    }
  })

  it('leaves the real days as they are and has no previous values for the to-come days', () => {
    const points = revenueChartPoints(current, previous, '2026-11-01')
    expect(points[0]).toEqual({ date: '2026-10-26', collected: 400, soldHours: 2, previousDate: '2026-10-19', previousCollected: 300, toCome: false })
    expect(points[3].previousCollected).toBeNull()
    expect(points[3].previousDate).toBeNull()
  })

  it('crosses a month end when the axis does', () => {
    const points = revenueChartPoints([day('2026-12-30', 10)], undefined, '2027-01-02')
    expect(points.map((p) => p.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(points.map((p) => p.toCome)).toEqual([false, true, true, true])
  })

  it('adds nothing when the last day is the axis end', () => {
    const points = revenueChartPoints(current, previous, '2026-10-28')
    expect(points).toHaveLength(3)
    expect(points.every((p) => !p.toCome)).toBe(true)
  })

  it('adds nothing without an axis end, and every real day is not to come', () => {
    expect(revenueChartPoints(current, previous)).toHaveLength(3)
    expect(revenueChartPoints(current, previous).every((p) => p.toCome === false)).toBe(true)
  })

  it('the chart max ignores the to-come days', () => {
    expect(chartMax(revenueChartPoints(current, previous, '2026-11-01'))).toBe(400)
  })
})

describe('chartMax (T40.5)', () => {
  it('is the largest of every collected and previousCollected value', () => {
    const points = revenueChartPoints([day('a', 100), day('b', 250)], [day('c', 900), day('d', 40)])
    expect(chartMax(points)).toBe(900)
    expect(chartMax(revenueChartPoints([day('a', 100), day('b', 250)], [day('c', 90)]))).toBe(250)
  })

  it('ignores a missing previous period', () => {
    expect(chartMax(revenueChartPoints([day('a', 100), day('b', 250)], undefined))).toBe(250)
  })

  it('is 0 when everything is zero, and for no points', () => {
    expect(chartMax(revenueChartPoints([day('a', 0)], [day('b', 0)]))).toBe(0)
    expect(chartMax([])).toBe(0)
  })
})

describe('averagePerDay (T40.5)', () => {
  it('divides the total by the days, rounded to 2 decimals', () => {
    expect(averagePerDay(700, 7)).toBe(100)
    expect(averagePerDay(1000, 3)).toBe(333.33)
    expect(averagePerDay(2000, 3)).toBe(666.67)
    expect(averagePerDay(0, 31)).toBe(0)
  })

  it('is 0 when there are no days', () => {
    expect(averagePerDay(500, 0)).toBe(0)
    expect(averagePerDay(500, -2)).toBe(0)
  })
})
