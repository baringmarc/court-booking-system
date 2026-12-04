// T42.1: the Today tab's attention badge.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ComponentType } from 'react'
import { DashboardTabList as Real } from './DashboardTabs'
import type { DashboardView } from './dashboardTabState'

// Typed with the new optional prop so the file compiles before the prop exists.
const DashboardTabList = Real as unknown as ComponentType<{ view: DashboardView; onView: (v: DashboardView) => void; attentionCount?: number | null }>

const noop = () => {}

describe('DashboardTabList attention badge', () => {
  it('3 needing attention: the Today tab shows 3 in a badge and its name says so', () => {
    render(<DashboardTabList view="today" onView={noop} attentionCount={3} />)
    const today = screen.getByRole('tab', { name: 'Today, 3 need attention' })
    expect(today).toHaveTextContent('3')
    expect(today.querySelector('span')).toHaveTextContent('3')
  })

  it('1 needing attention uses the singular "needs"', () => {
    render(<DashboardTabList view="today" onView={noop} attentionCount={1} />)
    expect(screen.getByRole('tab', { name: 'Today, 1 needs attention' })).toBeInTheDocument()
  })

  it.each([0, null, undefined])('%s: no badge and the name is plain "Today"', (count) => {
    render(<DashboardTabList view="today" onView={noop} attentionCount={count} />)
    const today = screen.getByRole('tab', { name: 'Today' })
    expect(today.textContent).toBe('Today')
    expect(today.querySelector('span')).toBeNull()
  })

  it('the Insights tab never gets a badge, whichever tab is open', () => {
    render(<DashboardTabList view="insights" onView={noop} attentionCount={4} />)
    const insights = screen.getByRole('tab', { name: 'Insights' })
    expect(insights.textContent).toBe('Insights')
    expect(screen.getByRole('tab', { name: 'Today, 4 need attention' })).toBeInTheDocument()
  })
})
