// T47.4: when the courts overflow the region horizontally, a "Swipe for more courts" cue and an edge fade show until
// the region is scrolled to its end. jsdom has no layout, so scrollWidth / clientWidth / scrollLeft are stubbed.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Court } from '../catalog/api'
import type { Slot } from './selection'
import { SlotGrid } from './SlotGrid'

const court = (id: string, name: string) => ({ id, name, sport: 'badminton' }) as Court
const courts = ['A', 'B', 'C', 'D', 'E'].map((id) => court(id, `Badminton ${id}`))
const HOUR = 3_600_000
const times = Array.from({ length: 3 }, (_, i) => new Date(Date.parse('2030-01-07T08:00:00.000Z') + i * HOUR).toISOString())
const slot = (court_id: string, time: string): Slot => ({
  court_id, slot_start: time, slot_end: new Date(Date.parse(time) + HOUR).toISOString(), price: 350, status: 'free',
  booker_first_name: null, open_play_session_id: null, block_key: null,
})
const slotsByCourt = new Map<string, Slot[]>(courts.map((c) => [c.id, times.map((t) => slot(c.id, t))]))

const ui = () => (
  <SlotGrid courts={courts} times={times} slotsByCourt={slotsByCourt} selection={[]}
    onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />
)
const region = () => screen.getByRole('region', { name: 'Court times' })
const CUE = 'Swipe for more courts'

let scrollWidth = 0
let clientWidth = 0
function stubSizes(sw: number, cw: number) {
  scrollWidth = sw
  clientWidth = cw
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => scrollWidth)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => clientWidth)
}
function scrollTo(left: number) {
  Object.defineProperty(region(), 'scrollLeft', { value: left, configurable: true, writable: true })
  fireEvent.scroll(region())
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SlotGrid swipe cue (T47.4)', () => {
  it('shows the cue when the region is wider than it is visible, at scrollLeft 0', () => {
    stubSizes(900, 360)
    render(ui())
    expect(screen.getByText(CUE)).toBeVisible()
  })

  it('shows no cue when the courts fit (scrollWidth <= clientWidth)', () => {
    stubSizes(360, 360)
    render(ui())
    expect(screen.queryByText(CUE)).toBeNull()
  })

  it('hides the cue once scrolled to the end, and brings it back when scrolled away', () => {
    stubSizes(900, 360)
    render(ui())
    expect(screen.getByText(CUE)).toBeInTheDocument()
    scrollTo(540) // 540 + 360 = 900
    expect(screen.queryByText(CUE)).toBeNull()
    scrollTo(100)
    expect(screen.getByText(CUE)).toBeInTheDocument()
  })

  it('treats one pixel short of the end as the end (sub-pixel rounding)', () => {
    stubSizes(900, 360)
    render(ui())
    scrollTo(539)
    expect(screen.queryByText(CUE)).toBeNull()
    scrollTo(500)
    expect(screen.getByText(CUE)).toBeInTheDocument()
  })

  it('re-evaluates on window resize', () => {
    stubSizes(360, 360)
    render(ui())
    expect(screen.queryByText(CUE)).toBeNull()
    scrollWidth = 900
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(screen.getByText(CUE)).toBeInTheDocument()
    scrollWidth = 360
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(screen.queryByText(CUE)).toBeNull()
  })

  it('puts the edge-fade class on a wrapper while the cue shows, and removes it at the end', () => {
    stubSizes(900, 360)
    render(ui())
    const wrapper = region().parentElement!
    expect(wrapper).toHaveClass('slot-grid-fade')
    scrollTo(540)
    expect(region().parentElement).not.toHaveClass('slot-grid-fade')
  })

  it('has no fade when nothing overflows', () => {
    stubSizes(360, 360)
    render(ui())
    expect(region().parentElement).not.toHaveClass('slot-grid-fade')
  })

  it('keeps the scroll region named "Court times" and focusable, and the cue is not a control', () => {
    stubSizes(900, 360)
    render(ui())
    expect(region()).toHaveAttribute('tabindex', '0')
    expect(screen.getByText(CUE).closest('button, a, [tabindex]')).toBeNull()
  })
})
