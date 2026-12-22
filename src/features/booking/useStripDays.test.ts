// T57.4: the strip's sliding window, moved out of DateStrip so the page knows which days to ask counts for.
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useStripDays } from './useStripDays'

const today = '2026-12-22'
const lastDay = '2027-01-21'
const setup = (value: string, last = lastDay) =>
  renderHook(({ day }: { day: string }) => useStripDays(day, today, last), { initialProps: { day: value } })
const ends = (days: string[]) => [days.length, days[0], days[days.length - 1]]

describe('useStripDays (T57.4)', () => {
  it('starts at today with 10 days', () => {
    expect(ends(setup(today).result.current)).toEqual([10, '2026-12-22', '2026-12-31'])
  })

  it('moves only as far as it must to show the chosen day, forward and back, across the year', () => {
    const { result, rerender } = setup(today)
    rerender({ day: '2026-12-31' })
    expect(ends(result.current)).toEqual([10, '2026-12-22', '2026-12-31'])
    rerender({ day: '2027-01-01' })
    expect(ends(result.current)).toEqual([10, '2026-12-23', '2027-01-01'])
    // Stepping back inside the shown days keeps the strip where it is.
    rerender({ day: '2026-12-25' })
    expect(ends(result.current)).toEqual([10, '2026-12-23', '2027-01-01'])
    rerender({ day: today })
    expect(ends(result.current)).toEqual([10, '2026-12-22', '2026-12-31'])
  })

  it('shows fewer days when the booking window is short', () => {
    expect(setup(today, '2026-12-24').result.current).toEqual(['2026-12-22', '2026-12-23', '2026-12-24'])
  })
})
