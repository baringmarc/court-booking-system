import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { formatMoney } from '../../lib/format'
import { RevenueChart } from './RevenueChart'
import { revenueChartPoints } from './earnings'

const money = (n: number) => formatMoney(n, 'PHP')
const day = (date: string, collected: number, soldHours = 0) => ({ date, collected, soldHours })

const CURRENT = [day('2026-10-19', 400, 2), day('2026-10-20', 0, 0), day('2026-10-21', 250, 1.5)]
const PREVIOUS = [day('2026-10-12', 300), day('2026-10-13', 100), day('2026-10-14', 0)]

function view(current = CURRENT, previous: typeof PREVIOUS | null = PREVIOUS) {
  return render(<RevenueChart points={revenueChartPoints(current, previous ?? undefined)} money={money} timeZone="Asia/Manila" />)
}

const NAME_1 = 'Mon, Oct 19: ₱400 collected, 2 h booked; Mon, Oct 12: ₱300'
const NAME_3 = 'Wed, Oct 21: ₱250 collected, 1.5 h booked; Wed, Oct 14: ₱0'

describe('RevenueChart (T40.5)', () => {
  it('draws a solid line for the period and a dashed line (chart-previous) for the one before', () => {
    const { container } = view()
    const svg = container.querySelector('svg')!
    expect(svg).not.toBeNull()
    expect(svg.querySelector('.chart-previous')).not.toBeNull()
    const lines = [...svg.querySelectorAll('polyline, path')]
    expect(lines.some((l) => !l.classList.contains('chart-previous') && !l.closest('.chart-previous'))).toBe(true)
  })

  it('draws no dashed line when no day has a previous value', () => {
    const { container } = view(CURRENT, null)
    expect(container.querySelector('.chart-previous')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('has one element per day, named with the day, money, hours and the previous day, one tab stop in all (T42.7)', () => {
    const { container } = view()
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    const first = screen.getByRole('img', { name: NAME_1 })
    expect(first).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('img', { name: 'Tue, Oct 20: ₱0 collected, 0 h booked; Tue, Oct 13: ₱100' })).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('img', { name: NAME_3 })).toHaveAttribute('tabindex', '-1')
  })

  it('leaves the previous part out of the name when there is no previous period', () => {
    view(CURRENT, null)
    expect(screen.getByRole('img', { name: 'Mon, Oct 19: ₱400 collected, 2 h booked' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Wed, Oct 21: ₱250 collected, 1.5 h booked' })).toBeInTheDocument()
  })

  it('leaves the previous part out for a day past the end of a shorter previous period', () => {
    view(CURRENT, [day('2026-10-12', 300)])
    expect(screen.getByRole('img', { name: NAME_1 })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Tue, Oct 20: ₱0 collected, 0 h booked' })).toBeInTheDocument()
  })

  it('shows a tooltip with the same text on hover, and hides it on mouse leave', async () => {
    const user = userEvent.setup()
    view()
    expect(screen.queryByRole('tooltip')).toBeNull()
    await user.hover(screen.getByRole('img', { name: NAME_1 }))
    expect(screen.getByRole('tooltip')).toHaveTextContent(NAME_1)
    await user.unhover(screen.getByRole('img', { name: NAME_1 }))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('shows the tooltip on keyboard focus and hides it on blur', async () => {
    const user = userEvent.setup()
    view()
    await user.tab()
    expect(screen.getByRole('img', { name: NAME_1 })).toHaveFocus()
    expect(screen.getByRole('tooltip')).toHaveTextContent(NAME_1)
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(screen.getByRole('img', { name: NAME_3 })).toHaveFocus()
    expect(screen.getByRole('tooltip')).toHaveTextContent(NAME_3)
    act(() => { (document.activeElement as HTMLElement).blur() })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('zero state: still draws the chart and says no payments came in', () => {
    const zeros = [day('2026-10-19', 0), day('2026-10-20', 0)]
    const { container } = view(zeros, [day('2026-10-12', 0), day('2026-10-13', 0)])
    expect(screen.getByText('No payments in this period yet.')).toBeVisible()
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    expect(container.querySelectorAll('.chart-day')).toHaveLength(2)
  })

  it('does not show the zero-state text when something was collected', () => {
    view()
    expect(screen.queryByText('No payments in this period yet.')).toBeNull()
  })
})

// T42.6: for This week and This month the axis runs to the period's end; the line stops at today.
describe('RevenueChart to come (T42.6)', () => {
  // Mon Oct 26 to Wed Oct 28 are real; Thu Oct 29 to Sun Nov 1 are to come.
  const REAL = [day('2026-10-26', 400, 2), day('2026-10-27', 150, 1), day('2026-10-28', 250, 1.5)]
  const BEFORE = [day('2026-10-19', 300), day('2026-10-20', 100), day('2026-10-21', 50)]

  function week(axisEnd: string | undefined = '2026-11-01') {
    return render(<RevenueChart points={revenueChartPoints(REAL, BEFORE, axisEnd)} money={money} timeZone="Asia/Manila" />)
  }

  it('shades the days after today as one region with the visible text "To come"', () => {
    week()
    const labels = screen.getAllByText('To come')
    expect(labels).toHaveLength(1)
    expect(labels[0]).toBeVisible()
  })

  it('shows no "To come" when the period ends today', () => {
    week('2026-10-28')
    expect(screen.queryByText('To come')).toBeNull()
  })

  it('stops the current line at the last real day and marks it with a circle (chart-today-marker)', () => {
    const { container } = week()
    const marker = container.querySelector('circle.chart-today-marker')
    expect(marker).not.toBeNull()
    expect(container.querySelectorAll('.chart-today-marker')).toHaveLength(1)
    const current = container.querySelector('.chart-current')!.getAttribute('points')!.trim().split(/\s+/)
    expect(current, 'one point per real day, none for the days to come').toHaveLength(3)
  })

  it('names each to-come day "<date>: to come", with no money', () => {
    week()
    expect(screen.getByRole('img', { name: 'Thu, Oct 29: to come' })).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('img', { name: 'Fri, Oct 30: to come' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Sat, Oct 31: to come' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Sun, Nov 1: to come' })).toBeInTheDocument()
  })

  it('names the real days as before, with the same day of the period before', () => {
    week()
    expect(screen.getByRole('img', { name: 'Mon, Oct 26: ₱400 collected, 2 h booked; Mon, Oct 19: ₱300' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Wed, Oct 28: ₱250 collected, 1.5 h booked; Wed, Oct 21: ₱50' })).toBeInTheDocument()
  })

  it('shows the tooltip for a to-come day on hover', async () => {
    const user = userEvent.setup()
    week()
    await user.hover(screen.getByRole('img', { name: 'Fri, Oct 30: to come' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Fri, Oct 30: to come')
  })

  it('the scale ignores the days to come', () => {
    week()
    expect(screen.getByText('₱400')).toBeInTheDocument() // the top of the scale: the best real day, not a to-come day
  })
})

// T42.7: one tab stop for the chart, arrows move between days.
describe('RevenueChart keyboard (T42.7)', () => {
  const days = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('.chart-day'))
  const stops = (c: HTMLElement) => days(c).map((d) => d.getAttribute('tabindex'))
  const WEEK = [day('2026-10-26', 400, 2), day('2026-10-27', 150, 1), day('2026-10-28', 250, 1.5)]

  function week() {
    return render(<RevenueChart points={revenueChartPoints(WEEK, undefined, '2026-11-01')} money={money} timeZone="Asia/Manila" />)
  }

  it('starts with the first day as the only tab stop', () => {
    const { container } = view()
    expect(stops(container)).toEqual(['0', '-1', '-1'])
  })

  it('Tab enters on the first day, a second Tab moves past the chart', async () => {
    const user = userEvent.setup()
    const { container } = view()
    const after = document.createElement('button')
    after.textContent = 'after'
    document.body.append(after)
    await user.tab()
    expect(days(container)[0]).toHaveFocus()
    await user.tab()
    expect(after).toHaveFocus()
    after.remove()
  })

  it('ArrowRight and ArrowLeft move focus and the tab stop, and the tip shows that day', async () => {
    const user = userEvent.setup()
    const { container } = view()
    await user.tab()
    await user.keyboard('{ArrowRight}')
    expect(days(container)[1]).toHaveFocus()
    expect(stops(container)).toEqual(['-1', '0', '-1'])
    expect(screen.getByRole('tooltip')).toHaveTextContent('Tue, Oct 20: ₱0 collected, 0 h booked; Tue, Oct 13: ₱100')
    await user.keyboard('{ArrowLeft}')
    expect(days(container)[0]).toHaveFocus()
    expect(stops(container)).toEqual(['0', '-1', '-1'])
    expect(screen.getByRole('tooltip')).toHaveTextContent(NAME_1)
  })

  it('clamps at both ends', async () => {
    const user = userEvent.setup()
    const { container } = view()
    await user.tab()
    await user.keyboard('{ArrowLeft}')
    expect(days(container)[0]).toHaveFocus()
    await user.keyboard('{End}{ArrowRight}')
    expect(days(container)[2]).toHaveFocus()
    expect(stops(container)).toEqual(['-1', '-1', '0'])
  })

  it('Home and End jump to the first and last day', async () => {
    const user = userEvent.setup()
    const { container } = view()
    await user.tab()
    await user.keyboard('{End}')
    expect(days(container)[2]).toHaveFocus()
    expect(screen.getByRole('tooltip')).toHaveTextContent(NAME_3)
    await user.keyboard('{Home}')
    expect(days(container)[0]).toHaveFocus()
    expect(stops(container)).toEqual(['0', '-1', '-1'])
  })

  it('days to come stay reachable by the arrows', async () => {
    const user = userEvent.setup()
    const { container } = week()
    expect(days(container)).toHaveLength(7)
    await user.tab()
    await user.keyboard('{End}')
    expect(screen.getByRole('img', { name: 'Sun, Nov 1: to come' })).toHaveFocus()
    expect(screen.getByRole('tooltip')).toHaveTextContent('Sun, Nov 1: to come')
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}')
    expect(screen.getByRole('img', { name: 'Wed, Oct 28: ₱250 collected, 1.5 h booked' })).toHaveFocus()
  })
})
