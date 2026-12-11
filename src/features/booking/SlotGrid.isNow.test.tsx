// T49.2: SlotGrid's optional `isNow` marks a free slot "now" (the hour in progress, for the walk-in grid): the label
// ends ", now" and the button shows a `now` span after the price. Without the prop nothing changes.
import { render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'
import type { Court } from '../catalog/api'
import type { Slot } from './selection'
import { SlotGrid } from './SlotGrid'

// Typed loosely so the file compiles before the prop exists.
const Grid = SlotGrid as unknown as ComponentType<Record<string, unknown>>
const courts = [{ id: 'A', name: 'Badminton 1' }, { id: 'B', name: 'Badminton 2' }] as Court[]
const times = ['2030-01-07T02:00:00.000Z', '2030-01-07T03:00:00.000Z'] // 10 AM, 11 AM Manila
const end = (t: string) => new Date(Date.parse(t) + 3_600_000).toISOString()
const row = (court_id: string, i: number, status: Slot['status']): Slot =>
  ({ court_id, slot_start: times[i], slot_end: end(times[i]), price: 400, status, booker_first_name: null, open_play_session_id: null, block_key: null })
const slotsByCourt = new Map<string, Slot[]>([
  ['A', [row('A', 0, 'free'), row('A', 1, 'free')]],
  ['B', [row('B', 0, 'booked'), row('B', 1, 'free')]],
])

function renderGrid(isNow?: (slot: Slot) => boolean) {
  render(<Grid courts={courts} times={times} slotsByCourt={slotsByCourt} selection={[]} onToggle={() => {}}
    timeZone="Asia/Manila" currency="PHP" isNow={isNow} />)
}

describe('SlotGrid isNow (T49.2)', () => {
  it('adds ", now" to the label of a free slot it matches, with a visible now span after the price', () => {
    renderGrid((s) => s.court_id === 'A' && s.slot_start === times[0])
    const button = screen.getByRole('button', { name: 'Badminton 1, 10 AM – 11 AM, ₱400, now' })
    expect(button).toBeEnabled()
    expect(button).toHaveTextContent('₱400now')
    expect(button.querySelector('span')?.textContent).toBe('now')
  })

  it('leaves other free slots as they are', () => {
    renderGrid((s) => s.court_id === 'A' && s.slot_start === times[0])
    const other = screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, ₱400' })
    expect(other).not.toHaveTextContent('now')
    expect(screen.getAllByRole('button', { name: /, now$/ })).toHaveLength(1)
  })

  it('ignores slots that are not free', () => {
    renderGrid(() => true)
    expect(screen.getByRole('button', { name: 'Badminton 2, 10 AM – 11 AM, Booked' })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: /, now$/ })).toHaveLength(3) // the three free slots only
  })

  it('without the prop no slot says now', () => {
    renderGrid()
    expect(screen.queryAllByRole('button', { name: /now/ })).toHaveLength(0)
  })
})
