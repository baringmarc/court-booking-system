import { describe, it, expect } from 'vitest'
import { decodeTriggerType, localDbUrlError, formatTableFacts } from './brief-table.mjs'

describe('decodeTriggerType', () => {
  const cases: [string, number, string, string[], string][] = [
    ['bookings_set_booking_fee', 7, 'BEFORE', ['INSERT'], 'ROW'],
    ['bookings_normalize_phone', 23, 'BEFORE', ['INSERT', 'UPDATE'], 'ROW'],
    ['bookings_bill', 21, 'AFTER', ['INSERT', 'UPDATE'], 'ROW'],
    ['bookings_recheck_extras_on_continuation', 5, 'AFTER', ['INSERT'], 'ROW'],
    ['bookings_set_updated_at', 19, 'BEFORE', ['UPDATE'], 'ROW'],
    ['bookings_refunds_on_cancel', 17, 'AFTER', ['UPDATE'], 'ROW'],
  ]
  for (const [name, tgtype, timing, events, level] of cases) {
    it(`${name} (${tgtype}) is ${timing} ${events.join(', ')} ${level}`, () => {
      expect(decodeTriggerType(tgtype)).toEqual({ timing, events, level })
    })
  }

  it('decodes STATEMENT level, DELETE, TRUNCATE and INSTEAD OF', () => {
    // 8 = DELETE only: AFTER, STATEMENT
    expect(decodeTriggerType(8)).toEqual({ timing: 'AFTER', events: ['DELETE'], level: 'STATEMENT' })
    // 64 + 1 + 4 + 16 + 8 = INSTEAD OF ROW, events in order INSERT, UPDATE, DELETE
    expect(decodeTriggerType(93)).toEqual({
      timing: 'INSTEAD OF',
      events: ['INSERT', 'UPDATE', 'DELETE'],
      level: 'ROW',
    })
    expect(decodeTriggerType(32).events).toEqual(['TRUNCATE'])
    expect(decodeTriggerType(4 + 8 + 16 + 32).events).toEqual(['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'])
  })
})

describe('localDbUrlError', () => {
  it('accepts 127.0.0.1, localhost and ::1', () => {
    expect(localDbUrlError('postgresql://postgres:postgres@127.0.0.1:54322/postgres')).toBeNull()
    expect(localDbUrlError('postgresql://postgres:postgres@localhost:54322/postgres')).toBeNull()
    expect(localDbUrlError('postgresql://postgres:postgres@[::1]:54322/postgres')).toBeNull()
  })

  it('refuses a hosted pooler URL, naming LOCAL', () => {
    const msg = localDbUrlError(
      'postgresql://postgres.abc:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres',
    )
    expect(typeof msg).toBe('string')
    expect(msg).toContain('LOCAL')
  })

  it('refuses a db.<ref>.supabase.co host', () => {
    const msg = localDbUrlError('postgresql://postgres:pw@db.abcdefghijkl.supabase.co:5432/postgres')
    expect(msg).toContain('LOCAL')
  })

  it('refuses an unparseable string', () => {
    const msg = localDbUrlError('not a url')
    expect(msg).toContain('LOCAL')
  })
})

describe('formatTableFacts', () => {
  const bookings = {
    table: 'bookings',
    exists: true,
    triggers: [
      { name: 'bookings_normalize_phone', tgtype: 23, function: 'private.normalize_booking_phone' },
      { name: 'bookings_bill', tgtype: 21, function: 'private.bill_booking' },
    ],
    checks: [{ name: 'bookings_price_check', definition: 'CHECK ((price >= (0)::numeric))' }],
    defaults: [{ column: 'status', default: "'pending'::booking_status" }],
    generated: [{ column: 'slot_hours', expression: '(upper(during) - lower(during))' }],
  }
  const empty = { table: 'courts', exists: true, triggers: [], checks: [], defaults: [], generated: [] }

  it('heads each table with ## public.<table>', () => {
    expect(formatTableFacts([bookings])).toContain('## public.bookings')
  })

  it('prints a trigger line with name, decoded timing and events, and function()', () => {
    const out = formatTableFacts([bookings])
    const line = out.split('\n').find((l) => l.includes('bookings_normalize_phone'))
    expect(line).toBeDefined()
    expect(line).toContain('BEFORE INSERT OR UPDATE')
    expect(line).toContain('private.normalize_booking_phone()')
    const bill = out.split('\n').find((l) => l.includes('bookings_bill'))
    expect(bill).toContain('AFTER INSERT OR UPDATE')
    expect(bill).toContain('private.bill_booking()')
  })

  it('prints check, default and generated lines', () => {
    const lines = formatTableFacts([bookings]).split('\n')
    const check = lines.find((l) => l.includes('bookings_price_check'))
    expect(check).toContain('CHECK ((price >= (0)::numeric))')
    const def = lines.find((l) => l.includes('status') && l.includes("'pending'::booking_status"))
    expect(def).toBeDefined()
    const gen = lines.find((l) => l.includes('slot_hours'))
    expect(gen).toMatch(/generated/i)
    expect(gen).toContain('(upper(during) - lower(during))')
  })

  it('lists sections in order', () => {
    const out = formatTableFacts([bookings])
    const idx = ['Triggers:', 'Check constraints:', 'Defaults:', 'Generated columns:'].map((h) =>
      out.indexOf(h),
    )
    expect(idx.every((i) => i >= 0)).toBe(true)
    expect([...idx].sort((a, b) => a - b)).toEqual(idx)
  })

  it('prints none under each empty section', () => {
    const lines = formatTableFacts([empty]).split('\n')
    for (const h of ['Triggers:', 'Check constraints:', 'Defaults:', 'Generated columns:']) {
      const i = lines.findIndex((l) => l.includes(h))
      expect(i).toBeGreaterThanOrEqual(0)
      // `none` on the heading line or on the next non-blank line
      const rest = [lines[i], lines[i + 1]].join('\n')
      expect(rest).toMatch(/none/)
    }
    expect(lines.filter((l) => /\bnone\b/.test(l)).length).toBe(4)
  })

  it('marks a missing table and prints no sections for it', () => {
    const out = formatTableFacts([{ ...empty, table: 'nosuch', exists: false }])
    expect(out).toContain('## public.nosuch')
    expect(out).toContain('not a table in public')
    expect(out).not.toContain('Triggers:')
    expect(out).not.toContain('Check constraints:')
  })

  it('separates tables with a blank line, in the order given', () => {
    const out = formatTableFacts([bookings, empty])
    expect(out.indexOf('## public.bookings')).toBeGreaterThanOrEqual(0)
    expect(out.indexOf('## public.bookings')).toBeLessThan(out.indexOf('## public.courts'))
    expect(out).toMatch(/\n\n## public\.courts/)
    const reversed = formatTableFacts([empty, bookings])
    expect(reversed.indexOf('## public.courts')).toBeLessThan(reversed.indexOf('## public.bookings'))
  })
})
