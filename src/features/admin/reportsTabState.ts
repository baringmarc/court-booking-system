import { useSearchParams } from 'react-router-dom'

// The Reports page's tabs (T48.1). The open tab is URL state (`?tab=`), so reload and Back keep it; Statement is the
// default, so `/admin/statement` and the invoice email's `?invoice=` link still open it.
export const REPORTS_TABS = [
  { id: 'statement', label: 'Statement' },
  { id: 'daily', label: 'Daily bookings' },
] as const
export type ReportsTab = (typeof REPORTS_TABS)[number]['id']

export const reportsTabId = (tab: ReportsTab) => `reports-tab-${tab}`
export const reportsPanelId = (tab: ReportsTab) => `reports-panel-${tab}`

/**
 * The open tab from the URL (unknown or missing: Statement) and a setter that pushes a history entry and keeps the
 * other params (the Statement's `month`, `q`, `page`, the Daily bookings `date`). Callers skip a tab that is already
 * open (ReportsTabList), as Schedule's do.
 */
export function useReportsTab(): [ReportsTab, (tab: ReportsTab) => void] {
  const [params, setParams] = useSearchParams()
  const value = params.get('tab')
  const tab = REPORTS_TABS.find((t) => t.id === value)?.id ?? 'statement'
  const setTab = (next: ReportsTab) => {
    setParams((prev) => {
      const copy = new URLSearchParams(prev)
      copy.set('tab', next)
      return copy
    })
  }
  return [tab, setTab]
}
