import { useId, useMemo, useState } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { useAvailability } from '../booking/hooks'
import type { Slot } from '../booking/selection'
import type { Court, StaffSchedulePeriod } from '../catalog/api'
import { useCreateWalkIn } from './hooks'
import { WalkInForm } from './WalkInForm'

type Props = {
  /** T42.1: opened and closed by the page head's "+ Walk-in" button (DashboardPage). */
  open: boolean
  onClose: () => void
  today: string; courts: Court[]; now: Date; timeZone: string; currency: string; periods: StaffSchedulePeriod[]
}

/**
 * The dashboard's walk-in card, under the page head while open. Only loaded when the venue has walk-ins on
 * (DashboardPage, T18.4). It stays mounted, so the last walk-in's confirmation line outlives closing the form.
 */
export function WalkInSection({ open, onClose, today, courts, now, timeZone, currency, periods }: Props) {
  // The last walk-in's lead reference and its court count (T49.2: "…: 2 courts.").
  const [lastWalkIn, setLastWalkIn] = useState<{ referenceCode: string; courts: number } | null>(null)
  const headingId = useId()
  if (!open && !lastWalkIn) return null
  return (
    <section className="card stack" aria-labelledby={headingId}>
      <div className="page-head">
        <h2 id={headingId}>Walk-in</h2>
        {open && <button type="button" className="btn btn-small btn-outline" onClick={onClose}>Close</button>}
      </div>
      {lastWalkIn && <div className="alert alert-info" role="status"><p>{`Walk-in ${lastWalkIn.referenceCode} recorded and confirmed${lastWalkIn.courts > 1 ? `: ${lastWalkIn.courts} courts` : ''}.`}</p></div>}
      {open && (
        <WalkInPanel today={today} courts={courts} now={now} timeZone={timeZone} currency={currency} periods={periods}
          onRecorded={(recorded) => { setLastWalkIn(recorded); onClose() }} />
      )}
    </section>
  )
}

type WalkInPanelProps = {
  today: string
  courts: Court[]
  now: Date
  timeZone: string
  currency: string
  periods: StaffSchedulePeriod[]
  onRecorded: (recorded: { referenceCode: string; courts: number }) => void
}

function WalkInPanel({ today, courts, now, timeZone, currency, periods, onRecorded }: WalkInPanelProps) {
  const availability = useAvailability(today)
  const create = useCreateWalkIn()
  const slotsByCourt = useMemo(() => {
    const map = new Map<string, Slot[]>()
    for (const s of availability.data ?? []) {
      const period = periods.find((p) => p.court_id === s.court_id && Date.parse(p.period_start) <= Date.parse(s.slot_start) && Date.parse(s.slot_end) <= Date.parse(p.period_end))
      if (period) map.set(s.court_id, [...(map.get(s.court_id) ?? []), { ...s, period_end: period.period_end }])
    }
    return map
  }, [availability.data, periods])

  if (availability.isPending) return <PageLoader />
  if (availability.isError) return <ErrorMessage error={availability.error} onRetry={() => availability.refetch()} />
  if (courts.length === 0 || availability.data.length === 0) return <p className="muted">The venue is closed today.</p>
  return (
    <WalkInForm courts={courts} slotsByCourt={slotsByCourt} now={now} timeZone={timeZone} currency={currency} date={today}
      pending={create.isPending} error={create.isError ? create.error : null}
      onSubmit={(input) => create.mutate(input, { onSuccess: (r) => onRecorded({ referenceCode: r.referenceCode, courts: r.courts ?? 1 }) })} />
  )
}
