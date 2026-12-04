// T42.1: how long ago a proof was sent. Manila is UTC+8; now is 10:30 on 2030-01-07 (02:30Z).
import { describe, expect, it } from 'vitest'
import * as dashboard from './dashboard'

// Looked up by name so the file type-checks before the export exists (it then fails as an assertion).
const waitedText = (iso: string, now: Date, tz: string) =>
  (dashboard as unknown as { waitedText: (iso: string, now: Date, tz: string) => string }).waitedText(iso, now, tz)

const TZ = 'Asia/Manila'
const NOW = new Date('2030-01-07T02:30:00.000Z')
const ago = (minutes: number, now = NOW) => new Date(now.getTime() - minutes * 60_000).toISOString()

describe('waitedText', () => {
  it('under a minute is "just now"', () => {
    expect(waitedText(NOW.toISOString(), NOW, TZ)).toBe('just now')
    expect(waitedText(new Date(NOW.getTime() - 59_000).toISOString(), NOW, TZ)).toBe('just now')
  })

  it('1 to 59 minutes is "N min ago"', () => {
    expect(waitedText(ago(1), NOW, TZ)).toBe('1 min ago')
    expect(waitedText(ago(5), NOW, TZ)).toBe('5 min ago')
    expect(waitedText(ago(25), NOW, TZ)).toBe('25 min ago')
    expect(waitedText(ago(59), NOW, TZ)).toBe('59 min ago')
  })

  it('whole hours up to 23, floored', () => {
    expect(waitedText(ago(60), NOW, TZ)).toBe('1 h ago')
    expect(waitedText(ago(90), NOW, TZ)).toBe('1 h ago')
    expect(waitedText(ago(120), NOW, TZ)).toBe('2 h ago')
    expect(waitedText(ago(14 * 60), NOW, TZ)).toBe('14 h ago')
    expect(waitedText(ago(23 * 60 + 59), NOW, TZ)).toBe('23 h ago')
  })

  it('24 hours or more that fall on the day before is "yesterday"', () => {
    expect(waitedText(ago(26 * 60), NOW, TZ)).toBe('yesterday') // 8:30 AM Jan 6 Manila
    expect(waitedText(ago(30 * 60), NOW, TZ)).toBe('yesterday') // 4:30 AM Jan 6 Manila (Jan 5 in UTC)
  })

  it('late night: 24 h before 11:30 PM Manila is yesterday, by the venue date and not the UTC date', () => {
    const lateNow = new Date('2030-01-07T15:30:00.000Z') // 11:30 PM Jan 7 Manila
    expect(waitedText(ago(24 * 60, lateNow), lateNow, TZ)).toBe('yesterday')
  })

  it('under 48 hours but two venue dates back is a short date, not "yesterday"', () => {
    expect(waitedText(ago(47 * 60), NOW, TZ)).toBe('Jan 5') // 12:30 AM Jan 5 Manila
  })

  it('older is the short date in the venue timezone', () => {
    expect(waitedText(ago(3 * 24 * 60), NOW, TZ)).toBe('Jan 4')
  })
})
