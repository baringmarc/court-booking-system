// T57.4a: "Closed" instead of "Full" once the last slot has started. The words, the day tile and the grid's court header.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Court } from '../catalog/api'
import { DateStrip } from './DateStrip'
import type { Slot } from './selection'
import { SlotGrid } from './SlotGrid'
import { slotCountText } from './stripWindow'

describe('slotCountText once the last slot has started (T57.4a)', () => {
  it('says Closed at 0 when over, and Full at 0 when not', () => {
    expect(slotCountText(0, true)).toBe('Closed')
    expect(slotCountText(0, false)).toBe('Full')
    expect(slotCountText(0)).toBe('Full')
  })

  it('always shows a count above 0 as a count, over or not', () => {
    expect(slotCountText(1, true)).toBe('1 slot')
    expect(slotCountText(12, true)).toBe('12 slots')
  })
})

// 2026-10-27 is a Tuesday.
const TODAY = '2026-10-27'
const DAYS = ['2026-10-27', '2026-10-28', '2026-10-29']

function renderStrip(freeSlots: Map<string, number>, todayOver?: boolean, onChange: (d: string) => void = () => {}) {
  render(<DateStrip value="2026-10-28" today={TODAY} lastDay="2026-11-26" closedDays={[]} days={DAYS}
    freeSlots={freeSlots} todayOver={todayOver} onChange={onChange} />)
}
const tile = (name: string) => screen.getByRole('button', { name })
const countLines = () => DAYS.map((_, i) => within(screen.getByRole('group', { name: 'Date' }))
  .getAllByRole('button').filter((b) => b.classList.contains('date-tile'))[i].querySelector('.date-tile-count')?.textContent)
const nothingFree = new Map(DAYS.map((d) => [d, 0]))

describe('DateStrip today tile once it is over (T57.4a)', () => {
  it('reads Closed and ends its name ", today, closed"; other days with nothing free stay Full', () => {
    renderStrip(nothingFree, true)
    expect(tile('Tuesday, October 27, today, closed')).toBeInTheDocument()
    expect(tile('Wednesday, October 28, full')).toBeInTheDocument()
    expect(tile('Thursday, October 29, full')).toBeInTheDocument()
    expect(countLines()).toEqual(['Closed', 'Full', 'Full'])
  })

  it('stays a normal day that can still be picked', async () => {
    const onChange = vi.fn()
    renderStrip(nothingFree, true, onChange)
    const today = tile('Tuesday, October 27, today, closed')
    expect(today).toBeEnabled()
    await userEvent.click(today)
    expect(onChange).toHaveBeenCalledWith(TODAY)
  })

  it('reads Full while it is not over, with todayOver false or left out', () => {
    renderStrip(nothingFree, false)
    expect(tile('Tuesday, October 27, today, full')).toBeInTheDocument()
    expect(countLines()).toEqual(['Full', 'Full', 'Full'])
  })

  it('shows a count above 0 as a count even when over, and no count where none is given', () => {
    renderStrip(new Map([[TODAY, 1]]), true)
    expect(tile('Tuesday, October 27, today, 1 slot')).toBeInTheDocument()
    expect(countLines()).toEqual(['1 slot', '', ''])
  })
})

const court = (id: string, name: string) => ({ id, name, sport: 'badminton' }) as Court
/** Monday 2030-01-07 in Manila (UTC+8). */
const at = (time: string) => new Date(`2030-01-07T${time}+08:00`)
const slot = (court_id: string, hour: number, status: Slot['status']): Slot => ({
  court_id, slot_start: at(`${hour}:00:00`).toISOString(), slot_end: at(`${hour + 1}:00:00`).toISOString(),
  price: 350, status, booker_first_name: null, open_play_session_id: null, block_key: null,
})
const times = [10, 11, 12].map((h) => at(`${h}:00:00`).toISOString())

function headerLines(map: Map<string, Slot[]>, courts: Court[], now?: Date) {
  render(<SlotGrid courts={courts} times={times} slotsByCourt={map} selection={[]} onToggle={vi.fn()}
    timeZone="Asia/Manila" currency="PHP" now={now} />)
  return screen.getAllByRole('columnheader').slice(1).map((th) => th.querySelector('.slot-count')?.textContent)
}

describe('SlotGrid court header once the court’s last slot has started (T57.4a)', () => {
  const A = court('A', 'Badminton 1')
  const B = court('B', 'Badminton 2')
  // Fully booked; the last slot starts at 12:00.
  const booked = new Map([['A', [slot('A', 10, 'booked'), slot('A', 11, 'booked'), slot('A', 12, 'booked')]]])

  it('reads Full when fully booked before the last start', () => {
    expect(headerLines(booked, [A], at('11:59:59.999'))).toEqual(['Full'])
  })

  it('reads Closed exactly at the last start, even though that slot is booked', () => {
    expect(headerLines(booked, [A], at('12:00:00'))).toEqual(['Closed'])
    expect(screen.getByRole('columnheader', { name: 'Badminton 1 Closed' })).toBeInTheDocument()
  })

  it('reads Closed after the last start', () => {
    expect(headerLines(booked, [A], at('15:00:00'))).toEqual(['Closed'])
  })

  it('goes by each court’s own last slot: one reads Closed while another is Full and a third has a count', () => {
    const three = [A, B, court('C', 'Badminton 3')]
    const map = new Map([
      ['A', [slot('A', 10, 'past'), slot('A', 11, 'booked')]], // last start 11:00
      ['B', [slot('B', 10, 'past'), slot('B', 11, 'booked'), slot('B', 12, 'booked')]], // last start 12:00
      ['C', [slot('C', 10, 'past'), slot('C', 11, 'booked'), slot('C', 12, 'free')]],
    ])
    expect(headerLines(map, three, at('11:30:00'))).toEqual(['Closed', 'Full', '1 slot'])
  })

  it('shows a count above 0 as a count during the last hour, and nothing for a court with no slots', () => {
    const map = new Map([['A', [slot('A', 12, 'free')]]])
    expect(headerLines(map, [A, B], at('12:30:00'))).toEqual(['1 slot', ''])
  })

  it('without the time it says Full as before', () => {
    expect(headerLines(booked, [A])).toEqual(['Full'])
  })
})
