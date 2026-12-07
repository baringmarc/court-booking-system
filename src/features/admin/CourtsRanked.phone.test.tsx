import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { formatMoney } from '../../lib/format'
import { CourtsRanked } from './CourtsRanked'
import { rankCourts, type Earnings } from './earnings'

// T44.1 (F1): on a phone the ranking is not a clipped scroll box, and the two notes sit next to the heading because
// the thead is hidden there. jsdom loads no CSS, so both copies of each toggletip are in the DOM here.
const money = (n: number) => formatMoney(n, 'PHP')

type Court = Earnings['courts'][number]
const courts: Court[] = [
  { courtId: 'A', name: 'Badminton 1', sport: 'badminton', openHours: 16, blackoutHours: 0, soldHours: 4, openPlayHours: 2 },
  { courtId: 'B', name: 'Tennis Court', sport: 'tennis', openHours: 16, blackoutHours: 14, soldHours: 3, openPlayHours: 0 },
]
const ranked = rankCourts(courts, [])

const REVENUE_NOTE = "Court revenue is the court price of the period's confirmed bookings by play date, not money collected."
const OCCUPANCY_NOTE = /Occupancy is the booked share of each court's open hours, minus closures, capped at 100%\. Open play is shown apart and isn't counted as booked\. Only courts open for booking now are counted\./

const headContainer = () => {
  const el = screen.getByRole('heading', { name: 'Courts ranked', level: 3 }).parentElement
  if (!el) throw new Error('heading has no container')
  const notes = el.querySelector<HTMLElement>('.rank-notes')
  if (!notes) throw new Error('no .rank-notes next to the heading')
  return notes
}

describe('CourtsRanked phone layout (T44.1)', () => {
  it('the table wrapper has classes table-scroll and rank-scroll and stays a focusable region', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    const region = screen.getByRole('region', { name: 'Courts ranked table' })
    expect(region).toHaveClass('table-scroll')
    expect(region).toHaveClass('rank-scroll')
    expect(region).toHaveAttribute('tabindex', '0')
    expect(region).toContainElement(screen.getByRole('table', { name: 'Courts ranked by occupancy' }))
  })

  it('the heading sits in a rank-head wrapper that holds the rank-notes with both toggletip buttons', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    const head = screen.getByRole('heading', { name: 'Courts ranked', level: 3 }).parentElement as HTMLElement
    expect(head).toHaveClass('rank-head')
    const notes = head.querySelector('.rank-notes')
    expect(notes).not.toBeNull()
    expect(within(notes as HTMLElement).getByRole('button', { name: 'About occupancy' })).toBeInTheDocument()
    expect(within(notes as HTMLElement).getByRole('button', { name: 'About court revenue' })).toBeInTheDocument()
    // The heading's copy is outside the table.
    expect(within(screen.getByRole('table', { name: 'Courts ranked by occupancy' })).queryByRole('heading')).toBeNull()
  })

  it('keeps the desktop copies of both toggletips in the table header', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    const table = screen.getByRole('table', { name: 'Courts ranked by occupancy' })
    expect(within(table).getByRole('button', { name: 'About occupancy' })).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'About court revenue' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'About occupancy' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'About court revenue' })).toHaveLength(2)
  })

  it('the heading copy of About court revenue opens its text on click', async () => {
    const user = userEvent.setup()
    render(<CourtsRanked courts={ranked} money={money} />)
    const head = headContainer()
    const button = within(head).getByRole('button', { name: 'About court revenue' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(within(head).getByText(REVENUE_NOTE)).toHaveClass('sr-only')
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(within(head).getByText(REVENUE_NOTE)).toHaveClass('open')
    expect(within(head).getByRole('button', { name: 'About occupancy' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('the heading copy of About occupancy opens its text on click', async () => {
    const user = userEvent.setup()
    render(<CourtsRanked courts={ranked} money={money} />)
    const head = headContainer()
    const button = within(head).getByRole('button', { name: 'About occupancy' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(within(head).getByText(OCCUPANCY_NOTE)).toHaveClass('sr-only')
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(within(head).getByText(OCCUPANCY_NOTE)).toHaveClass('open')
  })

  it('with no courts there is no table region (the heading stays)', () => {
    render(<CourtsRanked courts={[]} money={money} />)
    expect(screen.getByRole('heading', { name: 'Courts ranked', level: 3 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Courts ranked table' })).toBeNull()
  })
})
