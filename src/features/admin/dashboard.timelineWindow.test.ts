// T42.3: the window the timeline opens on. Whole hours counted from the day's start; the window starts at the hour
// before now's hour, clamped to the day. Manila is UTC+8 (the maths ignores the zone); 2030-01-07.
import { describe, expect, it } from 'vitest'
import * as dashboard from './dashboard'

type Span = { start: string; end: string }
const api = dashboard as unknown as {
  TIMELINE_HOUR_PX: number
  timelineWindow: (day: Span, now: Date, hours?: number) => Span
}
const timelineWindow = (day: Span, now: Date, hours?: number) => api.timelineWindow(day, now, hours)

// Hour h (0-30) on 2030-01-07 in Manila, as an ISO instant; fractions are minutes.
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, 0, Math.round(h * 60) - 8 * 60)).toISOString()
const day = (from: number, to: number) => ({ start: at(from), end: at(to) })
const ms = (iso: string) => Date.parse(iso)
const expectWindow = (w: Span, from: number, to: number) => {
  expect(ms(w.start)).toBe(ms(at(from)))
  expect(ms(w.end)).toBe(ms(at(to)))
}

describe('TIMELINE_HOUR_PX (T42.3)', () => {
  it('is 56, the --tl-hour of src/index.css', () => {
    expect(api.TIMELINE_HOUR_PX).toBe(56)
  })
})

describe('timelineWindow (T42.3)', () => {
  it('mid-day: 5 hours from the hour before now (10:30 on 6 AM-10 PM is 9 AM-2 PM)', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(10.5))), 9, 14)
  })

  it('mid-day, now exactly on the hour (10:00 is 9 AM-2 PM)', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(10))), 9, 14)
  })

  it('early morning (7:15 on 6 AM-10 PM) clamps to opening: 6 AM-11 AM', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(7.25))), 6, 11)
  })

  it('before opening it is the first 5 hours', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(4))), 6, 11)
    expectWindow(timelineWindow(day(6, 22), new Date(at(-3))), 6, 11)
  })

  it('after closing it is the last 5 hours', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(23))), 17, 22)
    expectWindow(timelineWindow(day(6, 22), new Date(at(22))), 17, 22)
  })

  it('late evening (21:30 on 6 AM-10 PM) clamps near closing to the last 5 hours', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(21.5))), 17, 22)
  })

  it('an overnight day (6 PM-2 AM next day) works the same way', () => {
    expectWindow(timelineWindow(day(18, 26), new Date(at(18.5))), 18, 23)
    expectWindow(timelineWindow(day(18, 26), new Date(at(21.1))), 20, 25)
    // 11:30 PM is index 5, so the window would start at 10 PM and run past 2 AM: clamped to the last 5 hours.
    expectWindow(timelineWindow(day(18, 26), new Date(at(23.5))), 21, 26)
    // 12:30 AM the next day (24.5) and after closing.
    expectWindow(timelineWindow(day(18, 26), new Date(at(24.5))), 21, 26)
    expectWindow(timelineWindow(day(18, 26), new Date(at(27))), 21, 26)
    expectWindow(timelineWindow(day(18, 26), new Date(at(15))), 18, 23)
  })

  it('a day shorter than the window is the whole day', () => {
    expectWindow(timelineWindow(day(17, 20), new Date(at(18.5))), 17, 20)
    expectWindow(timelineWindow(day(17, 20), new Date(at(12))), 17, 20)
    expectWindow(timelineWindow(day(17, 20), new Date(at(23))), 17, 20)
  })

  it('a day exactly as long as the window is the whole day', () => {
    expectWindow(timelineWindow(day(17, 22), new Date(at(20))), 17, 22)
  })

  it('takes the window length as a third argument', () => {
    expectWindow(timelineWindow(day(6, 22), new Date(at(10.5)), 3), 9, 12)
  })
})
