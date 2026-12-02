// T40.4: the "by 4 PM" time in the Collected so far today comparison.
import { describe, expect, it } from 'vitest'
import { clockLabel } from './headline'

describe('clockLabel (Asia/Manila is UTC+8)', () => {
  it('a whole hour', () => {
    expect(clockLabel(new Date('2030-01-07T08:00:00.000Z'), 'Asia/Manila')).toBe('4 PM')
  })
  it('with minutes', () => {
    expect(clockLabel(new Date('2030-01-07T08:30:00.000Z'), 'Asia/Manila')).toBe('4:30 PM')
    expect(clockLabel(new Date('2030-01-06T22:05:00.000Z'), 'Asia/Manila')).toBe('6:05 AM')
  })
  it('midnight and noon', () => {
    expect(clockLabel(new Date('2030-01-06T16:00:00.000Z'), 'Asia/Manila')).toBe('12 AM')
    expect(clockLabel(new Date('2030-01-07T04:00:00.000Z'), 'Asia/Manila')).toBe('12 PM')
  })
})
