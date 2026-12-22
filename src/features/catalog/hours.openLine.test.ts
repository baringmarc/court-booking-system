// T57.3: the venue page's one open/closed line, from the public schedule (venue zone Asia/Manila, UTC+8).
import { describe, expect, it } from 'vitest'
import type { PublicSchedulePeriod } from './api'
import { openLine } from './hours'

const TZ = 'Asia/Manila'
const period = (date: string, start: string, end: string, court = 'A'): PublicSchedulePeriod => ({
  court_id: court, operating_date: date,
  period_start: new Date(start).toISOString(), period_end: new Date(end).toISOString(),
  booking_start: '2026-12-22', booking_end: '2027-01-21',
})
const at = (local: string) => new Date(`${local}+08:00`)
// 2026-12-22 is a Tuesday; 6 AM to midnight.
const tue = period('2026-12-22', '2026-12-22T06:00:00+08:00', '2026-12-23T00:00:00+08:00')
const wed = period('2026-12-23', '2026-12-23T06:00:00+08:00', '2026-12-24T00:00:00+08:00')
const fri = period('2026-12-25', '2026-12-25T06:00:00+08:00', '2026-12-25T22:00:00+08:00')

describe('openLine (T57.3)', () => {
  it('inside a period: "Open now until 12 AM"', () => {
    expect(openLine([tue, wed], TZ, at('2026-12-22T10:00:00'))).toBe('Open now until 12 AM')
  })

  it('at the period start it is already open', () => {
    expect(openLine([tue], TZ, at('2026-12-22T06:00:00'))).toBe('Open now until 12 AM')
  })

  it('takes the latest end among the courts open now, in any order', () => {
    const early = period('2026-12-22', '2026-12-22T06:00:00+08:00', '2026-12-22T20:00:00+08:00', 'B')
    const late = period('2026-12-22', '2026-12-22T08:00:00+08:00', '2026-12-22T22:00:00+08:00', 'C')
    expect(openLine([late, early], TZ, at('2026-12-22T10:00:00'))).toBe('Open now until 10 PM')
  })

  it('after midnight on an overnight period it is still open', () => {
    const night = period('2026-12-22', '2026-12-22T18:00:00+08:00', '2026-12-23T02:00:00+08:00')
    expect(openLine([night], TZ, at('2026-12-23T01:00:00'))).toBe('Open now until 2 AM')
  })

  it('exactly at a period end it is closed', () => {
    expect(openLine([tue, wed], TZ, at('2026-12-23T00:00:00'))).toBe('Closed now. Opens at 6 AM')
  })

  it('early morning, next start today in the venue zone (still yesterday in UTC): "Closed now. Opens at 6 AM"', () => {
    expect(openLine([wed], TZ, at('2026-12-23T05:00:00'))).toBe('Closed now. Opens at 6 AM')
  })

  it('late night, next start tomorrow (the same UTC day): "Closed now. Opens tomorrow at 6 AM"', () => {
    const toTen = period('2026-12-22', '2026-12-22T06:00:00+08:00', '2026-12-22T22:00:00+08:00')
    expect(openLine([toTen, wed], TZ, at('2026-12-22T23:00:00'))).toBe('Closed now. Opens tomorrow at 6 AM')
  })

  it('later than tomorrow names the weekday: "Closed now. Opens Fri at 6 AM"', () => {
    expect(openLine([tue, fri], TZ, at('2026-12-23T10:00:00'))).toBe('Closed now. Opens Fri at 6 AM')
  })

  it('takes the earliest start ahead, in any order', () => {
    expect(openLine([fri, wed], TZ, at('2026-12-23T01:00:00'))).toBe('Closed now. Opens at 6 AM')
  })

  it('nothing ahead, or no periods at all: null', () => {
    expect(openLine([tue], TZ, at('2026-12-23T09:00:00'))).toBeNull()
    expect(openLine([], TZ, at('2026-12-22T09:00:00'))).toBeNull()
  })
})
