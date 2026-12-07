import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BookedHoursHeatmap } from './BookedHoursHeatmap'

const grid = <T,>(fill: T): T[][] => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => fill))

/**
 * Open: Monday 6 AM and 7 AM, Saturday 7 PM (so the columns run 6 AM to 7 PM, 14 of them). Booked: Monday 7 AM 3 h,
 * Saturday 7 PM 14 h. Monday 6 AM is the slowest open hour (0 h booked).
 */
function fixture() {
  const booked = grid(0)
  const open = grid(false)
  open[1][6] = true
  open[1][7] = true
  open[6][19] = true
  booked[1][7] = 3
  booked[6][19] = 14
  return { booked, open }
}

function view(unsold = 120, data = fixture()) {
  return render(<BookedHoursHeatmap booked={data.booked} open={data.open} unsold={unsold} />)
}

const table = () => screen.getByRole('table', { name: 'Booked hours by day and time' })
const hourHeaders = () => within(table()).getAllByRole('columnheader').map((h) => h.textContent).filter((t) => /^\d+ [AP]M$/.test(t ?? ''))
const dayRow = (day: string) => within(table()).getByRole('rowheader', { name: day }).closest('tr')!

describe('BookedHoursHeatmap (T40.6)', () => {
  it('has the heading and the table as its text alternative, in a focusable scroll region', () => {
    view()
    expect(screen.getByRole('heading', { name: 'Booked hours by day and time', level: 3 })).toBeInTheDocument()
    const region = screen.getByRole('region', { name: 'Booked hours by day and time table' })
    expect(region).toHaveAttribute('tabindex', '0')
    expect(region).toContainElement(table())
  })

  it('has a row per day, Monday first, with the short day as its row header', () => {
    view()
    const days = within(table()).getAllByRole('rowheader').map((h) => h.textContent)
    expect(days).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  })

  it('has a column per hour from the first open or booked hour to the last, and no others', () => {
    view()
    expect(hourHeaders()).toEqual([
      '6 AM', '7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM',
    ])
  })

  it('shows the booked hours in each booked cell as text, and an empty cell only as hidden text (T42.7)', () => {
    view()
    const monday = within(dayRow('Mon')).getAllByRole('cell').map((c) => c.textContent)
    expect(monday).toHaveLength(14)
    expect(monday.slice(0, 3)).toEqual(['0 h booked', '3 h', '0 h booked'])
    const saturday = within(dayRow('Sat')).getAllByRole('cell').map((c) => c.textContent)
    expect(saturday[13]).toBe('14 h')
    expect(saturday.slice(0, 13).every((t) => t === '0 h booked')).toBe(true)
  })

  it('shows a part hour with its fraction', () => {
    const data = fixture()
    data.booked[2][6] = 1.5
    view(0, data)
    expect(within(dayRow('Tue')).getAllByRole('cell')[0]).toHaveTextContent('1.5 h')
  })

  it('shades by the share of the busiest cell with data-level 0 to 4: 0 for 0 h, 4 for the busiest', () => {
    view()
    const cells = (day: string) => within(dayRow(day)).getAllByRole('cell')
    expect(cells('Sat')[13]).toHaveAttribute('data-level', '4')
    expect(cells('Sat')[0]).toHaveAttribute('data-level', '0')
    const mid = Number(cells('Mon')[1].getAttribute('data-level'))
    expect(mid).toBeGreaterThanOrEqual(1)
    expect(mid).toBeLessThan(4)
  })

  it('names the busiest time, the slowest open hour and the unsold hours', () => {
    view(120)
    expect(screen.getByText('Busiest: Sat 7 PM, 14 h booked')).toBeInTheDocument()
    expect(screen.getByText('Slowest open hour: Mon 6 AM, 0 h booked')).toBeInTheDocument()
    expect(screen.getByText('Unsold hours: 120 h')).toBeInTheDocument()
  })

  it('formats a part-hour unsold figure like the rest of the page', () => {
    view(18.5)
    expect(screen.getByText('Unsold hours: 18.5 h')).toBeInTheDocument()
  })

  it('leaves out the busiest line when nothing is booked, and keeps the others', () => {
    const data = fixture()
    data.booked = grid(0)
    view(40, data)
    expect(screen.queryByText(/^Busiest:/)).toBeNull()
    expect(screen.getByText('Slowest open hour: Mon 6 AM, 0 h booked')).toBeInTheDocument()
    expect(screen.getByText('Unsold hours: 40 h')).toBeInTheDocument()
  })

  it('leaves out the slowest line when nothing is open', () => {
    const data = fixture()
    data.open = grid(false)
    view(0, data)
    expect(screen.queryByText(/^Slowest open hour:/)).toBeNull()
    expect(screen.getByText('Busiest: Sat 7 PM, 14 h booked')).toBeInTheDocument()
    expect(screen.getByText('Unsold hours: 0 h')).toBeInTheDocument()
  })

  it('an empty cell keeps its td and data-level 0 but only a visually hidden "0 h booked" (T42.7)', () => {
    view()
    const cell = within(dayRow('Mon')).getAllByRole('cell')[0]
    expect(cell).toHaveAttribute('data-level', '0')
    const hidden = within(cell).getByText('0 h booked')
    expect(hidden).toHaveClass('sr-only')
    expect(cell.textContent).toBe('0 h booked')
    expect(within(table()).getAllByText('0 h booked').every((el) => el.classList.contains('sr-only'))).toBe(true)
  })

  it('a booked cell keeps its visible number and shade, with no hidden text (T42.7)', () => {
    view()
    const cell = within(dayRow('Sat')).getAllByRole('cell')[13]
    expect(cell).toHaveTextContent(/^14 h$/)
    expect(cell).toHaveAttribute('data-level', '4')
    expect(cell.querySelector('.sr-only')).toBeNull()
  })

  it('says under the table that empty squares had no bookings (T42.7)', () => {
    view()
    const note = screen.getByText('Empty squares had no bookings.')
    expect(note.tagName).toBe('P')
    expect(note).toHaveClass('muted')
    expect(note).toHaveClass('small')
    expect(table().compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
