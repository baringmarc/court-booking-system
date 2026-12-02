import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { formatMoney } from '../../lib/format'
import { CourtsRanked } from './CourtsRanked'
import { rankCourts, type Earnings } from './earnings'

const money = (n: number) => formatMoney(n, 'PHP')

type Court = Earnings['courts'][number]
const courts: Court[] = [
  { courtId: 'A', name: 'Badminton 1', sport: 'badminton', openHours: 16, blackoutHours: 0, soldHours: 4, openPlayHours: 2 },
  { courtId: 'B', name: 'Tennis Court', sport: 'tennis', openHours: 16, blackoutHours: 14, soldHours: 3, openPlayHours: 0 },
  { courtId: 'C', name: 'Badminton 2', sport: 'badminton', openHours: 0, blackoutHours: 0, soldHours: 0, openPlayHours: 0 },
]
const at = (hour: number) => `2026-10-25T${String(hour).padStart(2, '0')}:00:00.000Z`
const ranked = rankCourts(courts, [
  { court_id: 'A', slot_start: at(1), slot_end: at(2), status: 'confirmed', total_amount: 350 },
  { court_id: 'A', slot_start: at(2), slot_end: at(3), status: 'confirmed', total_amount: 350 },
  { court_id: 'B', slot_start: at(3), slot_end: at(4), status: 'confirmed', total_amount: 500 },
])

const table = () => screen.getByRole('table', { name: 'Courts ranked by occupancy' })
const rows = () => within(table()).getAllByRole('row').slice(1)

describe('CourtsRanked (T40.6)', () => {
  it('has the heading and a table with the six columns', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    expect(screen.getByRole('heading', { name: 'Courts ranked', level: 3 })).toBeInTheDocument()
    expect(within(table()).getAllByRole('columnheader').map((h) => h.textContent))
      .toEqual(['Court', 'Sport', 'Occupancy', 'Booked', 'Open play', 'Court revenue'])
  })

  it('has a row per court in the order given, then an All courts row in the table footer', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    expect(rows().map((r) => r.textContent)).toEqual([
      'Tennis CourtTennis100%3 h0 h₱500',
      'Badminton 1Badminton25%4 h2 h₱700',
      'Badminton 2Badminton—0 h0 h₱0',
      'All courts39%7 h2 h₱1,200',
    ])
    const footer = within(table()).getAllByRole('rowgroup').find((g) => g.tagName === 'TFOOT')!
    expect(within(footer).getAllByRole('row')).toHaveLength(1)
    expect(footer).toHaveTextContent('All courts')
  })

  it('respects the order it is given (it does not sort)', () => {
    render(<CourtsRanked courts={[...ranked].reverse()} money={money} />)
    expect(rows()[0]).toHaveTextContent(/^Badminton 2/)
  })

  it('draws an aria-hidden bar in the occupancy cell whose width is the percentage', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    const badminton = rows()[1]
    const bar = badminton.querySelector('[aria-hidden="true"]') as HTMLElement
    expect(bar).not.toBeNull()
    const filled = [bar, ...Array.from(bar.querySelectorAll<HTMLElement>('*'))].find((el) => el.style.width === '25%')
    expect(filled).toBeDefined()
    // The capped court's bar is full.
    const tennisBar = rows()[0].querySelector('[aria-hidden="true"]') as HTMLElement
    expect([tennisBar, ...Array.from(tennisBar.querySelectorAll<HTMLElement>('*'))].some((el) => el.style.width === '100%')).toBe(true)
  })

  it('says the revenue is the court price by play date, not money collected, and keeps the occupancy note', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    expect(screen.getByText("Court revenue is the court price of the period's confirmed bookings by play date, not money collected.")).toBeInTheDocument()
    expect(screen.getByText(/Occupancy is the booked share of each court's open hours, minus closures, capped at 100%\. Open play is shown apart and isn't counted as booked\. Only courts open for booking now are counted\./)).toBeInTheDocument()
  })

  it('with no courts says so and shows no table', () => {
    render(<CourtsRanked courts={[]} money={money} />)
    expect(screen.getByRole('heading', { name: 'Courts ranked', level: 3 })).toBeInTheDocument()
    expect(screen.getByText('No active courts.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
})
