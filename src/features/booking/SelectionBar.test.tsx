// T57.3: the selection is a floating bar: the date and total hours, one item per chosen run (always listed, each with its
// own Remove), Clear, the total with the booking fee, and Continue. T19.3's promo line and T27.1's rule (never a guessed
// total) still hold. T47.3's "Show times" toggle is gone.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { formatDateLabel } from '../../lib/time'
import type { RunSummary, SelectionSummary } from './selection'
import { SelectionBar } from './SelectionBar'

const NAMES: Record<string, string> = { A: 'Badminton 1', B: 'Badminton 2' }
const DATE = formatDateLabel('2030-01-07', 'Asia/Manila')

// 2030-01-07 10:00-12:00 Manila (UTC+8).
const run10: RunSummary = { courtId: 'A', start: '2030-01-07T02:00:00.000Z', end: '2030-01-07T04:00:00.000Z', slots: 2, total: 1000, promoLabels: [] }
const oneRun = (overrides: Partial<RunSummary> = {}): SelectionSummary => {
  const run = { ...run10, ...overrides }
  return { runs: [run], courtCount: 1, total: run.total, promoLabels: run.promoLabels }
}
const base = oneRun()

// 2030-01-07 Manila: 3-4 PM = 07:00-08:00Z, 5-7 PM = 09:00-11:00Z, 8-9 PM = 12:00-13:00Z.
const r1: RunSummary = { courtId: 'A', start: '2030-01-07T07:00:00.000Z', end: '2030-01-07T08:00:00.000Z', slots: 1, total: 350, promoLabels: [] }
const r2: RunSummary = { courtId: 'B', start: '2030-01-07T09:00:00.000Z', end: '2030-01-07T11:00:00.000Z', slots: 2, total: 800, promoLabels: [] }
const r3: RunSummary = { courtId: 'A', start: '2030-01-07T12:00:00.000Z', end: '2030-01-07T13:00:00.000Z', slots: 1, total: 450, promoLabels: [] }
const multi = (runs: RunSummary[], courtCount: number): SelectionSummary => ({
  runs, courtCount, total: runs.reduce((sum, r) => sum + r.total, 0), promoLabels: [...new Set(runs.flatMap((r) => r.promoLabels))],
})

type Handlers = { onRemoveRun?: (run: RunSummary) => void; onClear?: () => void; onContinue?: () => void }

function renderBar(summary: SelectionSummary, fee: number | null = 0, handlers: Handlers = {}) {
  render(
    <SelectionBar summary={summary} courtName={(id) => NAMES[id] ?? id} date="2030-01-07" timeZone="Asia/Manila" currency="PHP" fee={fee}
      onRemoveRun={handlers.onRemoveRun ?? vi.fn()} onClear={handlers.onClear ?? vi.fn()} onContinue={handlers.onContinue ?? vi.fn()} />,
  )
  return screen.getByRole('region', { name: 'Your selection' })
}

const items = (region: HTMLElement) => within(within(region).getByRole('list', { name: 'Selected times' })).getAllByRole('listitem')

describe('SelectionBar date, hours and runs (T57.3)', () => {
  it('one run: the date, "2 hours", and a list with that run and its Remove', () => {
    const region = renderBar(base)
    expect(region).toHaveTextContent(DATE)
    expect(region).toHaveTextContent('2 hours')
    expect(items(region)).toHaveLength(1)
    expect(items(region)[0]).toHaveTextContent('Badminton 1')
    expect(items(region)[0]).toHaveTextContent('10 AM–12 PM')
    expect(within(region).getByRole('button', { name: 'Remove Badminton 1, 10 AM–12 PM' })).toBeInTheDocument()
  })

  it('says "1 hour" for a single hour, in the early morning (7 AM Manila is the day before in UTC)', () => {
    const region = renderBar(oneRun({ start: '2030-01-06T23:00:00.000Z', end: '2030-01-07T00:00:00.000Z', slots: 1, total: 350 }))
    expect(region).toHaveTextContent('7 AM–8 AM')
    expect(region).toHaveTextContent('1 hour')
    expect(region).not.toHaveTextContent('1 hours')
  })

  it('several runs: the total hours, and one item per run in order, without opening anything', () => {
    const region = renderBar(multi([r1, r2, r3], 2))
    expect(region).toHaveTextContent(DATE)
    expect(region).toHaveTextContent('4 hours')
    const rows = items(region)
    expect(rows).toHaveLength(3)
    for (const [i, court, range] of [[0, 'Badminton 1', '3 PM–4 PM'], [1, 'Badminton 2', '5 PM–7 PM'], [2, 'Badminton 1', '8 PM–9 PM']] as const) {
      expect(rows[i]).toHaveTextContent(court)
      expect(rows[i]).toHaveTextContent(range)
      expect(within(rows[i]).getByRole('button', { name: `Remove ${court}, ${range}` })).toBeInTheDocument()
    }
  })

  it('has no "Show times" toggle, no "2 times · 2 courts" line and no court-price breakdown', () => {
    const region = renderBar(multi([r1, r2], 2), 10)
    expect(within(region).queryByRole('button', { name: /(Show|Hide) times/ })).not.toBeInTheDocument()
    expect(region).not.toHaveTextContent(/\d times/)
    expect(region).not.toHaveTextContent(/\d courts?\b/)
    expect(region).not.toHaveTextContent('Court ₱')
    expect(region).not.toHaveTextContent('=')
  })

  it('Remove calls onRemoveRun with that run only', async () => {
    const onRemoveRun = vi.fn()
    const region = renderBar(multi([r1, r2], 2), 0, { onRemoveRun })
    await userEvent.click(within(region).getByRole('button', { name: 'Remove Badminton 2, 5 PM–7 PM' }))
    expect(onRemoveRun).toHaveBeenCalledTimes(1)
    expect(onRemoveRun).toHaveBeenCalledWith(r2)
  })

  it('Clear and Continue call their handlers, with one run or several', async () => {
    const onClear = vi.fn()
    const onContinue = vi.fn()
    const region = renderBar(multi([r1, r2], 2), 0, { onClear, onContinue })
    await userEvent.click(within(region).getByRole('button', { name: 'Clear' }))
    await userEvent.click(within(region).getByRole('button', { name: 'Continue' }))
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(onContinue).toHaveBeenCalledTimes(1)
  })
})

describe('SelectionBar total and booking fee (T57.3, T27.1)', () => {
  it('fee 10: ₱1,160 as the total with one "includes ₱10 booking fee"', () => {
    const region = renderBar(multi([r1, r2], 2), 10)
    expect(within(region).getByText('₱1,160')).toBeInTheDocument()
    expect(within(region).getByText('includes ₱10 booking fee')).toBeInTheDocument()
    expect(region.textContent?.match(/booking fee/g)).toHaveLength(1)
  })

  it('fee 0: the court total and nothing about a booking fee', () => {
    const region = renderBar(multi([r1, r2], 2), 0)
    expect(within(region).getByText('₱1,150')).toBeInTheDocument()
    expect(region).not.toHaveTextContent(/booking fee/i)
  })

  it('fee null (loading or failed): the court total plus "+ booking fee", never a guessed total', () => {
    const region = renderBar(multi([r1, r2], 2), null)
    expect(region).toHaveTextContent(/₱1,150\s*\+ booking fee/)
    expect(region).not.toHaveTextContent(/includes/)
    expect(region).not.toHaveTextContent('₱1,160')
    expect(region).not.toHaveTextContent(/₱10(?![\d,])/)
  })
})

describe('SelectionBar promo (T19.3)', () => {
  it('shows "Promo: <label>" inside the selection region when the hours have a promo', () => {
    const region = renderBar(oneRun({ total: 500, promoLabels: ['Happy hour'] }), 10)
    expect(within(region).getByText('Promo: Happy hour')).toBeInTheDocument()
    expect(within(region).getByText('₱510')).toBeInTheDocument()
  })

  it('shows one promo line over the labels of all runs, joined with a comma', () => {
    const region = renderBar(multi([{ ...r1, promoLabels: ['Happy hour'] }, { ...r2, promoLabels: ['Happy hour', 'Early bird'] }], 2))
    expect(within(region).getByText('Promo: Happy hour, Early bird')).toBeInTheDocument()
  })

  it('shows nothing about a promo when there is none', () => {
    expect(renderBar(base)).not.toHaveTextContent(/promo/i)
  })
})
