import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { addDays, todayInZone, zonedLocalToISO } from '../../lib/time'
import { useAvailability } from '../booking/hooks'
import { useUpcomingOpenPlay } from '../openPlay/hooks'
import { displayStatus } from '../booking/status'
import { useNow } from '../booking/useNow'
import type { Court, VenueSettings } from '../catalog/api'
import { useCourts, useStaffSchedule, useVenueSettings } from '../catalog/hooks'
import { operatingDayBookings, todayHoursLabel } from './dashboard'
import { useAdminBookings } from './hooks'
import { HeadlineNumbers } from './HeadlineNumbers'
import { DayView } from './DayView'
import { CourtCards } from './CourtCards'
import { NeedsAttention } from './NeedsAttention'
import { EarningsSection } from './EarningsSection'
import { SetupChecklist } from './SetupChecklist'
import { PostOpenSlotsDialog } from './PostOpenSlotsDialog'
import { useVenue } from '../venue/useVenue'
import { DashboardTabList } from './DashboardTabs'
import { dashboardPanelProps, useDashboardView, type DashboardView } from './dashboardTabState'

// Shown only where Plotline has turned walk-ins on for the venue (T18.4, venue_settings.walk_ins_enabled); the form
// stays in its own lazy chunk inside the admin bundle.
const WalkInSection = lazy(() => import('./WalkInSection').then((m) => ({ default: m.WalkInSection })))

export function DashboardPage() {
  const venue = useVenue()
  const settings = useVenueSettings()
  const courts = useCourts()
  const [view, setView] = useDashboardView()

  return (
    <section className="page">
      <div className="page-head">
        <h1>Dashboard</h1>
        <a className="btn btn-small btn-outline" href="/guides/venue-owner-manual.pdf" download>Download owner manual (PDF)</a>
      </div>
      {venue.status === 'draft' && <SetupChecklist />}
      {/* T40.1: Today and Insights. Only the open view renders, so Insights fetches nothing until it's opened. */}
      <DashboardTabList view={view} onView={setView} />
      <div {...dashboardPanelProps(view)}>
        {settings.isPending || courts.isPending ? (
          <PageLoader />
        ) : settings.isError ? (
          <ErrorMessage error={settings.error} onRetry={() => settings.refetch()} />
        ) : courts.isError ? (
          <ErrorMessage error={courts.error} onRetry={() => courts.refetch()} />
        ) : (
          <Dashboard settings={settings.data} courts={courts.data} view={view} />
        )}
      </div>
    </section>
  )
}

const ACTIVE = new Set(['pending_payment', 'payment_submitted', 'confirmed', 'completed'])

const DAY_CARDS = ['Collected so far today', 'Bookings today', 'Occupancy today', 'Collected this month']

function Dashboard({ settings, courts, view }: { settings: VenueSettings; courts: Court[]; view: DashboardView }) {
  const tz = settings.timezone
  const now = useNow(30_000)
  // "Today" is the operating day running now (T9.10), read from the effective schedule (get_staff_schedule, T32.2):
  // at 1 AM after a 6 AM–2 AM day, still yesterday's date. Until both days' periods arrive it isn't known.
  const localDate = todayInZone(tz, now)
  const yesterday = useStaffSchedule(addDays(localDate, -1))
  const current = useStaffSchedule(localDate)
  if (yesterday.isPending || current.isPending || yesterday.isError || current.isError) {
    const failed = yesterday.isError ? yesterday : current.isError ? current : null
    const retry = () => { if (yesterday.isError) yesterday.refetch(); if (current.isError) current.refetch() }
    if (view === 'insights') return failed ? <ErrorMessage error={failed.error} onRetry={retry} /> : <PageLoader />
    return (
      <div className="dash-cards">
        {DAY_CARDS.map((title) => (
          <section className="card" key={title}>
            <h2>{title}</h2>
            {failed ? <ErrorMessage error={failed.error} onRetry={retry} /> : <PageLoader />}
          </section>
        ))}
      </div>
    )
  }
  const yesterdayRunning = yesterday.data.some((p) => Date.parse(p.period_start) <= now.getTime() && now.getTime() < Date.parse(p.period_end))
  const today = yesterdayRunning ? addDays(localDate, -1) : localDate
  if (view === 'insights') return <EarningsSection today={today} timeZone={tz} currency={settings.currency} />
  return <DashboardDay settings={settings} courts={courts} now={now} today={today} />
}

function DashboardDay({ settings, courts, now, today }: { settings: VenueSettings; courts: Court[]; now: Date; today: string }) {
  const tz = settings.timezone
  // The public availability refuses a draft venue (venue_unavailable), so a draft's grid waits for publishing (T35.1).
  const draft = useVenue().status === 'draft'
  const currency = settings.currency
  // Earnings count money on today's calendar date (money is counted by day).
  const dayEnd = zonedLocalToISO(`${addDays(today, 1)}T00:00`, tz)
  const staffHours = useStaffSchedule(today)
  const pastMidnight = (staffHours.data ?? []).some((p) => Date.parse(p.period_end) > Date.parse(dayEnd))

  const schedule = useAdminBookings({ status: 'all', source: 'all', date: today, q: '', sort: null }, tz)
  // An overnight day also has bookings on the next calendar date.
  const scheduleNext = useAdminBookings({ status: 'all', source: 'all', date: addDays(today, 1), q: '', sort: null }, pastMidnight ? tz : undefined)
  const availability = useAvailability(today, { enabled: !draft })
  const openPlay = useUpcomingOpenPlay({ enabled: !!availability.data?.some((s) => s.status === 'open_play') })

  const schedulePending = schedule.isPending || staffHours.isPending || (pastMidnight && scheduleNext.isPending)
  const scheduleError = schedule.error ?? staffHours.error ?? (pastMidnight ? scheduleNext.error : null)
  const retrySchedule = () => { schedule.refetch(); staffHours.refetch(); if (pastMidnight) scheduleNext.refetch() }
  // The operating day's bookings, each once (one crossing midnight is in both lists), within its open hours.
  const overnightEnd = Math.max(Date.parse(dayEnd), ...(staffHours.data ?? []).map((p) => Date.parse(p.period_end)))
  const todays = operatingDayBookings(
    [schedule.data?.bookings ?? [], pastMidnight ? (scheduleNext.data?.bookings ?? []).filter((b) => Date.parse(b.slot_start) < overnightEnd) : []], null,
  ).filter((b) => ACTIVE.has(displayStatus(b, now)))
  const [posting, setPosting] = useState(false)
  const sessionTitle = (id: string) => openPlay.data?.find((s) => s.id === id)?.title
  const gridReady = !draft && courts.length > 0 && !availability.isPending && !availability.isError && !schedulePending && !scheduleError

  return (
    <div className="stack">
      {/* T40.4: the headline numbers (the old summary cards' proofs and refunds are in Needs attention, T40.3). */}
      <HeadlineNumbers today={today} now={now} timeZone={tz} currency={currency}
        todays={schedulePending || scheduleError ? null : todays} todaysError={scheduleError} onRetry={retrySchedule} />

      {settings.walk_ins_enabled && (
        <Suspense fallback={<PageLoader />}>
          <WalkInSection today={today} courts={courts} now={now} timeZone={tz} currency={currency} periods={staffHours.data ?? []} />
        </Suspense>
      )}

      <section className="card stack" aria-labelledby="day-view-heading">
        <div className="page-head">
          <h2 id="day-view-heading">Today's courts</h2>
          {/* T31.1b: the day's open slots as a picture and caption for Facebook, once the grid it mirrors has loaded. */}
          {gridReady && (
            <button type="button" className="btn btn-small" onClick={() => setPosting(true)}>Post open slots</button>
          )}
        </div>
        {courts.length === 0 ? (
          <div>
            <p className="muted">No courts yet.</p>
            <Link to="/admin/courts/new" className="btn btn-small">Add court</Link>
          </div>
        ) : draft ? (
          <p className="muted">Players can book once you publish your venue. Your courts and their free times show here then.</p>
        ) : availability.isPending || schedulePending ? <PageLoader /> : availability.isError ? (
          <ErrorMessage error={availability.error} onRetry={() => availability.refetch()} />
        ) : scheduleError ? (
          <ErrorMessage error={scheduleError} onRetry={retrySchedule} />
        ) : (
          <>
            {/* T40.3: a live card per court above the timeline, and Needs attention beside it (above it on a phone). */}
            <CourtCards courts={courts} slots={availability.data} bookings={todays} now={now} timeZone={tz} sessionTitle={sessionTitle} />
            <div className="today-layout">
              <NeedsAttention bookings={todays} now={now} timeZone={tz} currency={currency} today={today} />
              <div className="today-timeline stack">
                {/* T40.2: the timeline carries the day's bookings (the separate Today's schedule list is gone). */}
                <DayView date={today} courts={courts} slots={availability.data} bookings={todays} timeZone={tz} now={now} sessionTitle={sessionTitle} />
                {todays.length === 0 && <p className="muted">No bookings today. {todayHoursLabel(staffHours.data ?? [], tz, today)}</p>}
              </div>
            </div>
          </>
        )}
        {posting && <PostOpenSlotsDialog settings={settings} courts={courts} today={today} onClose={() => setPosting(false)} />}
      </section>
    </div>
  )
}
