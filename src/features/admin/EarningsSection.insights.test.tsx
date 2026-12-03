// T40.6: Insights' booked hours heatmap (periods over one day) and courts ranked (every period).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../lib/database.types'
import { fetchBookingsInRange, fetchEarnings, fetchSchedule, type RangeBooking, type ScheduleData } from './api'
import { fetchPlatformFee } from '../booking/api'
import { EarningsSection } from './EarningsSection'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEarnings: vi.fn(),
  fetchBookingsForExport: vi.fn(),
  fetchPaymentsForExport: vi.fn(),
  fetchBookingsInRange: vi.fn(),
  fetchSchedule: vi.fn(),
}))
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))

// Sunday 2026-10-25; this month is Oct 1-31 (Manila midnight to midnight is 2026-09-30T16:00Z to 2026-10-31T16:00Z).
const TODAY = '2026-10-25'
const MONTH_START_ISO = '2026-09-30T16:00:00.000Z'
const MONTH_END_ISO = '2026-10-31T16:00:00.000Z'

const earningsResult = (courts: Json[] = COURTS, patch: Record<string, Json> = {}): Json => ({
  from: '2026-10-01', to: '2026-10-31', timezone: 'Asia/Manila',
  collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1500, count: 3 }] },
  previous: { from: '2026-08-31', to: '2026-09-30', total: 1000, count: 2, by_method: [] },
  refunds_due: { count: 0, total: 0 },
  daily: [{ date: '2026-10-01', collected: 1500, sold_hours: 5 }],
  courts,
  sports: [],
  coming_up: { count: 0, value: 0 },
  split: { total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480, previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 } },
  ...patch,
})

// A: 100 open, 30 sold (30%), 5 open play. B: 100 open, 20 closed, 8 sold (10%). Unsold: 70 + 72 = 142.
const COURTS: Json[] = [
  { court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 100, blackout_hours: 0, sold_hours: 30, open_play_hours: 5 },
  { court_id: 'B', name: 'Tennis Court', sport: 'tennis', open_hours: 100, blackout_hours: 20, sold_hours: 8, open_play_hours: 0 },
]

// Every day 06:00-22:00 for both courts (16 hour columns, 6 AM to 9 PM).
const SCHEDULE: ScheduleData = {
  venue_id: 'v', schedule_revision: 1,
  venue_periods: [0, 1, 2, 3, 4, 5, 6].map((day_of_week) => ({ day_of_week, start_minute: 360, end_minute: 1320 })),
  courts: [
    { court_id: 'A', schedule_mode: 'inherit', schedule_revision: 1, periods: [], rates: [] },
    { court_id: 'B', schedule_mode: 'inherit', schedule_revision: 1, periods: [], rates: [] },
  ],
}

// Court A, Sunday Oct 25 18:00-20:00 Manila (700); court B, Tuesday Oct 20 06:00-07:00 Manila (300); a cancelled one on A.
const BOOKINGS: RangeBooking[] = [
  { court_id: 'A', slot_start: '2026-10-25T10:00:00.000Z', slot_end: '2026-10-25T12:00:00.000Z', status: 'confirmed', total_amount: 700 },
  { court_id: 'B', slot_start: '2026-10-19T22:00:00.000Z', slot_end: '2026-10-19T23:00:00.000Z', status: 'confirmed', total_amount: 300 },
  { court_id: 'A', slot_start: '2026-10-21T10:00:00.000Z', slot_end: '2026-10-21T11:00:00.000Z', status: 'cancelled', total_amount: 999 },
]

beforeAll(async () => {
  await import('../../components/Calendar')
})

beforeEach(() => {
  vi.mocked(fetchEarnings).mockReset().mockImplementation(async () => earningsResult())
  vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue(BOOKINGS)
  vi.mocked(fetchSchedule).mockReset().mockResolvedValue(SCHEDULE)
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
})

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" /></MemoryRouter></QueryClientProvider>)
}

async function openMonth() {
  const user = userEvent.setup()
  renderSection()
  await user.click(await screen.findByRole('button', { name: 'This month' }))
  return user
}

const HEATMAP = 'Booked hours by day and time'
const RANKING = 'Courts ranked by occupancy'

describe('EarningsSection insights (T40.6)', () => {
  it('this month: the heatmap from the bookings and the weekly hours, with its table numbers', async () => {
    await openMonth()
    const heatmap = await screen.findByRole('table', { name: HEATMAP })
    expect(fetchBookingsInRange).toHaveBeenCalledWith(MONTH_START_ISO, MONTH_END_ISO)
    expect(fetchSchedule).toHaveBeenCalled()
    const hourHeaders = within(heatmap).getAllByRole('columnheader').map((h) => h.textContent).filter((t) => /^\d+ [AP]M$/.test(t ?? ''))
    expect(hourHeaders).toHaveLength(16)
    expect(hourHeaders[0]).toBe('6 AM')
    expect(hourHeaders[15]).toBe('9 PM')
    const cellsOf = (day: string) => within(within(heatmap).getByRole('rowheader', { name: day }).closest('tr')!).getAllByRole('cell').map((c) => c.textContent)
    // Sunday 6 PM and 7 PM from court A's two-hour booking; Tuesday 6 AM from court B's; the cancelled booking adds nothing.
    expect(cellsOf('Sun')[12]).toBe('1 h')
    expect(cellsOf('Sun')[13]).toBe('1 h')
    expect(cellsOf('Tue')[0]).toBe('1 h')
    expect(cellsOf('Wed').every((t) => t === '0 h')).toBe(true)
    // Every busy cell ties at 1 h: Monday-first order picks Tuesday 6 AM; the slowest open hour is Monday 6 AM.
    expect(screen.getByText('Busiest: Tue 6 AM, 1 h booked')).toBeInTheDocument()
    expect(screen.getByText('Slowest open hour: Mon 6 AM, 0 h booked')).toBeInTheDocument()
    expect(screen.getByText('Unsold hours: 142 h')).toBeInTheDocument()
  })

  it('this month: the ranking table with each court, its revenue from the confirmed bookings and the All courts row', async () => {
    await openMonth()
    const ranking = await screen.findByRole('table', { name: RANKING })
    expect(within(ranking).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([
      'Badminton 1Badminton30%30 h5 h₱700',
      'Tennis CourtTennis10%8 h0 h₱300',
      'All courts21%38 h5 h₱1,000',
    ])
  })

  it('Today: courts ranked is shown, the heatmap is not', async () => {
    const user = userEvent.setup()
    renderSection()
    await user.click(screen.getByRole('button', { name: 'Today' }))
    const ranking = await screen.findByRole('table', { name: RANKING })
    expect(within(ranking).getAllByRole('row').length).toBeGreaterThan(1)
    expect(screen.queryByRole('heading', { name: HEATMAP })).toBeNull()
    expect(screen.queryByRole('table', { name: HEATMAP })).toBeNull()
    expect(fetchBookingsInRange).toHaveBeenCalledWith('2026-10-24T16:00:00.000Z', '2026-10-25T16:00:00.000Z')
  })

  it('the old booked-hours split bars are gone', async () => {
    renderSection()
    await screen.findByRole('table', { name: RANKING })
    expect(screen.queryByRole('region', { name: 'Booked hours' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Badminton courts' })).toBeNull()
  })

  it('shows a loader while the bookings load, and the rest of Earnings still renders', async () => {
    vi.mocked(fetchBookingsInRange).mockReturnValue(new Promise(() => {}))
    await openMonth()
    expect(await screen.findByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('status').length).toBeGreaterThan(0))
    expect(screen.queryByRole('table', { name: RANKING })).toBeNull()
    expect(screen.queryByRole('table', { name: HEATMAP })).toBeNull()
  })

  it('shows an error with Try again when the bookings fail, apart from the rest of Earnings, and recovers on retry', async () => {
    vi.mocked(fetchBookingsInRange).mockRejectedValue(new TypeError('Failed to fetch'))
    const user = await openMonth()
    expect((await screen.findAllByText(/Could not reach the server/)).length).toBeGreaterThan(0)
    expect(screen.getByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: RANKING })).toBeNull()
    vi.mocked(fetchBookingsInRange).mockResolvedValue(BOOKINGS)
    await user.click(screen.getAllByRole('button', { name: 'Try again' })[0])
    expect(await screen.findByRole('table', { name: RANKING })).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: HEATMAP })).toBeInTheDocument()
  })

  it('a failing weekly-hours read breaks only the heatmap: the ranking still shows', async () => {
    vi.mocked(fetchSchedule).mockRejectedValue(new TypeError('Failed to fetch'))
    await openMonth()
    expect(await screen.findByRole('table', { name: RANKING })).toBeInTheDocument()
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: HEATMAP })).toBeNull()
    expect(screen.getByText('₱1,500', { selector: '.big-number' })).toBeInTheDocument()
  })

  it('with no active courts says so and shows no ranking table', async () => {
    vi.mocked(fetchEarnings).mockImplementation(async () => earningsResult([]))
    renderSection()
    expect(await screen.findByRole('heading', { name: 'Courts ranked' })).toBeInTheDocument()
    expect(await screen.findByText('No active courts.')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: RANKING })).toBeNull()
  })
})
