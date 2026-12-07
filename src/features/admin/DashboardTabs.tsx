import { useRef, type KeyboardEvent } from 'react'
import { DASHBOARD_VIEWS, panelId, tabId, type DashboardView } from './dashboardTabState'

/** Tabs with automatic activation: arrows (wrapping), Home and End move focus and select, as ScheduleTabList does. */
/**
 * T42.1: `attentionCount` (Needs attention's total) shows as a badge on the Today tab from 1, and names the tab
 * "Today, N need attention".
 */
export function DashboardTabList({ view, onView, attentionCount }: { view: DashboardView; onView: (view: DashboardView) => void; attentionCount?: number | null }) {
  const count = attentionCount ?? 0
  const refs = useRef<Partial<Record<DashboardView, HTMLButtonElement | null>>>({})
  function handleKeyDown(e: KeyboardEvent) {
    // From the focused tab, not `view`: the router commits in a transition, so quick key presses can run first.
    const focused = DASHBOARD_VIEWS.findIndex((t) => refs.current[t.id] === e.target)
    const at = focused >= 0 ? focused : DASHBOARD_VIEWS.findIndex((t) => t.id === view)
    const n = DASHBOARD_VIEWS.length
    const index = e.key === 'ArrowRight' ? (at + 1) % n : e.key === 'ArrowLeft' ? (at - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null
    if (index === null) return
    e.preventDefault()
    if (index === at) return
    const next = DASHBOARD_VIEWS[index].id
    onView(next)
    refs.current[next]?.focus()
  }
  return (
    <div className="tabs dashboard-tabs" role="tablist" aria-label="Dashboard sections" onKeyDown={handleKeyDown}>
      {DASHBOARD_VIEWS.map((t) => (
        <button key={t.id} ref={(el) => { refs.current[t.id] = el }} type="button" role="tab" id={tabId(t.id)}
          className="tab" aria-selected={t.id === view} aria-controls={panelId(t.id)} tabIndex={t.id === view ? 0 : -1}
          aria-label={t.id === 'today' && count > 0 ? `Today, ${count} ${count === 1 ? 'needs' : 'need'} attention` : undefined}
          onClick={() => { if (t.id !== view) onView(t.id) }}>
          {t.label}
          {t.id === 'today' && count > 0 && <span className="tab-badge" aria-hidden="true">{count}</span>}
        </button>
      ))}
    </div>
  )
}
