// H33: hourEndWaitMs says how long an e2e must wait so a walk-in is never submitted as the hour ends.
// Minutes are read in UTC: the venue zone (Asia/Manila, UTC+8) is a whole-hour offset, so hour boundaries coincide.
import { describe, it, expect } from 'vitest'
import { hourEndWaitMs } from './hour-boundary.ts'

describe('hourEndWaitMs', () => {
  it('waits until the next hour at 59:00 (60 s)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:00Z'))).toBe(60_000)
  })

  it('does not wait at 57:59 (more than 2 minutes before the hour ends)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:57:59Z'))).toBe(0)
  })

  it('waits exactly 120 s at 58:00 (the margin boundary)', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:58:00Z'))).toBe(120_000)
  })

  it('does not wait at the top of the hour', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T05:00:00Z'))).toBe(0)
  })

  it('waits the remaining 500 ms at 59:59.500', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T04:59:59.500Z'))).toBe(500)
  })

  it('late night in Manila (23:59 local = 15:59 UTC) waits 60 s into midnight', () => {
    expect(hourEndWaitMs(new Date('2026-12-11T15:59:00Z'))).toBe(60_000)
  })

  it('early morning in Manila (06:59:30 local = 22:59:30 UTC the day before) waits 30 s', () => {
    expect(hourEndWaitMs(new Date('2026-12-10T22:59:30Z'))).toBe(30_000)
  })

  it('honours a custom margin', () => {
    const margin = 5
    expect(hourEndWaitMs(new Date('2026-12-11T04:55:00Z'), margin)).toBe(300_000)
    expect(hourEndWaitMs(new Date('2026-12-11T04:54:59Z'), margin)).toBe(0)
    expect(hourEndWaitMs(new Date('2026-12-11T04:57:00Z'), 1)).toBe(0)
  })
})
