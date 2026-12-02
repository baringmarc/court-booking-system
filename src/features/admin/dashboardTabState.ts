import { useSearchParams } from 'react-router-dom'

// The dashboard's views (T40.1). The open view is URL state (`?view=insights`; none = Today), so a link or reload keeps it.
export const DASHBOARD_VIEWS = [
  { id: 'today', label: 'Today' },
  { id: 'insights', label: 'Insights' },
] as const
export type DashboardView = (typeof DASHBOARD_VIEWS)[number]['id']

export const tabId = (view: DashboardView) => `dashboard-tab-${view}`
export const panelId = (view: DashboardView) => `dashboard-panel-${view}`

/** The open view from the URL (unknown or missing: Today) and a setter that pushes a history entry. */
export function useDashboardView(): [DashboardView, (view: DashboardView) => void] {
  const [params, setParams] = useSearchParams()
  const view: DashboardView = params.get('view') === 'insights' ? 'insights' : 'today'
  const setView = (next: DashboardView) => {
    const copy = new URLSearchParams(params)
    if (next === 'today') copy.delete('view')
    else copy.set('view', next)
    setParams(copy)
  }
  return [view, setView]
}

/** Props for a view's panel, named by its tab. Callers render only the open panel's content. */
export const dashboardPanelProps = (view: DashboardView) => ({
  id: panelId(view),
  role: 'tabpanel',
  'aria-labelledby': tabId(view),
})
