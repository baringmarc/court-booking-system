// T57.3, the builder's edge cases for openLine: hours that touch count as one, and a venue open around the clock.
import { describe, expect, it } from 'vitest'
import type { PublicSchedulePeriod } from './api'
import { openLine } from './hours'

const TZ = 'Asia/Manila'
const iso = (local: string) => new Date(`${local}:00+08:00`).toISOString()
const period = (start: string, end: string, court = 'A'): PublicSchedulePeriod => ({
  court_id: court, operating_date: start.slice(0, 10), period_start: iso(start), period_end: iso(end),
  booking_start: '2026-12-22', booking_end: '2027-01-21',
})
const at = (local: string) => new Date(iso(local))

describe('openLine edge cases (T57.3)', () => {
  it('periods that touch, on one court or across courts, read as one', () => {
    const morning = period('2026-12-22T06:00', '2026-12-22T12:00')
    const afternoon = period('2026-12-22T12:00', '2026-12-22T18:00')
    const evening = period('2026-12-22T18:00', '2026-12-22T22:00', 'B')
    expect(openLine([evening, afternoon, morning], TZ, at('2026-12-22T08:00'))).toBe('Open now until 10 PM')
  })

  it('a break ends the line at the break, and during it the line says when hours resume', () => {
    const periods = [period('2026-12-22T06:00', '2026-12-22T12:00'), period('2026-12-22T13:00', '2026-12-22T22:00')]
    expect(openLine(periods, TZ, at('2026-12-22T08:00'))).toBe('Open now until 12 PM')
    expect(openLine(periods, TZ, at('2026-12-22T12:30'))).toBe('Closed now. Opens at 1 PM')
  })

  it('open around the clock: "Open now", with no hour that is days away', () => {
    const days = ['2026-12-22', '2026-12-23', '2026-12-24'].map((d, i) => period(`${d}T00:00`, `2026-12-${23 + i}T00:00`))
    expect(openLine(days, TZ, at('2026-12-22T09:00'))).toBe('Open now')
  })
})
