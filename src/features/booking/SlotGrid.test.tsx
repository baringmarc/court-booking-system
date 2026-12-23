import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Court } from '../catalog/api'
import type { Selection, Slot } from './selection'
import { SlotGrid } from './SlotGrid'

const court = (id: string, name: string) => ({ id, name, sport: 'badminton' }) as Court
const courts = [court('A', 'Badminton 1'), court('B', 'Badminton 2')]
// 2030-01-07 Manila 10:00, 11:00, 12:00 (UTC+8)
const times = ['2030-01-07T02:00:00.000Z', '2030-01-07T03:00:00.000Z', '2030-01-07T04:00:00.000Z']
const end = (t: string) => new Date(Date.parse(t) + 3_600_000).toISOString()
const row = (court_id: string, i: number, status: Slot['status']): Slot =>
  ({ court_id, slot_start: times[i], slot_end: end(times[i]), price: 350, status, booker_first_name: null, open_play_session_id: null, block_key: null })

const slotsByCourt = new Map<string, Slot[]>([
  ['A', [row('A', 0, 'free'), row('A', 1, 'booked'), row('A', 2, 'free')]],
  ['B', [row('B', 0, 'past'), row('B', 1, 'blackout'), row('B', 2, 'free')]],
])

function renderGrid(onToggle = vi.fn(), selection: Selection = []) {
  render(
    <SlotGrid courts={courts} times={times} slotsByCourt={slotsByCourt} selection={selection}
      onToggle={onToggle} timeZone="Asia/Manila" currency="PHP" />,
  )
  return onToggle
}

describe('SlotGrid', () => {
  it('shows times in the venue timezone and prices on free slots', () => {
    renderGrid()
    expect(screen.getByRole('rowheader', { name: '10 AM – 11 AM' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Badminton 1, 10 AM – 11 AM, ₱350' })).toBeEnabled()
  })

  // T57.5: the booking page puts a note at the end of the key's row.
  it('shows keyNote beside the slot key, not as one of its items', () => {
    render(
      <SlotGrid courts={courts} times={times} slotsByCourt={slotsByCourt} selection={[]} onToggle={vi.fn()}
        timeZone="Asia/Manila" currency="PHP" keyNote="Prices are per hour" />,
    )
    const note = screen.getByText('Prices are per hour')
    const key = screen.getByRole('list', { name: 'Slot key' })
    expect(note.tagName).toBe('P')
    expect(note).toHaveClass('slot-key-note')
    expect(key).not.toContainElement(note)
    expect(note.parentElement).toContainElement(key)
    for (const item of within(key).getAllByRole('listitem')) expect(item).not.toHaveTextContent('Prices are per hour')
  })

  it('has no key note unless one is given', () => {
    renderGrid()
    expect(document.querySelector('.slot-key-note')).toBeNull()
  })

  it('gives each legend swatch the same status class as its grid cells', () => {
    renderGrid()
    const key = screen.getByRole('list', { name: 'Slot key' })
    for (const [label, cls] of [['Available', 'slot-free'], ['Booked', 'slot-booked'], ['Closed', 'slot-blackout'], ['Past', 'slot-past']] as const) {
      expect(within(key).getByText(label).querySelector(`.${cls}`), label).not.toBeNull()
    }
    expect(screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, Booked' })).toHaveClass('slot-booked')
  })

  it('disables booked, blackout and past slots', () => {
    renderGrid()
    expect(screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, Booked' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Badminton 2, 11 AM – 12 PM, Closed' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Badminton 2, 10 AM – 11 AM, Past' })).toBeDisabled()
  })

  it('reports taps on free slots only', async () => {
    const onToggle = renderGrid()
    await userEvent.click(screen.getByRole('button', { name: 'Badminton 2, 12 PM – 1 PM, ₱350' }))
    await userEvent.click(screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, Booked' }))
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onToggle).toHaveBeenCalledWith(row('B', 2, 'free'))
  })

  it('marks selected slots as pressed', () => {
    renderGrid(vi.fn(), [{ courtId: 'A', start: times[0] }])
    expect(screen.getByRole('button', { name: 'Badminton 1, 10 AM – 11 AM, ₱350' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Badminton 1, 12 PM – 1 PM, ₱350' })).toHaveAttribute('aria-pressed', 'false')
  })

  // T33.3: a selection can hold slots on several courts and times.
  it('marks selected slots as pressed on several courts at once, and nothing else', () => {
    renderGrid(vi.fn(), [{ courtId: 'A', start: times[0] }, { courtId: 'B', start: times[2] }, { courtId: 'A', start: times[2] }])
    for (const name of ['Badminton 1, 10 AM – 11 AM, ₱350', 'Badminton 2, 12 PM – 1 PM, ₱350', 'Badminton 1, 12 PM – 1 PM, ₱350']) {
      const button = screen.getByRole('button', { name })
      expect(button, name).toHaveAttribute('aria-pressed', 'true')
      expect(button, name).toHaveClass('slot-selected')
    }
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(3)
  })

  it('a pick matches its court and its start: the same time on the other court is not selected', () => {
    renderGrid(vi.fn(), [{ courtId: 'B', start: times[2] }])
    expect(screen.getByRole('button', { name: 'Badminton 1, 12 PM – 1 PM, ₱350' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Badminton 2, 12 PM – 1 PM, ₱350' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('a pick on a slot that is not free shows no selection', () => {
    renderGrid(vi.fn(), [{ courtId: 'A', start: times[1] }])
    expect(screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, Booked' })).toHaveClass('slot-booked')
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0)
  })

  it('names the booker of a booked slot by first name, in the label and on screen', () => {
    const named = new Map(slotsByCourt)
    named.set('A', [row('A', 0, 'free'), { ...row('A', 1, 'booked'), booker_first_name: 'Ana' }, row('A', 2, 'free')])
    render(<SlotGrid courts={courts} times={times} slotsByCourt={named} selection={[]}
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    const slot = screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, Booked by Ana' })
    expect(slot).toBeDisabled()
    expect(slot).toHaveTextContent('BookedAna')
    expect(slot).toHaveClass('slot-booked')
  })

  it('marks after-midnight rows of an overnight day as the next day', () => {
    // Operating date 2030-01-07; a 1 AM slot on the 8th (Manila) belongs to it.
    const late = '2030-01-07T17:00:00.000Z' // 2030-01-08 01:00 Manila
    const lateSlots = new Map<string, Slot[]>([['A', [{ ...row('A', 0, 'free'), slot_start: late, slot_end: end(late) }]], ['B', [row('B', 0, 'free')]]])
    render(<SlotGrid courts={courts} times={[times[0], late]} slotsByCourt={lateSlots} selection={[]} date="2030-01-07"
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(screen.getByRole('rowheader', { name: '10 AM – 11 AM' })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: '1 AM – 2 AM (next day)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Badminton 1, 1 AM – 2 AM (next day), ₱350' })).toBeEnabled()
  })

  it('ends the last row before a midnight close at 12 AM, on the same day', () => {
    const last = '2030-01-07T15:00:00.000Z' // 2030-01-07 23:00 Manila, ends at midnight
    const lastSlots = new Map<string, Slot[]>([['A', []], ['B', [{ ...row('B', 0, 'free'), slot_start: last, slot_end: end(last) }]]])
    render(<SlotGrid courts={courts} times={[last]} slotsByCourt={lastSlots} selection={[]} date="2030-01-07"
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(screen.getByRole('rowheader', { name: '11 PM – 12 AM' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Badminton 2, 11 PM – 12 AM, ₱350' })).toBeEnabled()
  })

  it('shows open play slots, which open their session instead of selecting', async () => {
    const withSession = new Map(slotsByCourt)
    withSession.set('B', [row('B', 0, 'past'), { ...row('B', 1, 'open_play'), open_play_session_id: 'S1' }, row('B', 2, 'free')])
    const onToggle = vi.fn()
    const onOpenPlay = vi.fn()
    render(<SlotGrid courts={courts} times={times} slotsByCourt={withSession} selection={[]}
      onToggle={onToggle} onOpenPlay={onOpenPlay} timeZone="Asia/Manila" currency="PHP" />)
    const slot = screen.getByRole('button', { name: 'Badminton 2, 11 AM – 12 PM, Open play' })
    expect(slot).toBeEnabled()
    expect(slot).toHaveAttribute('aria-haspopup', 'dialog')
    expect(slot).not.toHaveAttribute('aria-pressed')
    expect(slot).toHaveClass('slot-open_play')
    expect(slot).toHaveTextContent('Open play')
    await userEvent.click(slot)
    expect(onOpenPlay).toHaveBeenCalledWith('S1')
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('disables open play slots when there is no details handler', () => {
    const withSession = new Map(slotsByCourt)
    withSession.set('B', [row('B', 0, 'past'), { ...row('B', 1, 'open_play'), open_play_session_id: 'S1' }, row('B', 2, 'free')])
    render(<SlotGrid courts={courts} times={times} slotsByCourt={withSession} selection={[]}
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(screen.getByRole('button', { name: 'Badminton 2, 11 AM – 12 PM, Open play' })).toBeDisabled()
  })

  it('gives each status its own class and label', () => {
    renderGrid(vi.fn(), [{ courtId: 'A', start: times[0] }])
    const cases: [string, string, string][] = [
      ['Badminton 1, 10 AM – 11 AM, ₱350', 'slot-selected', '✓ ₱350'],
      ['Badminton 1, 12 PM – 1 PM, ₱350', 'slot-free', '₱350'],
      ['Badminton 1, 11 AM – 12 PM, Booked', 'slot-booked', 'Booked'],
      ['Badminton 2, 11 AM – 12 PM, Closed', 'slot-blackout', 'Closed'],
      ['Badminton 2, 10 AM – 11 AM, Past', 'slot-past', '—'],
    ]
    for (const [name, className, text] of cases) {
      const slot = screen.getByRole('button', { name })
      expect(slot.className).toBe(`slot ${className}`)
      expect(slot).toHaveTextContent(text)
    }
  })

  // T57.4: the key lists only the states on screen; Selected comes last and its space is held until there is a pick.
  const keyItems = () => within(screen.getByRole('list', { name: 'Slot key' })).queryAllByRole('listitem')
  const keyWords = () => keyItems().map((li) => li.textContent?.replace('✓', ''))
  const keySwatches = () => keyItems().map((li) => li.querySelector('.slot-swatch')?.className)

  it('shows a legend above the grid with only the states on screen', () => {
    renderGrid()
    const legend = screen.getByRole('list', { name: 'Slot key' })
    expect(keyWords()).toEqual(['Available', 'Booked', 'Closed', 'Past'])
    expect(keySwatches()).toEqual([
      'slot-swatch slot-free', 'slot-swatch slot-booked', 'slot-swatch slot-blackout', 'slot-swatch slot-past',
    ])
    expect(legend.compareDocumentPosition(screen.getByRole('table'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('lists every state on screen in order: Available, Booked, Closed, Open play, Past, Promo, Selected', () => {
    const all = new Map<string, Slot[]>([
      ['A', [{ ...row('A', 0, 'free'), promo_label: 'Happy hour' }, row('A', 1, 'booked'), row('A', 2, 'free')]],
      ['B', [row('B', 0, 'past'), row('B', 1, 'blackout'), { ...row('B', 2, 'open_play'), open_play_session_id: 'S1' }]],
    ])
    render(<SlotGrid courts={courts} times={times} slotsByCourt={all} selection={[{ courtId: 'A', start: times[2] }]}
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(keyWords()).toEqual(['Available', 'Booked', 'Closed', 'Open play', 'Past', 'Promo', 'Selected'])
    expect(keySwatches()).toEqual([
      'slot-swatch slot-free', 'slot-swatch slot-booked', 'slot-swatch slot-blackout', 'slot-swatch slot-open_play',
      'slot-swatch slot-past', 'slot-swatch slot-free slot-promo-free', 'slot-swatch slot-selected',
    ])
    expect(screen.getByRole('list', { name: 'Slot key' }).querySelector('li[aria-hidden="true"]')).toBeNull()
  })

  it('holds a hidden last place for Selected while nothing is picked, and fills it on a pick', () => {
    const props = { courts, times, slotsByCourt, onToggle: vi.fn(), timeZone: 'Asia/Manila', currency: 'PHP' }
    const { rerender } = render(<SlotGrid {...props} selection={[]} />)
    const legend = screen.getByRole('list', { name: 'Slot key' })
    expect(keyWords()).not.toContain('Selected')
    expect(legend.lastElementChild).toHaveAttribute('aria-hidden', 'true')
    const places = legend.children.length
    rerender(<SlotGrid {...props} selection={[{ courtId: 'A', start: times[0] }]} />)
    expect(keyWords()).toEqual(['Available', 'Booked', 'Closed', 'Past', 'Selected'])
    expect(legend.children).toHaveLength(places)
    expect(legend.querySelector('li[aria-hidden="true"]')).toBeNull()
  })

  it('drops Available and Promo when the only free cell is picked', () => {
    const one = new Map<string, Slot[]>([['A', [{ ...row('A', 0, 'free'), promo_label: 'Happy hour' }]], ['B', [row('B', 0, 'booked')]]])
    render(<SlotGrid courts={courts} times={[times[0]]} slotsByCourt={one} selection={[{ courtId: 'A', start: times[0] }]}
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(keyWords()).toEqual(['Booked', 'Selected'])
  })

  it('leaves out states that only a court not shown has', () => {
    const others = new Map(slotsByCourt)
    others.set('Z', [{ ...row('Z', 0, 'free'), promo_label: 'Happy hour' }, { ...row('Z', 1, 'open_play'), open_play_session_id: 'S1' }])
    render(<SlotGrid courts={courts} times={times} slotsByCourt={others} selection={[]}
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(keyWords()).toEqual(['Available', 'Booked', 'Closed', 'Past'])
  })

  // T57.4: the free count under each court's name.
  const headers = () => screen.getAllByRole('columnheader').slice(1)
  const countLines = () => headers().map((th) => th.querySelector('.slot-count')?.textContent)

  it('counts each court’s free slots under its name, picked ones included', () => {
    renderGrid(vi.fn(), [{ courtId: 'A', start: times[0] }])
    expect(countLines()).toEqual(['2 slots', '1 slot'])
    expect(headers()[0]).toHaveAccessibleName('Badminton 1 2 slots')
    expect(headers()[1]).toHaveAccessibleName('Badminton 2 1 slot')
  })

  it('says Full under a court with slots but none free, and nothing under a court with no slots that day', () => {
    const three = [...courts, court('C', 'Badminton 3')]
    const map = new Map<string, Slot[]>([['A', [row('A', 0, 'booked'), row('A', 1, 'past'), row('A', 2, 'blackout')]], ['B', [row('B', 0, 'free')]]])
    render(<SlotGrid courts={three} times={times} slotsByCourt={map} selection={[]}
      onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />)
    expect(countLines()).toEqual(['Full', '1 slot', ''])
    expect(headers()[0]).toHaveAccessibleName('Badminton 1 Full')
    expect(headers()[2]).toHaveAccessibleName('Badminton 3')
  })

  describe('merged blocks (T10.5)', () => {
    const block = (court_id: string, i: number, status: Slot['status'], block_key: string, extra: Partial<Slot> = {}): Slot =>
      ({ ...row(court_id, i, status), block_key, ...extra })
    const three = [court('A', 'Badminton 1'), court('B', 'Badminton 2'), court('C', 'Badminton 3')]

    function renderBlocks(map: Map<string, Slot[]>, onOpenPlay = vi.fn(), cs = three) {
      render(<SlotGrid courts={cs} times={times} slotsByCourt={map} selection={[]} onToggle={vi.fn()}
        onOpenPlay={onOpenPlay} timeZone="Asia/Manila" currency="PHP" />)
      return onOpenPlay
    }

    it('shows a two-hour booking as one cell with its full range', () => {
      renderBlocks(new Map([
        ['A', [block('A', 0, 'booked', 'k1', { booker_first_name: 'Ana' }), block('A', 1, 'booked', 'k1', { booker_first_name: 'Ana' }), row('A', 2, 'free')]],
        ['B', [row('B', 0, 'free'), row('B', 1, 'free'), row('B', 2, 'free')]],
        ['C', [row('C', 0, 'free'), row('C', 1, 'free'), row('C', 2, 'free')]],
      ]))
      const booked = screen.getByRole('button', { name: 'Badminton 1, 10 AM – 12 PM, Booked by Ana' })
      expect(booked).toBeDisabled()
      expect(booked).toHaveTextContent('BookedAna10 AM – 12 PM')
      expect(booked.closest('td')).toHaveAttribute('rowspan', '2')
      expect(screen.queryByRole('button', { name: /Badminton 1, 11 AM – 12 PM/ })).toBeNull()
      // Free slots still go hour by hour, and every row keeps one cell per court.
      expect(screen.getByRole('button', { name: 'Badminton 2, 10 AM – 11 AM, ₱350' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Badminton 2, 11 AM – 12 PM, ₱350' })).toBeEnabled()
      const rows = screen.getAllByRole('row').slice(1)
      expect(rows.map((r) => within(r).queryAllByRole('cell').length)).toEqual([3, 2, 3])
    })

    it('keeps two bookings back to back as two cells', () => {
      renderBlocks(new Map([
        ['A', [block('A', 0, 'booked', 'k1'), block('A', 1, 'booked', 'k2'), row('A', 2, 'free')]],
        ['B', [row('B', 0, 'free'), row('B', 1, 'free'), row('B', 2, 'free')]],
        ['C', [row('C', 0, 'free'), row('C', 1, 'free'), row('C', 2, 'free')]],
      ]))
      expect(screen.getByRole('button', { name: 'Badminton 1, 10 AM – 11 AM, Booked' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Badminton 1, 11 AM – 12 PM, Booked' })).toBeInTheDocument()
    })

    it('merges open play on neighbouring courts into one button that opens the session', async () => {
      const op = (c: string, i: number) => block(c, i, 'open_play', 'S1', { open_play_session_id: 'S1' })
      const onOpenPlay = renderBlocks(new Map([
        ['A', [op('A', 0), op('A', 1), row('A', 2, 'free')]],
        ['B', [op('B', 0), op('B', 1), row('B', 2, 'free')]],
        ['C', [row('C', 0, 'free'), row('C', 1, 'free'), row('C', 2, 'free')]],
      ]))
      const cell = screen.getByRole('button', { name: 'Badminton 1 and Badminton 2, 10 AM – 12 PM, Open play' })
      expect(cell.closest('td')).toHaveAttribute('rowspan', '2')
      expect(cell.closest('td')).toHaveAttribute('colspan', '2')
      expect(screen.getAllByRole('button', { name: /Open play$/ })).toHaveLength(1)
      await userEvent.click(cell)
      expect(onOpenPlay).toHaveBeenCalledWith('S1')
    })

    it('merges an all-courts blackout across every court', () => {
      const bo = (c: string) => block(c, 2, 'blackout', 'blackout:X')
      renderBlocks(new Map([
        ['A', [row('A', 0, 'free'), row('A', 1, 'free'), bo('A')]],
        ['B', [row('B', 0, 'free'), row('B', 1, 'free'), bo('B')]],
        ['C', [row('C', 0, 'free'), row('C', 1, 'free'), bo('C')]],
      ]))
      const closed = screen.getByRole('button', { name: 'Badminton 1, Badminton 2 and Badminton 3, 12 PM – 1 PM, Closed' })
      expect(closed).toBeDisabled()
      expect(closed.closest('td')).toHaveAttribute('colspan', '3')
    })

    it('does not merge courts that are not next to each other', () => {
      const bo = (c: string) => block(c, 0, 'blackout', 'blackout:X')
      renderBlocks(new Map([
        ['A', [bo('A'), row('A', 1, 'free'), row('A', 2, 'free')]],
        ['B', [row('B', 0, 'free'), row('B', 1, 'free'), row('B', 2, 'free')]],
        ['C', [bo('C'), row('C', 1, 'free'), row('C', 2, 'free')]],
      ]))
      expect(screen.getByRole('button', { name: 'Badminton 1, 10 AM – 11 AM, Closed' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Badminton 3, 10 AM – 11 AM, Closed' })).toBeInTheDocument()
    })

    it('labels a block that runs past midnight as ending the next day', () => {
      const t1 = '2030-01-07T15:00:00.000Z' // 11 PM Manila on the 7th
      const t2 = '2030-01-07T16:00:00.000Z' // 12 AM on the 8th
      const late = (i: number, t: string): Slot => ({ ...block('A', i, 'booked', 'k9'), slot_start: t, slot_end: end(t) })
      render(<SlotGrid courts={[court('A', 'Badminton 1')]} times={[t1, t2]} slotsByCourt={new Map([['A', [late(0, t1), late(1, t2)]]])}
        selection={[]} onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" date="2030-01-07" />)
      expect(screen.getByRole('button', { name: 'Badminton 1, 11 PM – 1 AM (next day), Booked' })).toBeDisabled()
    })
  })
})

describe('SlotGrid promo slots (T19.3)', () => {
  const promoSlots = new Map<string, Slot[]>([
    ['A', [{ ...row('A', 0, 'free'), price: 500, promo_label: 'Happy hour' }, row('A', 1, 'free'), row('A', 2, 'free')]],
    ['B', [row('B', 0, 'free'), row('B', 1, 'free'), row('B', 2, 'free')]],
  ])

  it('shows the promo label as visible text next to the price and names it in the accessible name', () => {
    render(
      <SlotGrid courts={courts} times={times} slotsByCourt={promoSlots} selection={[]}
        onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />,
    )
    const promo = screen.getByRole('button', { name: 'Badminton 1, 10 AM – 11 AM, ₱500, promo: Happy hour' })
    expect(promo).toBeEnabled()
    expect(promo).toHaveTextContent('₱500')
    expect(promo).toHaveTextContent('Happy hour')
  })

  it('leaves slots without a promo label unchanged', () => {
    render(
      <SlotGrid courts={courts} times={times} slotsByCourt={promoSlots} selection={[]}
        onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />,
    )
    const plain = screen.getByRole('button', { name: 'Badminton 2, 10 AM – 11 AM, ₱350' })
    expect(plain).not.toHaveTextContent(/promo|happy/i)
    expect(screen.getAllByRole('button', { name: /promo:/ })).toHaveLength(1)
  })

  it('gives free promo slots their own look and lists Promo in the key, but not once selected', () => {
    const { rerender } = render(
      <SlotGrid courts={courts} times={times} slotsByCourt={promoSlots} selection={[]}
        onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />,
    )
    expect(screen.getByRole('button', { name: /promo: Happy hour/ })).toHaveClass('slot-free', 'slot-promo-free')
    expect(screen.getByRole('button', { name: 'Badminton 2, 10 AM – 11 AM, ₱350' })).not.toHaveClass('slot-promo-free')
    const key = screen.getByRole('list', { name: 'Slot key' })
    expect(within(key).getByText('Promo').querySelector('.slot-promo-free')).not.toBeNull()

    rerender(
      <SlotGrid courts={courts} times={times} slotsByCourt={promoSlots} selection={[{ courtId: 'A', start: times[0] }]}
        onToggle={vi.fn()} timeZone="Asia/Manila" currency="PHP" />,
    )
    expect(screen.getByRole('button', { name: /promo: Happy hour/ })).not.toHaveClass('slot-promo-free')
    // T57.4: no cell looks like a free promo now, so the key leaves it out.
    expect(within(screen.getByRole('list', { name: 'Slot key' })).queryByText('Promo')).not.toBeInTheDocument()
  })

  it('leaves Promo out of the key on a day without promo slots', () => {
    renderGrid()
    expect(within(screen.getByRole('list', { name: 'Slot key' })).queryByText('Promo')).not.toBeInTheDocument()
  })
})

