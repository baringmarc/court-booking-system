// H33/H35: hourEndWaitMs says how long an e2e must wait so a walk-in is never submitted as the hour ends.
// Minutes are read in UTC: the venue zone (Asia/Manila, UTC+8) is a whole-hour offset, so hour boundaries coincide.
// H35: the dashboard's clock (useNow(30_000)) can still mark the ended hour "now" for up to DASHBOARD_CLOCK_MS after
// the top of the hour, so the wait also covers that settle time.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { hourEndWaitMs, DASHBOARD_CLOCK_MS } from './hour-boundary.ts'

describe('hourEndWaitMs (defaults: 2 min margin, dashboard clock settle)', () => {
  it('DASHBOARD_CLOCK_MS is 30 s', () => {
    expect(DASHBOARD_CLOCK_MS).toBe(30_000)
  })

  it('waits until the next hour plus the settle at 59:00 (60 s + 30 s)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:00Z'))).toBe(90_000)
  })

  it('does not wait at 57:59 (more than 2 minutes before the hour ends)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:57:59Z'))).toBe(0)
  })

  it('waits 150 s at 58:00 (the margin boundary: 120 s + 30 s)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:58:00Z'))).toBe(150_000)
  })

  it('waits the full settle (30 s) at exactly the top of the hour', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:00Z'))).toBe(30_000)
  })

  it('waits the remaining settle 20 s at 00:10 past the hour', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:10Z'))).toBe(20_000)
  })

  it('waits 1 ms at 00:29.999 past the hour', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:29.999Z'))).toBe(1)
  })

  it('does not wait at 00:30 past the hour (settle over)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:30Z'))).toBe(0)
  })

  it('does not wait mid-hour', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:30:00Z'))).toBe(0)
  })

  it('waits 30.5 s at 59:59.500 (500 ms to the hour + 30 s)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:59.500Z'))).toBe(30_500)
  })

  it('late night in Manila (23:59 local = 15:59 UTC) waits 90 s into midnight', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T15:59:00Z'))).toBe(90_000)
  })

  it('late night in Manila just after midnight (00:00:05 local = 16:00:05 UTC) waits 25 s', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T16:00:05Z'))).toBe(25_000)
  })

  it('early morning in Manila (06:59:30 local = 22:59:30 UTC the day before) waits 60 s', () => {
    expect(hourEndWaitMs(new Date('2026-12-10T22:59:30Z'))).toBe(60_000)
  })

  it('early morning in Manila (07:00:10 local = 23:00:10 UTC the day before) waits 20 s', () => {
    expect(hourEndWaitMs(new Date('2026-12-10T23:00:10Z'))).toBe(20_000)
  })

  it('honours a custom margin', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:55:00Z'), 5)).toBe(330_000)
    expect(hourEndWaitMs(new Date('2026-12-11T04:54:59Z'), 5)).toBe(0)
    expect(hourEndWaitMs(new Date('2026-12-11T04:57:00Z'), 1)).toBe(0)
  })

  it('honours a custom settle', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:00Z'), 2, 10_000)).toBe(70_000)
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:00Z'), 2, 10_000)).toBe(10_000)
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:10Z'), 2, 10_000)).toBe(0)
  })

  it('with settleMs 0 keeps the H33 rule (top of the hour returns 0)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:00Z'), 2, 0)).toBe(0)
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:00Z'), 2, 0)).toBe(60_000)
    expect(hourEndWaitMs(new Date('2026-12-11T04:58:00Z'), 2, 0)).toBe(120_000)
    expect(hourEndWaitMs(new Date('2026-12-11T04:57:59Z'), 2, 0)).toBe(0)
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:59.500Z'), 2, 0)).toBe(500)
  })
})

describe('DASHBOARD_CLOCK_MS drift guard', () => {
  it('equals the interval the admin dashboard passes to useNow', () => {
    const src = readFileSync(
      resolve(__dirname, '..', '..', 'src', 'features', 'admin', 'DashboardPage.tsx'),
      'utf8',
    )
    const calls = [...src.matchAll(/useNow\(\s*([\d_]+)\s*\)/g)]
    expect(calls).toHaveLength(1)
    expect(Number(calls[0][1].replaceAll('_', ''))).toBe(DASHBOARD_CLOCK_MS)
  })
})
