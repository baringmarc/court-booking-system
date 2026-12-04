// T42.6: the chosen preset is URL state (?view=insights&period=today|week|month|last-month), and the range line says
// what the figures cover and what they are compared with.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from '../../lib/database.types'
import { addDays, formatDateLabel } from '../../lib/time'
import { fetchBookingsInRange, fetchEarnings, fetchSchedule, type ScheduleData } from './api'
import { fetchPlatformFee } from '../booking/api'
import { EarningsSection } from './EarningsSection'
import { rangeDays } from './earnings'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEarnings: vi.fn(),
  fetchBookingsForExport: vi.fn(),
  fetchPaymentsForExport: vi.fn(),
  fetchBookingsInRange: vi.fn(),
  fetchSchedule: vi.fn(),
}))
vi.mock('../booking/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchPlatformFee: vi.fn() }))

// Sunday 2026-10-25.
const TODAY = '2026-10-25'

const result = (from: string, to: string): Json => {
  const days = rangeDays({ from, to })
  return {
    from, to, timezone: 'Asia/Manila',
    collected: { total: 1500, count: 3, by_method: [{ method: 'cash', amount: 1500, count: 3 }] },
    previous: { from: addDays(from, -days), to: addDays(from, -1), total: 1000, count: 2, by_method: [] },
    refunds_due: { count: 0, total: 0 },
    daily: Array.from({ length: days }, (_, i) => ({ date: addDays(from, i), collected: 100, sold_hours: 1 })),
    courts: [{ court_id: 'A', name: 'Badminton 1', sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
    sports: [{ sport: 'badminton', open_hours: 16, blackout_hours: 0, sold_hours: 4, open_play_hours: 2 }],
    coming_up: { count: 0, value: 0 },
    split: { total_revenue: 1500, plotline_fees: 20, owner_earnings: 1480, previous: { total_revenue: 1000, plotline_fees: 10, owner_earnings: 990 } },
  }
}

const EMPTY_SCHEDULE: ScheduleData = { venue_id: 'v', schedule_revision: 1, venue_periods: [], courts: [] }

beforeAll(async () => {
  await import('../../components/Calendar')
})

beforeEach(() => {
  vi.mocked(fetchEarnings).mockReset().mockImplementation(async (from: string, to: string) => result(from, to))
  vi.mocked(fetchBookingsInRange).mockReset().mockResolvedValue([])
  vi.mocked(fetchSchedule).mockReset().mockResolvedValue(EMPTY_SCHEDULE)
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(10)
})

function Probe() {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}
const params = () => new URLSearchParams(screen.getByTestId('location').textContent ?? '')

function renderSection(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin${search}`]}>
        <EarningsSection today={TODAY} timeZone="Asia/Manila" currency="PHP" />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')
const l = (date: string) => formatDateLabel(date, 'Asia/Manila')
const region = () => screen.getByRole('region', { name: 'Earnings' })

describe('EarningsSection period in the URL (T42.6)', () => {
  it('opens on This month when there is no period', async () => {
    renderSection('?view=insights')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(pressed('This month')).toBe('true')
    expect(fetchEarnings).toHaveBeenCalledWith('2026-10-01', TODAY)
  })

  it.each([
    ['today', 'Today', TODAY, TODAY],
    ['week', 'This week', '2026-10-19', TODAY],
    ['month', 'This month', '2026-10-01', TODAY],
    ['last-month', 'Last month', '2026-09-01', '2026-09-30'],
  ])('?period=%s opens %s and asks for %s to %s', async (period, button, from, to) => {
    renderSection(`?view=insights&period=${period}`)
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(pressed(button)).toBe('true')
    for (const other of ['Today', 'This week', 'This month', 'Last month', 'Custom range'].filter((b) => b !== button)) {
      expect(pressed(other), other).toBe('false')
    }
    expect(fetchEarnings).toHaveBeenCalledWith(from, to)
  })

  it.each(['bogus', 'custom', 'WEEK', ''])('an unknown period "%s" opens This month', async (period) => {
    renderSection(`?view=insights&period=${period}`)
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(pressed('This month')).toBe('true')
  })

  it('choosing a preset sets period and keeps view', async () => {
    const user = userEvent.setup()
    renderSection('?view=insights')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    await user.click(screen.getByRole('button', { name: 'This week' }))
    expect(params().get('period')).toBe('week')
    expect(params().get('view')).toBe('insights')
    expect(pressed('This week')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Last month' }))
    expect(params().get('period')).toBe('last-month')
    expect(params().get('view')).toBe('insights')
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(params().get('period')).toBe('today')
    await user.click(screen.getByRole('button', { name: 'This month' }))
    expect(params().get('period')).toBe('month')
    expect(params().get('view')).toBe('insights')
  })

  it('a custom range is not put in the URL: choosing it removes period and keeps view', async () => {
    const user = userEvent.setup()
    renderSection('?view=insights&period=week')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    expect(params().has('period')).toBe(false)
    expect(params().get('view')).toBe('insights')
    expect(pressed('Custom range')).toBe('true')
    expect(screen.getByRole('group', { name: 'From' })).toBeInTheDocument()
    // Choosing a preset after it puts period back.
    await user.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: 'Today' }))
    expect(params().get('period')).toBe('today')
    expect(pressed('Custom range')).toBe('false')
  })
})

describe('EarningsSection range line (T42.6)', () => {
  it('This month: the 1st to today, "month to date", and the days it is compared with', async () => {
    renderSection('?view=insights&period=month')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(region()).toHaveTextContent(`${l('2026-10-01')} – ${l(TODAY)}, month to date · compared with ${l('2026-09-01')} – ${l('2026-09-25')}`)
  })

  it('This week: "week to date", compared with the same days of the week before', async () => {
    renderSection('?view=insights&period=week')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(region()).toHaveTextContent(`${l('2026-10-19')} – ${l(TODAY)}, week to date · compared with ${l('2026-10-12')} – ${l('2026-10-18')}`)
  })

  it('Last month: the whole month, no "to date", compared with the month before', async () => {
    renderSection('?view=insights&period=last-month')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(region()).toHaveTextContent(`${l('2026-09-01')} – ${l('2026-09-30')}`)
    expect(region()).toHaveTextContent(`compared with ${l('2026-08-01')} – ${l('2026-08-31')}`)
    expect(region()).not.toHaveTextContent(/to date/)
  })

  it('Today and a custom range have no "to date"', async () => {
    const user = userEvent.setup()
    renderSection('?view=insights&period=today')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(region()).not.toHaveTextContent(/to date/)
    await user.click(screen.getByRole('button', { name: 'Custom range' }))
    await waitFor(() => expect(fetchEarnings).toHaveBeenCalledWith('2026-09-26', TODAY))
    await screen.findByRole('list', { name: 'Earnings receipt' })
    expect(region()).not.toHaveTextContent(/to date/)
  })

  it('changes with the preset', async () => {
    const user = userEvent.setup()
    renderSection('?view=insights&period=month')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    await user.click(screen.getByRole('button', { name: 'This week' }))
    await waitFor(() => expect(region()).toHaveTextContent('week to date'))
    expect(region()).not.toHaveTextContent('month to date')
  })

  it('names the comparison in the change line: last month, last week, the month before, yesterday', async () => {
    const user = userEvent.setup()
    renderSection('?view=insights&period=month')
    await screen.findByRole('list', { name: 'Earnings receipt' })
    const against = (s: string) => waitFor(() => expect(region().querySelector('.change-line')).toHaveTextContent(s))
    await against('last month')
    await user.click(screen.getByRole('button', { name: 'This week' }))
    await against('last week')
    await user.click(screen.getByRole('button', { name: 'Last month' }))
    await against('the month before')
    await user.click(screen.getByRole('button', { name: 'Today' }))
    await against('yesterday')
  })
})
