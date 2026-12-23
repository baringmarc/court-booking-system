// T57.4a: the walk-in grid's court headers in and after the last hour.
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Slot } from '../booking/selection'
import type { Court } from '../catalog/api'
import { WalkInForm } from './WalkInForm'

const now = new Date('2030-01-07T10:30:00+08:00')
const at = (h: number) => new Date(Date.parse('2030-01-07T00:00:00+08:00') + h * 3_600_000).toISOString()
const slot = (court: string, h: number, status: Slot['status']): Slot =>
  ({ court_id: court, slot_start: at(h), slot_end: at(h + 1), price: 400, status, booker_first_name: null, open_play_session_id: null, block_key: null })

function renderForm(slotsByCourt: Map<string, Slot[]>) {
  const courts = [...slotsByCourt.keys()].map((id) => ({ id, name: `Court ${id}` })) as Court[]
  render(<WalkInForm courts={courts} slotsByCourt={slotsByCourt} now={now} timeZone="Asia/Manila" currency="PHP"
    pending={false} error={null} onSubmit={vi.fn()} />)
}
const header = (name: string) => screen.getByRole('columnheader', { name })

describe('WalkInForm court headers (T57.4a)', () => {
  it('in the last hour a court whose hour in progress is offered still says 1 slot', () => {
    renderForm(new Map([['A', [slot('A', 9, 'past'), slot('A', 10, 'past')]]]))
    expect(header('Court A 1 slot')).toBeInTheDocument()
  })

  it('says Closed once the last slot has started with nothing free, and Full before that', () => {
    renderForm(new Map([
      ['A', [slot('A', 9, 'past'), slot('A', 10, 'booked')]], // last start 10:00, in progress and booked
      ['B', [slot('B', 8, 'past'), slot('B', 9, 'past')]], // ended
      ['C', [slot('C', 10, 'booked'), slot('C', 11, 'booked')]], // last start 11:00, not yet
    ]))
    expect(header('Court A Closed')).toBeInTheDocument()
    expect(header('Court B Closed')).toBeInTheDocument()
    expect(header('Court C Full')).toBeInTheDocument()
  })
})
