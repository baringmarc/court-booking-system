// T50.1: the reviewed (approved or rejected) manual proofs of a booking or checkout, oldest first, one entry per checkout upload.
import { describe, expect, it } from 'vitest'
import type { AdminBooking, AdminPayment } from './api'
import { reviewedProofs } from './reviewedProofs'

const payment = (id: string, overrides: Partial<AdminPayment> = {}): AdminPayment => ({
  id, method: 'gcash', amount: 100, reference_number: '1234', storage_path: null, submitted_at: '2030-01-06T19:10:00.000Z',
  review_status: 'approved', review_note: null, reviewed_at: null, reviewed_by: null, provider_payment_id: null, provider_source: null,
  ...overrides,
})

const booking = (id: string, payments: AdminPayment[]): AdminBooking => ({
  id, reference_code: `CB-${id.toUpperCase()}`, court_id: `c-${id}`, court_name: `Court ${id}`, sport: 'badminton',
  slot_start: '2030-01-06T23:00:00.000Z', slot_end: '2030-01-07T00:00:00.000Z', status: 'confirmed', source: 'online',
  total_amount: 100, booking_fee: 0, amount_due: 100, expires_at: null, rejection_count: 0, guest_name: 'Gina Guest',
  guest_email: null, guest_phone: null, created_at: '2030-01-06T15:00:00.000Z', payments, refunds: [],
  cancelled_at: null, cancel_reason: null, cancelled_by_venue: false, parent_booking_id: null, booking_group_id: null,
})

describe('reviewedProofs', () => {
  it('returns nothing for a booking with no payments', () => {
    expect(reviewedProofs([booking('a', [])])).toEqual([])
  })

  it('leaves out pending proofs and PayMongo payments', () => {
    const rows = [
      payment('p1', { review_status: 'pending' }),
      payment('p2', { method: 'paymongo', provider_payment_id: 'pay_1' }),
      payment('p3', { method: 'paymongo', review_status: 'rejected', provider_payment_id: 'pay_2' }),
      payment('p4', { review_status: 'rejected', review_note: 'Blurry' }),
    ]
    expect(reviewedProofs([booking('a', rows)]).map((p) => p.id)).toEqual(['p4'])
  })

  it('lists approved and rejected proofs oldest submitted first', () => {
    const rows = [
      payment('late', { submitted_at: '2030-01-06T22:00:00.000Z', reference_number: '3' }),
      payment('early', { submitted_at: '2030-01-06T08:00:00.000Z', review_status: 'rejected', reference_number: '1' }),
      payment('mid', { submitted_at: '2030-01-06T15:00:00.000Z', reference_number: '2' }),
    ]
    expect(reviewedProofs([booking('a', rows)]).map((p) => p.id)).toEqual(['early', 'mid', 'late'])
  })

  it('merges the per-court rows of one checkout upload into one entry with the summed amount and the file', () => {
    const a = booking('a', [payment('pa', { amount: 0.1 })])
    const b = booking('b', [payment('pb', { amount: 0.2, storage_path: 'a/proof.png' })])
    const result = reviewedProofs([a, b])
    expect(result).toHaveLength(1)
    expect(result[0].amount).toBe(0.3)
    expect(result[0].storage_path).toBe('a/proof.png')
    expect(result[0].id).toBe('pb')
  })

  it('merges 450 + 450 into 900', () => {
    const a = booking('a', [payment('pa', { amount: 450, storage_path: 'a/proof.png' })])
    const b = booking('b', [payment('pb', { amount: 450 })])
    const result = reviewedProofs([a, b])
    expect(result).toHaveLength(1)
    expect(result[0].amount).toBe(900)
  })

  it('prefers the row with proof_deleted_at when no row has a file, else the first', () => {
    const deleted = '2030-02-03T20:00:00.000Z'
    const a = booking('a', [payment('pa')])
    const b = booking('b', [payment('pb', { proof_deleted_at: deleted })])
    expect(reviewedProofs([a, b])[0].proof_deleted_at).toBe(deleted)
    const c = booking('c', [payment('pc')])
    expect(reviewedProofs([a, c])[0].id).toBe('pa')
  })

  it('keeps proofs apart when the time, method, reference or status differ', () => {
    const rows = [
      payment('p1'),
      payment('p2', { submitted_at: '2030-01-06T19:11:00.000Z' }),
      payment('p3', { method: 'maya' }),
      payment('p4', { reference_number: '9999' }),
      payment('p5', { review_status: 'rejected' }),
    ]
    expect(reviewedProofs([booking('a', rows)])).toHaveLength(5)
  })

  it('does not merge two proofs without a reference number into proofs that have one', () => {
    const rows = [payment('p1', { reference_number: null }), payment('p2', { reference_number: '1234' })]
    expect(reviewedProofs([booking('a', rows)])).toHaveLength(2)
  })
})
