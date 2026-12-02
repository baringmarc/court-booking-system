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

  it('has one focusable element per day, named with the day, money, hours and the previous day', () => {
    const { container } = view()
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(3)
    const first = screen.getByRole('img', { name: NAME_1 })
    expect(first).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('img', { name: 'Tue, Oct 20: ₱0 collected, 0 h booked; Tue, Oct 13: ₱100' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('img', { name: NAME_3 })).toHaveAttribute('tabindex', '0')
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
    await user.tab()
    await user.tab()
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
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(2)
  })

  it('does not show the zero-state text when something was collected', () => {
    view()
    expect(screen.queryByText('No payments in this period yet.')).toBeNull()
  })
})
