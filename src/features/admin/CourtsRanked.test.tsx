import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
  it('has the heading and a table with the five columns, no Sport (T42.7)', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    expect(screen.getByRole('heading', { name: 'Courts ranked', level: 3 })).toBeInTheDocument()
    const headers = within(table()).getAllByRole('columnheader')
    expect(headers).toHaveLength(5)
    expect(headers[0]).toHaveTextContent(/^Court$/)
    expect(headers[1]).toHaveAccessibleName(/^Occupancy/)
    expect(headers[2]).toHaveTextContent(/^Booked$/)
    expect(headers[3]).toHaveTextContent(/^Open play$/)
    expect(headers[4]).toHaveAccessibleName(/^Court revenue/)
    expect(within(table()).queryByRole('columnheader', { name: 'Sport' })).toBeNull()
  })

  it('has a row per court in the order given, then an All courts row in the table footer', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    expect(rows().map((r) => r.textContent)).toEqual([
      'Tennis Court100%3 h0 h₱500',
      'Badminton 125%4 h2 h₱700',
      'Badminton 2—0 h0 h₱0',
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

  const REVENUE_NOTE = "Court revenue is the court price of the period's confirmed bookings by play date, not money collected."
  const OCCUPANCY_NOTE = /Occupancy is the booked share of each court's open hours, minus closures, capped at 100%\. Open play is shown apart and isn't counted as booked\. Only courts open for booking now are counted\./

  it('puts the occupancy and court revenue notes in toggletips inside their column headers, not as paragraphs (T42.7)', async () => {
    const user = userEvent.setup()
    render(<CourtsRanked courts={ranked} money={money} />)
    const occupancyHeader = within(table()).getByRole('columnheader', { name: /^Occupancy/ })
    const revenueHeader = within(table()).getByRole('columnheader', { name: /^Court revenue/ })
    const aboutOccupancy = within(occupancyHeader).getByRole('button', { name: 'About occupancy' })
    const aboutRevenue = within(revenueHeader).getByRole('button', { name: 'About court revenue' })
    expect(aboutOccupancy).toHaveAttribute('aria-expanded', 'false')
    expect(aboutRevenue).toHaveAttribute('aria-expanded', 'false')
    expect(within(occupancyHeader).getByText(OCCUPANCY_NOTE)).toBeInTheDocument()
    expect(within(revenueHeader).getByText(REVENUE_NOTE)).toBeInTheDocument()
    // No stand-alone paragraph carries either sentence any more.
    for (const p of document.querySelectorAll('p')) {
      expect(p.textContent).not.toContain('Court revenue is the court price')
      expect(p.textContent).not.toContain('Occupancy is the booked share')
    }
    await user.click(aboutRevenue)
    expect(aboutRevenue).toHaveAttribute('aria-expanded', 'true')
    expect(aboutOccupancy).toHaveAttribute('aria-expanded', 'false')
  })

  it('says under the table how it is sorted (T42.7)', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    expect(screen.getByText('Sorted by occupancy, then court revenue')).toBeInTheDocument()
  })

  it('shows a court with a tiny booked share as <1%, and one with none as 0% (T42.7)', () => {
    const tiny = rankCourts([
      { courtId: 'T', name: 'Tiny', sport: 'tennis', openHours: 1000, blackoutHours: 0, soldHours: 1, openPlayHours: 0 },
      { courtId: 'Z', name: 'Zero', sport: 'tennis', openHours: 10, blackoutHours: 0, soldHours: 0, openPlayHours: 0 },
    ], [])
    render(<CourtsRanked courts={tiny} money={money} />)
    expect(rows()[0]).toHaveTextContent(/^Tiny<1%/)
    expect(rows()[1]).toHaveTextContent(/^Zero0%/)
  })

  it('labels each body cell with its column so the table can stack on a phone (T42.7)', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    // The court name is the row header (th); the other four are td. All five carry the label.
    for (const r of rows().slice(0, 3)) {
      expect(Array.from(r.children).map((c) => c.getAttribute('data-label'))).toEqual(['Court', 'Occupancy', 'Booked', 'Open play', 'Court revenue by play date'])
    }
    const first = Array.from(rows()[0].children)
    expect(first[0]).toHaveTextContent('Tennis Court')
    expect(first[4]).toHaveTextContent('₱500')
  })

  it('with no courts says so and shows no table', () => {
    render(<CourtsRanked courts={[]} money={money} />)
    expect(screen.getByRole('heading', { name: 'Courts ranked', level: 3 })).toBeInTheDocument()
    expect(screen.getByText('No active courts.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('T44.4 (F9): the revenue column is "Court revenue by play date" with a caption saying how it differs from Your earnings', () => {
    render(<CourtsRanked courts={ranked} money={money} />)
    const header = within(table()).getByRole('columnheader', { name: /^Court revenue by play date/ })
    expect(header.textContent).toContain('Court revenue by play date')
    expect(within(header).getByRole('button', { name: 'About court revenue' })).toBeInTheDocument()
    const caption = screen.getByText('Court revenue counts bookings by the day they are played; Your earnings above counts money received in the period.')
    expect(caption).toHaveClass('muted', 'small')
    const sorted = screen.getByText('Sorted by occupancy, then court revenue')
    expect(caption.compareDocumentPosition(sorted) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('T44.4 (F9): no caption when there are no courts', () => {
    render(<CourtsRanked courts={[]} money={money} />)
    expect(screen.queryByText(/Court revenue counts bookings by the day they are played/)).not.toBeInTheDocument()
  })
})
