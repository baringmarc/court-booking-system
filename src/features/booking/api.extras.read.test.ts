// T37.5: both booking reads carry the booking's extras (SPEC §5 rule 11, §6 get_guest_booking). A guest gets
// extras_amount and extras from get_guest_booking (and the same two on its `booking_group` jsonb); an owner or staff reads
// bookings.extras_amount and the embedded booking_extras through RLS. Without extras: extras_amount 0 and extras [].
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Result = { data: unknown; error: null | { message: string } }
type Call = { table: string; select: string; eqs: [string, unknown][]; orders: [string, unknown][] }
const calls: Call[] = []
let groupRows: unknown[] = []
let ownRow: unknown = null
let leadRow: { lead_booking_id: string | null } | null = null
const rpcs: Record<string, Result> = {}

function resultFor(call: Call): { many: unknown[]; one: unknown } {
  const has = (column: string) => call.eqs.some(([c]) => c === column)
  if (call.table === 'bookings' && has('booking_group_id')) return { many: groupRows, one: groupRows[0] ?? null }
  if (call.table === 'bookings' && has('reference_code')) return { many: [ownRow], one: ownRow }
  if (call.table === 'booking_groups') return { many: leadRow ? [leadRow] : [], one: leadRow }
  return { many: [], one: null }
}

function builder(table: string) {
  const call: Call = { table, select: '', eqs: [], orders: [] }
  calls.push(call)
  const chain: Record<string, unknown> = {}
  chain.select = (columns: string) => { call.select = columns; return chain }
  chain.eq = (column: string, value: unknown) => { call.eqs.push([column, value]); return chain }
  chain.order = (column: string, options?: unknown) => { call.orders.push([column, options]); return chain }
  for (const name of ['neq', 'in', 'is', 'or', 'limit']) chain[name] = () => chain
  chain.single = () => Promise.resolve({ data: resultFor(call).one, error: null })
  chain.maybeSingle = () => Promise.resolve({ data: resultFor(call).one, error: null })
  chain.then = (resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve({ data: resultFor(call).many, error: null }).then(resolve, reject)
  return chain
}

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => builder(table)),
    rpc: vi.fn((name: string) => Promise.resolve(rpcs[name] ?? { data: null, error: null })),
  },
}))

const { fetchGuestBooking, fetchOwnBooking } = await import('./api')

beforeEach(() => {
  calls.length = 0
  groupRows = []
  ownRow = null
  leadRow = null
  for (const key of Object.keys(rpcs)) delete rpcs[key]
})

const PADDLE = { name: 'Paddle', quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 }
const BALLS = { name: 'Balls', quantity: 1, price: 80, price_unit: 'per_booking', amount: 80 }
const strip = (e: Record<string, unknown>) => ({ name: e.name, quantity: e.quantity, price: e.price, price_unit: e.price_unit, amount: e.amount })

// ---- the guest path ----

const guestRow = {
  id: 'b1', reference_code: 'CB-LEAD01', court_id: 'c1', court_name: 'Pickleball 1', sport: 'pickleball',
  slot_start: '2030-01-06T23:00:00+00:00', slot_end: '2030-01-07T00:00:00+00:00', status: 'confirmed',
  total_amount: '350.00', booking_fee: '10.00', amount_due: '540.00', waiver_text: null, waiver_accepted_at: null,
  expires_at: null, rejection_count: 0, guest_name: 'Gina Guest', guest_email: 'gina@example.com',
  created_at: '2030-01-06T15:00:00+00:00', payments: [], cancelled_at: null, cancel_reason: null, cancelled_by_venue: false,
  parent_booking_id: null, continuations: [], changes: [], refund: null as unknown, booking_group: null as unknown,
  extras_amount: '180.00' as unknown, extras: [PADDLE, BALLS] as unknown,
}

describe('fetchGuestBooking: extras', () => {
  it('reads extras_amount as a number and the extras list from get_guest_booking', async () => {
    rpcs.get_guest_booking = { data: [guestRow], error: null }
    const booking = await fetchGuestBooking('CB-LEAD01', 'tok')
    expect(booking.extras_amount).toBe(180)
    expect(booking.extras?.map((e) => strip(e as unknown as Record<string, unknown>))).toEqual([PADDLE, BALLS])
  })

  it('turns string amounts in the extras into numbers', async () => {
    const extras = [{ name: 'Paddle', quantity: 2, price: '50.00', price_unit: 'per_hour', amount: '100.00' }]
    rpcs.get_guest_booking = { data: [{ ...guestRow, extras_amount: '100.00', extras }], error: null }
    const booking = await fetchGuestBooking('CB-LEAD01', 'tok')
    expect(booking.extras).toEqual([PADDLE])
    expect(booking.extras?.[0].price).toBe(50)
    expect(booking.extras?.[0].amount).toBe(100)
  })

  it('has extras_amount 0 and extras [] without extras', async () => {
    rpcs.get_guest_booking = { data: [{ ...guestRow, extras_amount: '0.00', extras: [] }], error: null }
    const booking = await fetchGuestBooking('CB-LEAD01', 'tok')
    expect(booking.extras_amount).toBe(0)
    expect(booking.extras).toEqual([])
  })

  it('has extras_amount 0 and extras [] when the row does not carry the fields at all', async () => {
    const { extras_amount: _a, extras: _e, ...old } = guestRow
    void _a
    void _e
    rpcs.get_guest_booking = { data: [old], error: null }
    const booking = await fetchGuestBooking('CB-LEAD01', 'tok')
    expect(booking.extras_amount).toBe(0)
    expect(booking.extras).toEqual([])
  })

  it('reads the group’s extras_amount and extras from booking_group', async () => {
    const booking_group = {
      id: 'g1', lead_reference_code: 'CB-LEAD01', total_amount: '1050.00', booking_fee: '10.00', amount_due: '1240.00',
      extras_amount: '180.00', extras: [PADDLE, BALLS],
      bookings: [{
        reference_code: 'CB-LEAD01', court_name: 'Pickleball 1', sport: 'pickleball', slot_start: '2030-01-06T23:00:00+00:00',
        slot_end: '2030-01-07T00:00:00+00:00', status: 'confirmed', total_amount: '350.00', booking_fee: '10.00', amount_due: '540.00', refund: null,
      }],
    }
    rpcs.get_guest_booking = { data: [{ ...guestRow, booking_group }], error: null }
    const group = (await fetchGuestBooking('CB-LEAD01', 'tok')).group!
    expect(group.extras_amount).toBe(180)
    expect(group.extras?.map((e) => strip(e as unknown as Record<string, unknown>))).toEqual([PADDLE, BALLS])
  })

  it('has the group’s extras_amount 0 and extras [] when the group has none', async () => {
    const booking_group = {
      id: 'g1', lead_reference_code: 'CB-LEAD01', total_amount: '350.00', booking_fee: '10.00', amount_due: '360.00',
      extras_amount: '0.00', extras: [], bookings: [],
    }
    rpcs.get_guest_booking = { data: [{ ...guestRow, extras_amount: 0, extras: [], booking_group }], error: null }
    const group = (await fetchGuestBooking('CB-LEAD01', 'tok')).group!
    expect(group.extras_amount).toBe(0)
    expect(group.extras).toEqual([])
  })
})

// ---- the owner and staff path ----

const ownBookingRow = (id: string, reference: string, courtId: string, during: string, overrides: Record<string, unknown> = {}) => ({
  id, reference_code: reference, court_id: courtId, user_id: 'u1', during, status: 'confirmed',
  total_amount: 350, booking_fee: 0, amount_due: 350, waiver_text: null, waiver_accepted_at: null,
  expires_at: null, rejection_count: 0, guest_name: 'Pat Player', guest_email: null,
  created_at: '2030-01-06T15:00:00+00:00', cancelled_at: null, cancel_reason: null, cancelled_by_venue: false,
  parent_booking_id: null, booking_group_id: null, courts: { name: `Court ${courtId}`, sport: 'pickleball' }, payments: [],
  extras_amount: 0, booking_extras: [], ...overrides,
})
// Deliberately out of order: Paddle was added first (earlier created_at), then Balls, and Cones sorts after Balls at the same time.
const embedded = [
  { name: 'Cones', quantity: 1, price: '10.00', price_unit: 'per_booking', amount: '10.00', created_at: '2030-01-06T15:00:02+00:00' },
  { name: 'Balls', quantity: 1, price: '80.00', price_unit: 'per_booking', amount: '80.00', created_at: '2030-01-06T15:00:02+00:00' },
  { name: 'Paddle', quantity: 2, price: '50.00', price_unit: 'per_hour', amount: '100.00', created_at: '2030-01-06T15:00:01+00:00' },
]
const EXPECTED_ORDER = ['Paddle', 'Balls', 'Cones']

describe('fetchOwnBooking: extras', () => {
  it('selects extras_amount and the embedded booking_extras with the booking', async () => {
    ownRow = ownBookingRow('b1', 'CB-ONE001', 'c1', '["2030-01-06 23:00:00+00","2030-01-07 00:00:00+00")')
    await fetchOwnBooking('CB-ONE001')
    const select = calls[0].select
    expect(calls[0].table).toBe('bookings')
    expect(select).toContain('extras_amount')
    expect(select).toMatch(/booking_extras\(\s*name,\s*quantity,\s*price,\s*price_unit,\s*amount/)
  })

  it('maps extras_amount to a number and the extras to numbers, by created_at then name', async () => {
    ownRow = ownBookingRow('b1', 'CB-ONE001', 'c1', '["2030-01-06 23:00:00+00","2030-01-07 00:00:00+00")', {
      extras_amount: '190.00', booking_extras: embedded,
    })
    const booking = await fetchOwnBooking('CB-ONE001')
    expect(booking.extras_amount).toBe(190)
    expect(booking.extras).toHaveLength(3)
    for (const e of booking.extras!) {
      expect(typeof e.price).toBe('number')
      expect(typeof e.amount).toBe('number')
    }
    const names = booking.extras!.map((e) => e.name)
    // Ordered in the query (embedded order on created_at, then name) or in the mapping: either way this is the result.
    const orderedInQuery = calls[0].orders.some(([column, options]) =>
      column === 'created_at' && (options as { referencedTable?: string; foreignTable?: string } | undefined)?.referencedTable === 'booking_extras')
    if (!orderedInQuery) expect(names).toEqual(EXPECTED_ORDER)
    else expect(orderedInQuery).toBe(true)
    expect(booking.extras!.find((e) => e.name === 'Paddle')).toMatchObject({ quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 })
  })

  it('has extras_amount 0 and extras [] without extras', async () => {
    ownRow = ownBookingRow('b1', 'CB-ONE001', 'c1', '["2030-01-06 23:00:00+00","2030-01-07 00:00:00+00")')
    const booking = await fetchOwnBooking('CB-ONE001')
    expect(booking.extras_amount).toBe(0)
    expect(booking.extras).toEqual([])
  })

  describe('a booking in a group', () => {
    const lead = ownBookingRow('b1', 'CB-LEAD01', 'c1', '["2030-01-06 23:00:00+00","2030-01-07 00:00:00+00")', {
      booking_group_id: 'g1', extras_amount: '180.00',
      booking_extras: [
        { name: 'Paddle', quantity: 2, price: '50.00', price_unit: 'per_hour', amount: '100.00', created_at: '2030-01-06T15:00:01+00:00' },
        { name: 'Balls', quantity: 1, price: '80.00', price_unit: 'per_booking', amount: '80.00', created_at: '2030-01-06T15:00:02+00:00' },
      ],
    })
    // The group's extras sit on the lead only: the other court has extras_amount 0 and no rows.
    const part = ownBookingRow('b2', 'CB-PART02', 'c2', '["2030-01-07 15:00:00+00","2030-01-07 17:00:00+00")', { booking_group_id: 'g1' })

    beforeEach(() => {
      groupRows = [part, lead]
      leadRow = { lead_booking_id: 'b1' }
    })

    it('reads extras_amount and booking_extras for the group’s bookings too', async () => {
      ownRow = lead
      await fetchOwnBooking('CB-LEAD01')
      const read = calls.find((c) => c.table === 'bookings' && c.eqs.some(([col]) => col === 'booking_group_id'))
      expect(read?.select).toContain('extras_amount')
      expect(read?.select).toMatch(/booking_extras\(\s*name,\s*quantity,\s*price,\s*price_unit,\s*amount/)
    })

    it('sums extras_amount over the courts and lists the checkout’s extras on the group', async () => {
      ownRow = lead
      const group = (await fetchOwnBooking('CB-LEAD01')).group!
      expect(group.extras_amount).toBe(180)
      expect(group.extras?.map((e) => e.name)).toEqual(['Paddle', 'Balls'])
      expect(group.extras?.[0]).toMatchObject({ quantity: 2, price: 50, price_unit: 'per_hour', amount: 100 })
    })

    it('gives the same group extras when the other court is opened, and that court keeps its own (none)', async () => {
      ownRow = part
      const booking = await fetchOwnBooking('CB-PART02')
      expect(booking.extras_amount).toBe(0)
      expect(booking.extras).toEqual([])
      expect(booking.group?.extras_amount).toBe(180)
      expect(booking.group?.extras?.map((e) => e.name)).toEqual(['Paddle', 'Balls'])
    })

    it('has the group’s extras_amount 0 and extras [] when no court has extras', async () => {
      groupRows = [part, { ...lead, extras_amount: 0, booking_extras: [] }]
      ownRow = { ...lead, extras_amount: 0, booking_extras: [] }
      const group = (await fetchOwnBooking('CB-LEAD01')).group!
      expect(group.extras_amount).toBe(0)
      expect(group.extras).toEqual([])
    })
  })
})
