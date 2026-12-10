import { useRef, type KeyboardEvent } from 'react'
import { REPORTS_TABS, reportsPanelId, reportsTabId, type ReportsTab } from './reportsTabState'

/** Reports' tabs (T48.1), as Schedule's: automatic activation; arrows (wrapping), Home and End move focus and select. */
export function ReportsTabList({ tab, onTab }: { tab: ReportsTab; onTab: (tab: ReportsTab) => void }) {
  const refs = useRef<Partial<Record<ReportsTab, HTMLButtonElement | null>>>({})
  function handleKeyDown(e: KeyboardEvent) {
    // From the focused tab, not `tab`: the router commits a tab change in a transition.
    const focused = REPORTS_TABS.findIndex((t) => refs.current[t.id] === e.target)
    const at = focused >= 0 ? focused : REPORTS_TABS.findIndex((t) => t.id === tab)
    const n = REPORTS_TABS.length
    const index = e.key === 'ArrowRight' ? (at + 1) % n : e.key === 'ArrowLeft' ? (at - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null
    if (index === null) return
    e.preventDefault()
    if (index === at) return
    const next = REPORTS_TABS[index].id
    onTab(next)
    refs.current[next]?.focus()
  }
  return (
    <div className="tabs" role="tablist" aria-label="Reports sections" onKeyDown={handleKeyDown}>
      {REPORTS_TABS.map((t) => (
        <button key={t.id} ref={(el) => { refs.current[t.id] = el }} type="button" role="tab" id={reportsTabId(t.id)}
          className="tab" aria-selected={t.id === tab} aria-controls={reportsPanelId(t.id)} tabIndex={t.id === tab ? 0 : -1}
          onClick={() => { if (t.id !== tab) onTab(t.id) }}>
          {t.label}
        </button>
      ))}
    </div>
  )
}
