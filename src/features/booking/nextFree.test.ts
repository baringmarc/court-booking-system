// T57.5: when each sport is next free today (the third line of its sport button). Times are Asia/Manila (UTC+8) written
// with their offset, so the early-morning cases fall on the previous day in UTC.
import { describe, expect, it } from 'vitest'
import type { Court, Sport } from '../catalog/api'
import { nextFreeBySport } from './nextFree'
import type { Slot, SlotStatus } from './selection'

const court = (id: string, sport: Sport) => ({ id, sport }) as Pick<Court, 'id' | 'sport'>
const COURTS = [court('A', 'badminton'), court('B', 'badminton'), court('C', 'pickleball')]

const HOUR = 3_600_000
/** `hour` counts from midnight of 2026-12-22 in Manila; 25 is 1 AM on the 23rd. */
const at = (hour: number) => new Date(Date.parse('2026-12-22T00:00:00+08:00') + hour * HOUR).toISOString()
const slot = (courtId: string, hour: number, status: SlotStatus = 'free'): Slot => ({
  court_id: courtId, slot_start: at(hour), slot_end: at(hour + 1), price: 350, status,
  booker_first_name: null, open_play_session_id: null, block_key: null,
})
const NOW = new Date(at(14.5))
const next = (slots: Slot[], now = NOW) => Object.fromEntries(nextFreeBySport(slots, COURTS, now))

describe('nextFreeBySport (T57.5)', () => {
  it('no slots: no sport at all', () => {
    expect(nextFreeBySport([], COURTS, NOW).size).toBe(0)
  })

  it('only free slots count: booked, blackout, open play and past are left out', () => {
    const slots = [slot('A', 15, 'booked'), slot('A', 16, 'blackout'), slot('A', 17, 'open_play'), slot('A', 18, 'past')]
    expect(next(slots)).toEqual({})
    expect(next([...slots, slot('A', 19)])).toEqual({ badminton: at(19) })
  })

  it('a slot that started earlier or starts exactly now is left out, even if it still reads free', () => {
    const slots = [slot('A', 6), slot('A', 14), slot('A', 15), slot('A', 16)]
    expect(next(slots, new Date(at(15)))).toEqual({ badminton: at(16) })
    expect(next(slots, new Date(Date.parse(at(15)) - 1))).toEqual({ badminton: at(15) })
  })

  it('the soonest across all of the sport’s courts, whatever order the slots come in', () => {
    const slots = [slot('A', 20), slot('B', 18), slot('A', 17), slot('B', 16), slot('A', 19)]
    expect(next(slots)).toEqual({ badminton: at(16) })
  })

  it('each sport on its own; a sport with nothing free is not in the map', () => {
    expect(next([slot('C', 19), slot('A', 16), slot('C', 17)])).toEqual({ badminton: at(16), pickleball: at(17) })
    expect(next([slot('C', 17), slot('A', 16, 'booked')])).toEqual({ pickleball: at(17) })
  })

  it('a slot on a court that isn’t in the list is ignored', () => {
    expect(next([slot('gone', 15), slot('C', 18)])).toEqual({ pickleball: at(18) })
  })

  it('after midnight comes after the evening, and early morning counts by the instant, not the UTC date', () => {
    expect(next([slot('A', 25), slot('A', 23)], new Date(at(22.5)))).toEqual({ badminton: at(23) })
    expect(next([slot('A', 25), slot('A', 23)], new Date(at(23.5)))).toEqual({ badminton: at(25) })
    // 6:30 AM Manila is 22:30 UTC the day before.
    expect(next([slot('A', 6), slot('A', 7)], new Date(at(6.5)))).toEqual({ badminton: at(7) })
  })
})
