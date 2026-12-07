// T45.1: Needs attention shows a multi-court checkout (M33) as one card. Manila is UTC+8: 10:30 local is 02:30Z.
import { describe, expect, it } from 'vitest'
import { ATTENTION_LIMIT, attentionItems, attentionTotal, checkoutEntries, type LiveBooking } from './dashboard'

const NOW = new Date('2030-01-07T02:30:00.000Z')
const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const minutesFromNow = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString()

type Row = { id: string; booking_group_id?: string | null; group_lead_id?: string | null }
const single = (id: string): Row => ({ id, booking_group_id: null, group_lead_id: null })
const court = (id: string, group: string, lead: string): Row => ({ id, booking_group_id: group, group_lead_id: lead })

function live(id: string, over: Partial<LiveBooking> = {}): LiveBooking {
  return {
    id, reference_code: `CB-${id}`, court_name: `Court ${id}`, slot_start: at(11), slot_end: at(12), guest_name: 'Ana',
    status: 'pending_payment', expires_at: null, booking_group_id: null, group_lead_id: null, ...over,
  }
}

describe('checkoutEntries (T45.1)', () => {
  it('a single booking is its own entry, without courts', () => {
    const a = single('a')
    expect(checkoutEntries([a])).toEqual([{ booking: a }])
  })

  it('one entry per group at its first listed row, led by group_lead_id, with every listed court in list order', () => {
    const g1 = court('g1', 'G', 'g2')
    const g2 = court('g2', 'G', 'g2')
    const s = single('s')
    const g3 = court('g3', 'G', 'g2')
    expect(checkoutEntries([g1, s, g2, g3])).toEqual([{ booking: g2, courts: [g1, g2, g3] }, { booking: s }])
  })

  it('the first listed court stands for the group when its lead is not listed', () => {
    const g1 = court('g1', 'G', 'lead')
    const g2 = court('g2', 'G', 'lead')
    expect(checkoutEntries([g1, g2])).toEqual([{ booking: g1, courts: [g1, g2] }])
  })

  it('a group with only one listed court is that court alone, without courts', () => {
    const g1 = court('g1', 'G', 'other')
    expect(checkoutEntries([g1])).toEqual([{ booking: g1 }])
  })
})

describe('attentionItems groups checkouts (T45.1)', () => {
  it('a three-court checkout in the proof queue is one proof card, and the badge counts it once', () => {
    const rows = [court('a', 'G', 'a'), court('b', 'G', 'a'), court('c', 'G', 'a')]
    const items = attentionItems({ proofs: rows, proofCount: 3, refunds: [], refundCount: 0, bookings: [], now: NOW })
    expect(items).toEqual([{ kind: 'proof', booking: rows[0], courts: rows }])
    expect(attentionTotal(items)).toBe(1)
  })

  it('the limit counts checkouts and "+N more" counts the checkouts after it', () => {
    const rows = [
      court('a1', 'A', 'a1'), court('a2', 'A', 'a1'), single('s1'), court('b1', 'B', 'b1'), court('b2', 'B', 'b1'), single('s2'), single('s3'),
    ]
    const items = attentionItems({ proofs: rows, proofCount: rows.length, refunds: [], refundCount: 0, bookings: [], now: NOW })
    const cards = items.filter((i) => i.kind === 'proof')
    expect(cards).toHaveLength(ATTENTION_LIMIT)
    expect(cards.map((i) => i.booking.id)).toEqual(['a1', 's1', 'b1'])
    expect(items).toContainEqual({ kind: 'more_proofs', count: 2 })
    expect(attentionTotal(items)).toBe(5)
  })

  it('"+N more" adds what the count holds beyond the list', () => {
    const rows = [court('a1', 'A', 'a1'), court('a2', 'A', 'a1')]
    const items = attentionItems({ proofs: rows, proofCount: 6, refunds: [], refundCount: 0, bookings: [], now: NOW })
    expect(items).toContainEqual({ kind: 'more_proofs', count: 4 })
    expect(attentionTotal(items)).toBe(5)
  })

  it('a checkout owing refunds on two courts is one refund card', () => {
    const rows = [court('r1', 'R', 'r1'), court('r2', 'R', 'r1')]
    const items = attentionItems({ proofs: [], proofCount: 0, refunds: rows, refundCount: 2, bookings: [], now: NOW })
    expect(items).toEqual([{ kind: 'refund', booking: rows[0], courts: rows }])
    expect(attentionTotal(items)).toBe(1)
  })

  it('an unpaid checkout starting soon is one card, and so is its hold ending', () => {
    const expires = minutesFromNow(10)
    const a = live('a', { booking_group_id: 'G', group_lead_id: 'b', expires_at: expires })
    const b = live('b', { booking_group_id: 'G', group_lead_id: 'b', expires_at: expires })
    const items = attentionItems({ proofs: [], proofCount: 0, refunds: [], refundCount: 0, bookings: [a, b], now: NOW })
    expect(items).toEqual([
      { kind: 'unpaid_soon', booking: b, courts: [a, b] },
      { kind: 'hold_ending', booking: b, courts: [a, b] },
    ])
    expect(attentionTotal(items)).toBe(2)
  })

  it('single bookings are unchanged: one card each, without courts', () => {
    const items = attentionItems({ proofs: [single('p1'), single('p2')], proofCount: 2, refunds: [single('r1')], refundCount: 1, bookings: [], now: NOW })
    expect(items).toEqual([
      { kind: 'proof', booking: single('p1') }, { kind: 'proof', booking: single('p2') }, { kind: 'refund', booking: single('r1') },
    ])
    expect(attentionTotal(items)).toBe(3)
  })
})
