import { ErrorMessage } from '../../components/ErrorMessage'
import { summarizeSchedule } from './hours'
import { useCourts, usePublicSchedule, useVenueSettings } from './hooks'

/** The week's hours in a few lines, for the "Opening hours" panel in Good to know (T57.3; under the home hero before). */
export function OpeningHours() {
  const settings = useVenueSettings()
  const courts = useCourts()
  const hours = usePublicSchedule()

  if (hours.isError) return <ErrorMessage error={hours.error} onRetry={() => hours.refetch()} />
  if (hours.data?.length === 0) return <p className="muted">No upcoming court hours.</p>
  // The summary names courts whose hours differ, so it needs them too.
  if (courts.isError) return <ErrorMessage error={courts.error} onRetry={() => courts.refetch()} />
  if (!hours.data || !courts.data) return <p className="muted">Loading court hours…</p>
  return (
    <ul className="hours-summary" aria-label="Upcoming court hours">
      {summarizeSchedule(hours.data, courts.data, settings.data?.timezone ?? 'Asia/Manila').map((line) => <li key={line}>{line}</li>)}
    </ul>
  )
}
