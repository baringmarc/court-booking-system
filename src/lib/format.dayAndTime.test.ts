// T42.1: the page head's "Monday, January 7 · 10:30 AM" line. Manila is UTC+8.
import { describe, expect, it } from 'vitest'
import * as format from './format'

// Looked up by name so the file type-checks before the export exists.
const formatDayAndTime = (date: string, now: Date, tz: string) =>
  (format as unknown as { formatDayAndTime: (d: string, n: Date, tz: string) => string }).formatDayAndTime(date, now, tz)

describe('formatDayAndTime', () => {
  it('long weekday and month for the operating day, then the venue clock time with AM/PM', () => {
    expect(formatDayAndTime('2030-01-07', new Date('2030-01-07T02:30:00.000Z'), 'Asia/Manila')).toBe('Monday, January 7 · 10:30 AM')
  })

  it('late night: an overnight venue at 1:05 AM on Jan 7 still shows the operating day Jan 6', () => {
    expect(formatDayAndTime('2030-01-06', new Date('2030-01-06T17:05:00.000Z'), 'Asia/Manila')).toBe('Sunday, January 6 · 1:05 AM')
  })

  it('early morning: 7:00 AM local (the previous day in UTC) reads 7:00 AM', () => {
    expect(formatDayAndTime('2030-01-07', new Date('2030-01-06T23:00:00.000Z'), 'Asia/Manila')).toBe('Monday, January 7 · 7:00 AM')
  })

  it('afternoon uses PM and noon is 12:00 PM', () => {
    expect(formatDayAndTime('2030-01-07', new Date('2030-01-07T04:00:00.000Z'), 'Asia/Manila')).toBe('Monday, January 7 · 12:00 PM')
    expect(formatDayAndTime('2030-01-07', new Date('2030-01-07T11:45:00.000Z'), 'Asia/Manila')).toBe('Monday, January 7 · 7:45 PM')
  })
})
