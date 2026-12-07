// T40.2: pure logic behind the dashboard's courts timeline. Manila is UTC+8, so 6 AM local is 22:00Z the day before.
import { describe, expect, it } from 'vitest'
import type { DisplayStatus } from '../booking/status'
import * as dashboard from './dashboard'

// The planned signatures, typed here so this file compiles before the exports exist (L1).
type Span = { start: string; end: string }
const api = dashboard as unknown as {
  TIMELINE_STATE_LABELS: Record<string, string>
  bookingTimelineState: (status: DisplayStatus) => string | null
  timelineDay: (slots: { slot_start: string; slot_end: string }[], bookings: { slot_start: string; slot_end: string }[]) => Span | null
  timelineHourStarts: (day: Span) => string[]
  blockPosition: (block: Span, day: Span) => { top: number; height: number }
  nowLinePosition: (now: Date, day: Span) => number | null
}
const { TIMELINE_STATE_LABELS } = api
const bookingTimelineState: typeof api.bookingTimelineState = (s) => api.bookingTimelineState(s)
const timelineDay: typeof api.timelineDay = (a, b) => api.timelineDay(a, b)
const timelineHourStarts: typeof api.timelineHourStarts = (d) => api.timelineHourStarts(d)
const blockPosition: typeof api.blockPosition = (b, d) => api.blockPosition(b, d)
const nowLinePosition: typeof api.nowLinePosition = (n, d) => api.nowLinePosition(n, d)

// Hour h (0-30) on 2030-01-07 in Manila, as an ISO instant.
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h - 8)).toISOString()
const span = (from: number, to: number) => ({ slot_start: at(from), slot_end: at(to) })
const range = (from: number, to: number) => ({ start: at(from), end: at(to) })

describe('bookingTimelineState', () => {
  it('maps each booking status to a timeline state', () => {
    expect(bookingTimelineState('confirmed')).toBe('paid')
    expect(bookingTimelineState('pending_payment')).toBe('waiting')
    expect(bookingTimelineState('payment_submitted')).toBe('proof')
  })

  it('treats a completed booking as paid', () => {
    expect(bookingTimelineState('completed')).toBe('paid')
  })

  it('has no state for expired, rejected or cancelled bookings', () => {
    expect(bookingTimelineState('expired')).toBeNull()
    expect(bookingTimelineState('rejected')).toBeNull()
    expect(bookingTimelineState('cancelled')).toBeNull()
  })

  it('labels every state in words', () => {
    expect(TIMELINE_STATE_LABELS).toEqual({
      paid: 'Paid', waiting: 'Waiting for payment', proof: 'Proof to review', open_play: 'Open play', closed: 'Closed',
    })
  })
})

describe('timelineDay', () => {
  it('spans the earliest start to the latest end across slots and bookings', () => {
    const day = timelineDay([span(6, 22)], [])
    expect(Date.parse(day!.start)).toBe(Date.parse(at(6)))
    expect(Date.parse(day!.end)).toBe(Date.parse(at(22)))
  })

  it('spans a day with a break from the first opening to the last closing', () => {
    const day = timelineDay([span(6, 12), span(14, 22)], [])
    expect(Date.parse(day!.start)).toBe(Date.parse(at(6)))
    expect(Date.parse(day!.end)).toBe(Date.parse(at(22)))
  })

  it('stretches to a booking outside the slots', () => {
    const day = timelineDay([span(8, 10)], [span(7, 11)])
    expect(Date.parse(day!.start)).toBe(Date.parse(at(7)))
    expect(Date.parse(day!.end)).toBe(Date.parse(at(11)))
  })

  it('is null when there are no slots and no bookings', () => {
    expect(timelineDay([], [])).toBeNull()
  })
})

describe('timelineHourStarts', () => {
  it('lists every whole hour up to but excluding the end', () => {
    const hours = timelineHourStarts(range(6, 22))
    expect(hours).toHaveLength(16)
    expect(hours[0]).toBe(at(6))
    expect(hours[15]).toBe(at(21))
  })

  it('crosses midnight for an overnight day (6 PM to 2 AM)', () => {
    const hours = timelineHourStarts(range(18, 26))
    expect(hours).toHaveLength(8)
    expect(hours[0]).toBe(at(18))
    expect(hours[6]).toBe(at(24))
    expect(hours[7]).toBe(at(25))
  })
})

describe('blockPosition', () => {
  it('places a block as a percent of a normal day (8-10 AM of 6 AM-10 PM)', () => {
    const p = blockPosition(range(8, 10), range(6, 22))
    expect(p.top).toBeCloseTo(12.5, 5)
    expect(p.height).toBeCloseTo(12.5, 5)
  })

  it('measures from the first opening on a day with a break (2 PM is halfway through 16 h)', () => {
    const day = timelineDay([span(6, 12), span(14, 22)], [])!
    const p = blockPosition(range(14, 15), day)
    expect(p.top).toBeCloseTo(50, 5)
    expect(p.height).toBeCloseTo(6.25, 5)
  })

  it('places a block after midnight on an overnight day (1-2 AM of 6 PM-2 AM)', () => {
    const p = blockPosition(range(25, 26), range(18, 26))
    expect(p.top).toBeCloseTo(87.5, 5)
    expect(p.height).toBeCloseTo(12.5, 5)
  })

  it('clamps a block that sticks out of the day', () => {
    const p = blockPosition(range(5, 8), range(6, 22))
    expect(p.top).toBeCloseTo(0, 5)
    expect(p.height).toBeCloseTo(12.5, 5)
    const q = blockPosition(range(21, 23), range(6, 22))
    expect(q.top).toBeCloseTo(93.75, 5)
    expect(q.height).toBeCloseTo(6.25, 5)
  })
})

describe('nowLinePosition', () => {
  const day = range(6, 22)
  const nowAt = (h: number, min = 0) => new Date(Date.parse(at(h)) + min * 60_000)

  it('is a percent from the opening mid-day (3:20 PM is 9h20 into 16 h)', () => {
    expect(nowLinePosition(nowAt(15, 20), day)).toBeCloseTo((560 / 960) * 100, 5)
  })

  it('is 0 exactly at opening', () => {
    expect(nowLinePosition(nowAt(6), day)).toBe(0)
  })

  it('is hidden before opening (an early morning, 5:59 AM)', () => {
    expect(nowLinePosition(nowAt(5, 59), day)).toBeNull()
  })

  it('is hidden at and after closing (a late night, 10 PM and 11:30 PM)', () => {
    expect(nowLinePosition(nowAt(22), day)).toBeNull()
    expect(nowLinePosition(nowAt(23, 30), day)).toBeNull()
  })

  it('shows after midnight on an overnight day (1 AM of 6 PM-2 AM)', () => {
    expect(nowLinePosition(nowAt(25), range(18, 26))).toBeCloseTo(87.5, 5)
  })
})
