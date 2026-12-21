import { describe, expect, it } from 'vitest'
import { adminCanCancel, playerCancel } from './cancellation'

const start = '2030-01-07T10:00:00.000Z'
const end = '2030-01-07T12:00:00.000Z'
const booking = (overrides: Partial<{ status: 'pending_payment' | 'payment_submitted' | 'confirmed' | 'cancelled' | 'expired' | 'rejected'; expires_at: string | null }> = {}) => ({
  status: 'confirmed' as const, expires_at: null, slot_start: start, slot_end: end, ...overrides,
})
const at = (iso: string) => new Date(iso)

describe('playerCancel (T55.2: players cancel only a live unpaid hold)', () => {
  const hold = (expires_at = '2030-01-07T08:30:00.000Z') => booking({ status: 'pending_payment', expires_at })

  it('allows a live hold', () => {
    expect(playerCancel(hold(), at('2030-01-07T08:00:00.000Z'))).toEqual({ kind: 'allowed' })
  })

  it('allows a live hold whatever its start: even inside the old cutoff and after the start', () => {
    expect(playerCancel(hold('2030-01-07T09:45:00.000Z'), at('2030-01-07T09:30:00.000Z'))).toEqual({ kind: 'allowed' })
    expect(playerCancel(hold('2030-01-07T10:30:00.000Z'), at('2030-01-07T10:15:00.000Z'))).toEqual({ kind: 'allowed' })
  })

  it('a hold is live up to, not at, expires_at', () => {
    expect(playerCancel(hold('2030-01-07T08:00:00.001Z'), at('2030-01-07T08:00:00.000Z')).kind).toBe('allowed')
    expect(playerCancel(hold('2030-01-07T08:00:00.000Z'), at('2030-01-07T08:00:00.000Z')).kind).toBe('not_active')
  })

  it('a submitted proof and a confirmed booking that has not ended are payment_sent, early or late', () => {
    for (const now of ['2030-01-06T20:00:00.000Z', '2030-01-07T09:59:00.000Z', '2030-01-07T11:59:59.000Z']) {
      expect(playerCancel(booking({ status: 'payment_submitted' }), at(now))).toEqual({ kind: 'payment_sent' })
      expect(playerCancel(booking(), at(now))).toEqual({ kind: 'payment_sent' })
    }
  })

  it('offers nothing for bookings that no longer hold the slot', () => {
    const now = at('2030-01-07T08:00:00.000Z')
    expect(playerCancel(booking({ status: 'pending_payment', expires_at: '2030-01-07T07:59:00.000Z' }), now)).toEqual({ kind: 'not_active' })
    for (const status of ['cancelled', 'expired', 'rejected'] as const) {
      expect(playerCancel(booking({ status }), now)).toEqual({ kind: 'not_active' })
    }
    expect(playerCancel(booking(), at('2030-01-07T12:00:00.000Z'))).toEqual({ kind: 'not_active' }) // completed
  })
})

describe('adminCanCancel', () => {
  it('allows admins after the player cutoff and while the booking is in progress', () => {
    expect(adminCanCancel(booking(), at('2030-01-07T09:30:00.000Z'))).toBe(true)
    expect(adminCanCancel(booking(), at('2030-01-07T11:59:59.000Z'))).toBe(true)
  })

  it('stops once the booking has ended or no longer holds the slot', () => {
    expect(adminCanCancel(booking(), at('2030-01-07T12:00:00.000Z'))).toBe(false)
    expect(adminCanCancel(booking({ status: 'cancelled' }), at('2030-01-07T08:00:00.000Z'))).toBe(false)
  })
})
