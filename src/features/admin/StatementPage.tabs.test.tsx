// T48.1: Reports has two tabs, Statement (default, content unchanged) and Daily bookings (`?tab=daily`), with the
// Schedule page's keyboard behavior and URL state.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentVenue } from '../../lib/currentVenue'
import { fetchDailyBookings, fetchStatementCharges, fetchStatementInvoices, fetchStatementSummary, type StatementSummary } from './api'
import { REPORTS_TABS, reportsPanelId, reportsTabId } from './reportsTabState'
import { StatementPage } from './StatementPage'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchStatementSummary: vi.fn(),
  fetchStatementCharges: vi.fn(),
  fetchStatementInvoices: vi.fn(),
  fetchDailyBookings: vi.fn(),
}))
vi.mock('../catalog/hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useVenueSettings: () => ({ data: { timezone: 'Asia/Manila', currency: 'PHP' }, isPending: false, isError: false, error: null, refetch: vi.fn() }),
}))

const summary: StatementSummary = {
  month: '2026-12-01', fee_count: 0, fee_total: 0, adjustment_total: 0, total: 0, by_method: [],
  accrual: { fee_count: 0, fee_total: 0, adjustment_total: 0, total: 0 },
  amount_due: { total: 0, count: 0, invoices: [] },
}

function Where() {
  const loc = useLocation()
  return <output data-testid="where">{loc.pathname + loc.search}</output>
}
function renderPage(url = '/admin/reports') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><StatementPage /><Where /></MemoryRouter></QueryClientProvider>)
}
const params = () => new URL(screen.getByTestId('where').textContent ?? '', 'http://x').searchParams
const tab = (name: string) => screen.getByRole('tab', { name })

describe('Reports tabs (T48.1)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T04:00:00Z') })
    setCurrentVenue({ id: 'venue-a', slug: 'a-venue', status: 'active' })
    vi.mocked(fetchStatementSummary).mockReset().mockResolvedValue(summary)
    vi.mocked(fetchStatementCharges).mockReset().mockResolvedValue({ total: 0, rows: [] })
    vi.mocked(fetchStatementInvoices).mockReset().mockResolvedValue({ total: 0, rows: [] })
    vi.mocked(fetchDailyBookings).mockReset().mockResolvedValue([])
  })
  afterEach(() => { vi.useRealTimers() })

  it('lists the tabs in order: Statement, Daily bookings', () => {
    expect(REPORTS_TABS.map((t) => [t.id, t.label])).toEqual([['statement', 'Statement'], ['daily', 'Daily bookings']])
  })

  it('heads the page "Reports" over a tab list named "Reports sections"', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Statement' })).not.toBeInTheDocument()
    const list = screen.getByRole('tablist', { name: 'Reports sections' })
    expect(list).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Statement', 'Daily bookings'])
  })

  it('opens on Statement by default, with its content, and keeps the Daily panel hidden', async () => {
    renderPage()
    expect(tab('Statement')).toHaveAttribute('aria-selected', 'true')
    expect(tab('Daily bookings')).toHaveAttribute('aria-selected', 'false')
    expect(await screen.findByRole('region', { name: /amount due/i })).toBeVisible()
    expect(screen.getAllByRole('tabpanel', { hidden: true })).toHaveLength(2)
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    expect(screen.queryByLabelText('Day', { exact: true })).not.toBeInTheDocument()
  })

  it('wires each tab to its panel', () => {
    renderPage()
    for (const t of REPORTS_TABS) {
      expect(screen.getByRole('tab', { name: t.label })).toHaveAttribute('id', reportsTabId(t.id))
      expect(screen.getByRole('tab', { name: t.label })).toHaveAttribute('aria-controls', reportsPanelId(t.id))
      expect(document.getElementById(reportsPanelId(t.id))).toHaveAttribute('role', 'tabpanel')
    }
  })

  it('?tab=daily opens Daily bookings on today and hides the Statement content', async () => {
    renderPage('/admin/reports?tab=daily')
    expect(tab('Daily bookings')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByLabelText('Day', { exact: true })).toBeVisible()
    expect((screen.getByLabelText('Day', { exact: true }) as HTMLInputElement).value).toBe('2026-12-11')
    expect(screen.queryByRole('region', { name: /amount due/i })).not.toBeInTheDocument()
  })

  it('an unknown tab value reads as Statement', () => {
    renderPage('/admin/reports?tab=nope')
    expect(tab('Statement')).toHaveAttribute('aria-selected', 'true')
  })

  it('an emailed ?invoice= link opens the Statement tab', () => {
    renderPage('/admin/reports?invoice=i3')
    expect(tab('Statement')).toHaveAttribute('aria-selected', 'true')
  })

  it('clicking Daily bookings sets tab=daily and keeps the Statement\'s own params', async () => {
    const user = userEvent.setup()
    renderPage('/admin/reports?month=2026-09-01')
    await user.click(tab('Daily bookings'))
    expect(params().get('tab')).toBe('daily')
    expect(params().get('month')).toBe('2026-09-01')
    expect(tab('Daily bookings')).toHaveAttribute('aria-selected', 'true')
  })

  it('ArrowRight and ArrowLeft move focus and select, wrapping around', async () => {
    const user = userEvent.setup()
    renderPage()
    tab('Statement').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('Daily bookings')).toHaveFocus()
    expect(tab('Daily bookings')).toHaveAttribute('aria-selected', 'true')
    expect(params().get('tab')).toBe('daily')
    await user.keyboard('{ArrowRight}')
    expect(tab('Statement')).toHaveFocus()
    expect(tab('Statement')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowLeft}')
    expect(tab('Daily bookings')).toHaveFocus()
    expect(tab('Daily bookings')).toHaveAttribute('aria-selected', 'true')
  })

  it('End goes to the last tab and Home to the first', async () => {
    const user = userEvent.setup()
    renderPage()
    tab('Statement').focus()
    await user.keyboard('{End}')
    expect(tab('Daily bookings')).toHaveAttribute('aria-selected', 'true')
    expect(tab('Daily bookings')).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab('Statement')).toHaveAttribute('aria-selected', 'true')
    expect(tab('Statement')).toHaveFocus()
  })

  it('only the selected tab is in the tab order', () => {
    renderPage()
    expect(tab('Statement')).toHaveAttribute('tabindex', '0')
    expect(tab('Daily bookings')).toHaveAttribute('tabindex', '-1')
  })
})
