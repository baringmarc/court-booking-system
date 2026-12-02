// T40.3: pure logic behind the live court cards and Needs attention. Manila is UTC+8: 10:30 local is 02:30Z.
import { describe, expect, it } from 'vitest'
import type { Slot } from '../booking/selection'
import * as dashboard from './dashboard'
import type { AdminBooking } from './api'

type LiveBooking = Pick<AdminBooking, 'id' | 'reference_code' | 'court_name' | 'slot_start' | 'slot_end' | 'guest_name' | 'status' | 'expires_at'>
type CourtNow =
  | { kind: 'in_use'; booking: LiveBooking; paid: boolean; freeAt: string; minutesLeft: number; progress: number }
  | { kind: 'open_play'; sessionId: string | null; until: string }
  | { kind: 'closed'; until: string }
  | { kind: 'free'; until: string | null }
type AttentionItem =
  | { kind: 'proofs'; count: number }
  | { kind: 'unpaid_soon'; booking: LiveBooking }
  | { kind: 'hold_ending'; booking: LiveBooking }
  | { kind: 'refunds'; count: number }

// The planned signatures, typed here so this file compiles before the exports exist (L1).
const api = dashboard as unknown as {
  courtStatusAt: (court: { id: string; name: string }, slots: Slot[], bookings: LiveBooking[], now: Date) => CourtNow
  nextCourtBooking: (courtName: string, bookings: LiveBooking[], now: Date) => LiveBooking | null
  liveSummary: (rows: { courtName: string; status: CourtNow }[]) => { inUse: number; free: number; nextFree: { courtName: string; at: string } | null }
  attentionItems: (input: { proofs: number; refundsOwed: number; bookings: LiveBooking[]; now: Date }) => AttentionItem[]
}
const courtStatusAt: typeof api.courtStatusAt = (...a) => api.courtStatusAt(...a)
const nextCourtBooking: typeof api.nextCourtBooking = (...a) => api.nextCourtBooking(...a)
const liveSummary: typeof api.liveSummary = (...a) => api.liveSummary(...a)
const attentionItems: typeof api.attentionItems = (...a) => api.attentionItems(...a)

const NOW = new Date('2030-01-07T02:30:00.000Z') // 10:30 Manila
const at = (hour: number) => new Date(Date.UTC(2030, 0, 7, hour - 8)).toISOString()
const minutesFromNow = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString()
const courtA = { id: 'c1', name: 'Court A' }

function booking(id: string, from: string, to: string, over: Partial<LiveBooking> = {}): LiveBooking {
  return { id, reference_code: `CB-${id}`, court_name: 'Court A', slot_start: from, slot_end: to, guest_name: `Guest ${id}`, status: 'confirmed', expires_at: null, ...over }
}
function slot(hour: number, status: Slot['status'], over: Partial<Slot> = {}): Slot {
  return { court_id: 'c1', slot_start: at(hour), slot_end: at(hour + 1), price: 100, status, booker_first_name: null, open_play_session_id: null, block_key: null, ...over }
}

describe('courtStatusAt (T40.3)', () => {
  it('in use: the booking covering now, with paid, free-at, minutes left rounded up and progress', () => {
    const b = booking('1', at(10), at(11))
    const s = courtStatusAt(courtA, [], [b], NOW)
    expect(s).toEqual({ kind: 'in_use', booking: b, paid: true, freeAt: at(11), minutesLeft: 30, progress: 0.5 })
  })

  it('in use: minutes left round up (10:30:30 with 29.5 min left is 30)', () => {
    const s = courtStatusAt(courtA, [], [booking('1', at(10), at(11))], new Date(NOW.getTime() + 30_000))
    expect(s.kind === 'in_use' && s.minutesLeft).toBe(30)
  })

  it('in use: unpaid for pending_payment and payment_submitted, paid for confirmed and completed', () => {
    // 'completed' is a display status (an ended confirmed booking); the dashboard passes it through, so cast it.
    const paidOf = (status: string) => {
      const s = courtStatusAt(courtA, [], [booking('1', at(10), at(11), { status: status as LiveBooking['status'] })], NOW)
      return s.kind === 'in_use' && s.paid
    }
    expect(paidOf('pending_payment')).toBe(false)
    expect(paidOf('payment_submitted')).toBe(false)
    expect(paidOf('confirmed')).toBe(true)
    expect(paidOf('completed')).toBe(true)
  })

  it('in use: a booking starting exactly now is in use, one ending exactly now is not', () => {
    const starting = courtStatusAt(courtA, [], [booking('1', minutesFromNow(0), at(12))], NOW)
    expect(starting.kind).toBe('in_use')
    const ending = courtStatusAt(courtA, [], [booking('2', at(9), minutesFromNow(0))], NOW)
    expect(ending.kind).toBe('free')
  })

  it('in use: free-at runs across back-to-back bookings, minutes left count only the current one', () => {
    const bs = [booking('1', at(10), at(11)), booking('2', at(11), at(12)), booking('3', at(12), at(13))]
    const s = courtStatusAt(courtA, [], bs, NOW)
    expect(s.kind).toBe('in_use')
    if (s.kind === 'in_use') {
      expect(s.freeAt).toBe(at(13))
      expect(s.minutesLeft).toBe(30)
      expect(s.booking.id).toBe('1')
    }
  })

  it('in use: free-at stops at a gap between bookings', () => {
    const bs = [booking('1', at(10), at(11)), booking('2', at(12), at(13))]
    const s = courtStatusAt(courtA, [], bs, NOW)
    expect(s.kind === 'in_use' && s.freeAt).toBe(at(11))
  })

  it('ignores other courts bookings (matched by court name)', () => {
    const s = courtStatusAt(courtA, [], [booking('1', at(10), at(11), { court_name: 'Court B' })], NOW)
    expect(s.kind).toBe('free')
  })

  it('open play: an own-court open_play slot covering now, until the end of its same-block run', () => {
    const slots = [
      slot(10, 'open_play', { open_play_session_id: 's1', block_key: 'k1' }),
      slot(11, 'open_play', { open_play_session_id: 's1', block_key: 'k1' }),
      slot(12, 'open_play', { open_play_session_id: 's2', block_key: 'k2' }),
    ]
    expect(courtStatusAt(courtA, slots, [], NOW)).toEqual({ kind: 'open_play', sessionId: 's1', until: at(12) })
  })

  it('open play: another court slot does not count', () => {
    const slots = [slot(10, 'open_play', { court_id: 'c2', open_play_session_id: 's1', block_key: 'k1' })]
    expect(courtStatusAt(courtA, slots, [], NOW).kind).toBe('free')
  })

  it('closed: an own-court blackout slot covering now, until the end of its same-block run', () => {
    const slots = [slot(10, 'blackout', { block_key: 'b1' }), slot(11, 'blackout', { block_key: 'b1' }), slot(12, 'blackout', { block_key: 'b2' })]
    expect(courtStatusAt(courtA, slots, [], NOW)).toEqual({ kind: 'closed', until: at(12) })
  })

  it('in use wins over open play and closed', () => {
    const b = booking('1', at(10), at(11))
    expect(courtStatusAt(courtA, [slot(10, 'open_play', { block_key: 'k' })], [b], NOW).kind).toBe('in_use')
    expect(courtStatusAt(courtA, [slot(10, 'blackout', { block_key: 'k' })], [b], NOW).kind).toBe('in_use')
  })

  it('free: until the start of the next booking later today', () => {
    const bs = [booking('1', at(14), at(15)), booking('2', at(12), at(13)), booking('3', at(8), at(9))]
    expect(courtStatusAt(courtA, [slot(10, 'free')], bs, NOW)).toEqual({ kind: 'free', until: at(12) })
  })

  it('free: until is null when the court has no later booking', () => {
    expect(courtStatusAt(courtA, [slot(10, 'free')], [booking('3', at(8), at(9))], NOW)).toEqual({ kind: 'free', until: null })
    expect(courtStatusAt(courtA, [], [], NOW)).toEqual({ kind: 'free', until: null })
  })

  it('uses the venue-late-night instant correctly: 11:30 PM local (15:30Z) with a booking until 1 AM', () => {
    const late = new Date('2030-01-07T15:30:00.000Z')
    const b = booking('1', at(23), at(25))
    const s = courtStatusAt(courtA, [], [b], late)
    expect(s.kind === 'in_use' && s.minutesLeft).toBe(90)
  })
})

describe('nextCourtBooking (T40.3)', () => {
  it('is the court earliest booking starting after now; the one in progress is not next', () => {
    const bs = [booking('1', at(10), at(11)), booking('3', at(15), at(16)), booking('2', at(12), at(13)), booking('x', at(11), at(12), { court_name: 'Court B' })]
    expect(nextCourtBooking('Court A', bs, NOW)?.id).toBe('2')
    expect(nextCourtBooking('Court B', bs, NOW)?.id).toBe('x')
  })

  it('is null when nothing later is booked; a booking starting exactly now is not later', () => {
    expect(nextCourtBooking('Court A', [booking('1', at(8), at(9)), booking('2', minutesFromNow(0), at(11))], NOW)).toBeNull()
    expect(nextCourtBooking('Court C', [booking('1', at(12), at(13))], NOW)).toBeNull()
  })
})

describe('liveSummary (T40.3)', () => {
  const inUse = (freeAt: string): CourtNow => ({ kind: 'in_use', booking: booking('1', at(10), at(11)), paid: true, freeAt, minutesLeft: 30, progress: 0.5 })

  it('counts in use and free courts and names the earliest moment an occupied court frees up', () => {
    const r = liveSummary([
      { courtName: 'Court A', status: inUse(at(13)) },
      { courtName: 'Court B', status: { kind: 'free', until: null } },
      { courtName: 'Court C', status: { kind: 'closed', until: at(12) } },
      { courtName: 'Court D', status: { kind: 'open_play', sessionId: null, until: at(14) } },
      { courtName: 'Court E', status: { kind: 'free', until: at(15) } },
    ])
    expect(r).toEqual({ inUse: 1, free: 2, nextFree: { courtName: 'Court C', at: at(12) } })
  })

  it('nextFree uses in-use free-at', () => {
    const r = liveSummary([{ courtName: 'Court A', status: inUse(at(13)) }, { courtName: 'Court B', status: inUse(at(12)) }])
    expect(r).toEqual({ inUse: 2, free: 0, nextFree: { courtName: 'Court B', at: at(12) } })
  })

  it('nextFree is null when no court is occupied', () => {
    expect(liveSummary([{ courtName: 'Court A', status: { kind: 'free', until: null } }])).toEqual({ inUse: 0, free: 1, nextFree: null })
    expect(liveSummary([])).toEqual({ inUse: 0, free: 0, nextFree: null })
  })
})

describe('attentionItems (T40.3)', () => {
  const pending = (id: string, from: string, to: string, over: Partial<LiveBooking> = {}) => booking(id, from, to, { status: 'pending_payment', ...over })
  const run = (bookings: LiveBooking[], proofs = 0, refundsOwed = 0) => attentionItems({ proofs, refundsOwed, bookings, now: NOW })

  it('is empty when nothing needs attention', () => {
    expect(run([booking('1', at(10), at(11))])).toEqual([])
  })

  it('proofs and refunds items only when the count is above zero', () => {
    expect(run([], 3, 0)).toEqual([{ kind: 'proofs', count: 3 }])
    expect(run([], 0, 2)).toEqual([{ kind: 'refunds', count: 2 }])
  })

  it('unpaid_soon: exactly 60 minutes before the start is in, 61 is out', () => {
    expect(run([pending('in', minutesFromNow(60), minutesFromNow(120))]).map((i) => i.kind)).toEqual(['unpaid_soon'])
    expect(run([pending('out', minutesFromNow(61), minutesFromNow(120))])).toEqual([])
  })

  it('unpaid_soon: in progress is in, already ended is out, other statuses are out', () => {
    expect(run([pending('now', at(10), at(11))]).map((i) => i.kind)).toEqual(['unpaid_soon'])
    expect(run([pending('ended', at(9), minutesFromNow(0))])).toEqual([])
    expect(run([pending('old', at(8), at(9))])).toEqual([])
    expect(run([booking('c', at(10), at(11), { status: 'payment_submitted' })])).toEqual([])
    expect(run([booking('c', at(10), at(11), { status: 'confirmed' })])).toEqual([])
  })

  it('hold_ending: exactly 15 minutes is in, 16 is out, already passed is out, no expiry is out', () => {
    const far = at(20)
    const farEnd = at(21)
    expect(run([pending('in', far, farEnd, { expires_at: minutesFromNow(15) })]).map((i) => i.kind)).toEqual(['hold_ending'])
    expect(run([pending('out', far, farEnd, { expires_at: minutesFromNow(16) })])).toEqual([])
    expect(run([pending('past', far, farEnd, { expires_at: minutesFromNow(-1) })])).toEqual([])
    expect(run([pending('exact', far, farEnd, { expires_at: minutesFromNow(0) })])).toEqual([])
    expect(run([pending('none', far, farEnd, { expires_at: null })])).toEqual([])
    expect(run([booking('c', far, farEnd, { status: 'confirmed', expires_at: minutesFromNow(5) })])).toEqual([])
  })

  it('one booking can appear in both unpaid_soon and hold_ending', () => {
    const b = pending('1', minutesFromNow(30), minutesFromNow(90), { expires_at: minutesFromNow(10) })
    expect(run([b])).toEqual([{ kind: 'unpaid_soon', booking: b }, { kind: 'hold_ending', booking: b }])
  })

  it('orders proofs, unpaid_soon by start, hold_ending by expiry, then refunds', () => {
    const u2 = pending('u2', minutesFromNow(50), minutesFromNow(110))
    const u1 = pending('u1', minutesFromNow(10), minutesFromNow(70))
    const h2 = pending('h2', at(20), at(21), { expires_at: minutesFromNow(14) })
    const h1 = pending('h1', at(21), at(22), { expires_at: minutesFromNow(3) })
    expect(run([h2, u2, h1, u1], 2, 1)).toEqual([
      { kind: 'proofs', count: 2 },
      { kind: 'unpaid_soon', booking: u1 },
      { kind: 'unpaid_soon', booking: u2 },
      { kind: 'hold_ending', booking: h1 },
      { kind: 'hold_ending', booking: h2 },
      { kind: 'refunds', count: 1 },
    ])
  })
})
