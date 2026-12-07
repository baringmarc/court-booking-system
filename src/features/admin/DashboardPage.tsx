import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatDayAndTime } from '../../lib/format'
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
import { NowAndNext } from './NowAndNext'
import { PHONE_QUERY, useMediaQuery } from '../../lib/useMediaQuery'
import { CourtCards } from './CourtCards'
import { NeedsAttention } from './NeedsAttention'
import { useAttention } from './useAttention'
import { useGlanceReads } from './useGlanceReads'
import { BlockError } from './BlockError'
import { EarningsSection } from './EarningsSection'
import { SetupChecklist } from './SetupChecklist'
import { PostOpenSlotsDialog } from './PostOpenSlotsDialog'
import { useVenue } from '../venue/useVenue'
import { DashboardTabList } from './DashboardTabs'
import { dashboardPanelProps, useDashboardView, type DashboardView } from './dashboardTabState'
import { useVenueAccess } from '../auth/useVenueAccess'

// Shown only where Plotline has turned walk-ins on for the venue (T18.4, venue_settings.walk_ins_enabled); the form
// stays in its own lazy chunk inside the admin bundle.
const WalkInSection = lazy(() => import('./WalkInSection').then((m) => ({ default: m.WalkInSection })))

export function DashboardPage() {
  const settings = useVenueSettings()
  const courts = useCourts()
  // T43.1: Insights is the owner's Earnings; staff see Today only, whatever the URL asks for.
  const { isOwner } = useVenueAccess()
  const [urlView, setView] = useDashboardView()
  const view: DashboardView = isOwner ? urlView : 'today'

  if (settings.data && courts.data) return <LoadedDashboard settings={settings.data} courts={courts.data} view={view} onView={setView} />
  return (
    <DashboardFrame view={view} onView={setView}>
      {settings.isError ? (
        <ErrorMessage error={settings.error} onRetry={() => settings.refetch()} />
      ) : courts.isError ? (
        <ErrorMessage error={courts.error} onRetry={() => courts.refetch()} />
      ) : (
        <PageLoader />
      )}
    </DashboardFrame>
  )
}

type FrameProps = {
  view: DashboardView
  onView: (view: DashboardView) => void
  /** The operating day and the venue's clock time, once the day is known. */
  clock?: string
  /** The page head's "+ Walk-in" (T42.1), only while the venue has walk-ins on and the day is known. */
  walkIn?: { open: boolean; onToggle: () => void; section: ReactNode }
  attentionCount?: number | null
  children: ReactNode
}

/**
 * The page head, the walk-in card under it, the setup checklist and the tabs (T40.1, T42.1). The "+ Walk-in" button
 * sits at the far right of the title row on both tabs and opens the walk-in card under the page head.
 */
function DashboardFrame({ view, onView, clock, walkIn, attentionCount, children }: FrameProps) {
  const venue = useVenue()
  // T43.1: the setup checklist and the Insights tab (Earnings) are for owners; staff get Today without a tab list.
  const { isOwner } = useVenueAccess()
  return (
    <section className="page">
      <div className="page-head dashboard-head">
        <div className="dashboard-title">
          <h1>Dashboard</h1>
          {clock && <p className="muted dashboard-clock">{clock}</p>}
        </div>
        <div className="dashboard-head-actions">
          {walkIn && (
            <button type="button" className="btn btn-small dashboard-walk-in" aria-expanded={walkIn.open} onClick={walkIn.onToggle}>+ Walk-in</button>
          )}
        </div>
      </div>
      {walkIn?.section}
      {isOwner && venue.status === 'draft' && <SetupChecklist />}
      {/* T40.1: Today and Insights. Only the open view renders, so Insights fetches nothing of its own until it's opened. */}
      {isOwner ? (
        <>
          <DashboardTabList view={view} onView={onView} attentionCount={attentionCount} />
          <div {...dashboardPanelProps(view)}>{children}</div>
        </>
      ) : children}
    </section>
  )
}

const ACTIVE = new Set(['pending_payment', 'payment_submitted', 'confirmed', 'completed'])

/** T42.4: Today at a glance's figures, shown with a loader or the error until the operating day is known. */
const GLANCE_FIGURES = ['Payments received today', 'Bookings today', 'Occupancy today']

type LoadedProps = { settings: VenueSettings; courts: Court[]; view: DashboardView; onView: (view: DashboardView) => void }

function LoadedDashboard({ settings, courts, view, onView }: LoadedProps) {
  const tz = settings.timezone
  const now = useNow(30_000)
  // "Today" is the operating day running now (T9.10), read from the effective schedule (get_staff_schedule, T32.2):
  // at 1 AM after a 6 AM–2 AM day, still yesterday's date. Until both days' periods arrive it isn't known.
  const localDate = todayInZone(tz, now)
  // Staff don't see Today at a glance (the owner's money figures), so their placeholder is the plain loader.
  const { isOwner } = useVenueAccess()
  const yesterday = useStaffSchedule(addDays(localDate, -1))
  const current = useStaffSchedule(localDate)
  if (yesterday.isPending || current.isPending || yesterday.isError || current.isError) {
    const failed = yesterday.isError ? yesterday : current.isError ? current : null
    const retry = () => { if (yesterday.isError) yesterday.refetch(); if (current.isError) current.refetch() }
    return (
      <DashboardFrame view={view} onView={onView}>
        {view === 'insights' || !isOwner ? (failed ? <ErrorMessage error={failed.error} onRetry={retry} /> : <PageLoader />) : (
          <section className="card stack glance-card" aria-labelledby="glance-heading">
            <div className="page-head"><h2 id="glance-heading">Today at a glance</h2></div>
            <div className="glance-figures">
              {GLANCE_FIGURES.map((title) => (
                <div className="stack glance-figure" key={title}>
                  <h3>{title}</h3>
                  {failed ? <ErrorMessage error={failed.error} onRetry={retry} /> : <PageLoader />}
                </div>
              ))}
            </div>
          </section>
        )}
      </DashboardFrame>
    )
  }
  const yesterdayRunning = yesterday.data.some((p) => Date.parse(p.period_start) <= now.getTime() && now.getTime() < Date.parse(p.period_end))
  const today = yesterdayRunning ? addDays(localDate, -1) : localDate
  return <DashboardDay settings={settings} courts={courts} now={now} today={today} view={view} onView={onView} />
}

type DayProps = LoadedProps & { now: Date; today: string }

function DashboardDay({ settings, courts, now, today, view, onView }: DayProps) {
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
  // The grid's reads wait for the Today tab; today's bookings are read on both tabs for the tab's badge (T42.1).
  const availability = useAvailability(today, { enabled: !draft && view === 'today' })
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
  const [walkInOpen, setWalkInOpen] = useState(false)
  // T42.5: a phone opens on Now & next; the full-day timeline is one tap away.
  const phone = useMediaQuery(PHONE_QUERY)
  const [fullDay, setFullDay] = useState(false)
  // Needs attention's total for the Today tab; unknown while today's bookings load (an error counts none of them).
  const attentionBookings = schedulePending ? null : scheduleError ? [] : todays
  const attention = useAttention(attentionBookings, now, tz)
  const sessionTitle = (id: string) => openPlay.data?.find((s) => s.id === id)?.title
  const gridReady = !draft && courts.length > 0 && !availability.isPending && !availability.isError && !schedulePending && !scheduleError

  // T42.8 (F19): which of Today's blocks failed. Two or more get one banner with one Try again for every failed read, and
  // each of those blocks a muted "Couldn't load"; a single failed block keeps its own message and Try again. Today's
  // bookings feed both Today's courts and the glance's Bookings figure, so their failure fails both blocks.
  // Today at a glance is the owner's (payments and earnings, SPEC §10 2026-12-07): staff neither read nor count it.
  const { isOwner } = useVenueAccess()
  const glance = useGlanceReads(today, now, tz, isOwner)
  const courtsFailed = courts.length > 0 && !draft && (availability.isError || !!scheduleError)
  const glanceFailed = isOwner && (glance.failed.length > 0 || !!scheduleError)
  const failedBlocks = [attention.failed.length > 0, courtsFailed, glanceFailed].filter(Boolean).length
  const quiet = view === 'today' && failedBlocks >= 2
  const retryAll = () => {
    attention.retry()
    if (availability.isError) availability.refetch()
    if (scheduleError) retrySchedule()
    glance.retry()
  }

  const walkIn = settings.walk_ins_enabled ? {
    open: walkInOpen,
    onToggle: () => setWalkInOpen((open) => !open),
    section: (
      <Suspense fallback={walkInOpen ? <PageLoader /> : null}>
        <WalkInSection open={walkInOpen} onClose={() => setWalkInOpen(false)} today={today} courts={courts} now={now} timeZone={tz}
          currency={currency} periods={staffHours.data ?? []} />
      </Suspense>
    ),
  } : undefined

  return (
    <DashboardFrame view={view} onView={onView} clock={formatDayAndTime(today, now, tz)} walkIn={walkIn} attentionCount={attention.total}>
      {view === 'insights' ? <EarningsSection today={today} timeZone={tz} currency={currency} /> : (
        <div className="stack">
          {quiet && (
            <div className="alert alert-error today-errors" role="alert">
              <p>Some of today's information didn't load.</p>
              <button type="button" className="btn btn-small btn-outline" onClick={retryAll}>Try again</button>
            </div>
          )}
          {/* T42.1: what staff must act on comes first, full width. */}
          <NeedsAttention bookings={attentionBookings} now={now} timeZone={tz} currency={currency} today={today} quiet={quiet} />

          {/* T40.3, T42.2: Courts now, its own card above the timeline once the grid has loaded. T31.1b: Post open slots
              (the day's open slots as a picture and caption for Facebook) sits in its heading. */}
          {gridReady && availability.data && (
            <CourtCards courts={courts} slots={availability.data} bookings={todays} now={now} timeZone={tz} sessionTitle={sessionTitle}
              onPostOpenSlots={() => setPosting(true)} />
          )}

          <section className="card stack" aria-labelledby="day-view-heading">
            <div className="page-head">
              <h2 id="day-view-heading">Today's courts</h2>
            </div>
            {courts.length === 0 ? (
              <div>
                <p className="muted">No courts yet.</p>
                <Link to="/admin/courts/new" className="btn btn-small">Add court</Link>
              </div>
            ) : draft ? (
              <p className="muted">Players can book once you publish your venue. Your courts and their free times show here then.</p>
            ) : availability.isPending || schedulePending ? <PageLoader /> : availability.isError ? (
              <BlockError error={availability.error} onRetry={() => availability.refetch()} quiet={quiet} />
            ) : scheduleError ? (
              <BlockError error={scheduleError} onRetry={retrySchedule} quiet={quiet} />
            ) : phone && !fullDay ? (
              <>
                <NowAndNext courts={courts} slots={availability.data} bookings={todays} now={now} timeZone={tz} sessionTitle={sessionTitle} />
                <div><button type="button" className="btn btn-small btn-outline" onClick={() => setFullDay(true)}>Open full-day timeline</button></div>
              </>
            ) : (
              <>
                {phone && <div><button type="button" className="btn btn-small btn-outline" onClick={() => setFullDay(false)}>Show Now &amp; next</button></div>}
                {/* T40.2: the timeline carries the day's bookings (the separate Today's schedule list is gone). T42.3: it says
                    an empty day itself, with today's hours. */}
                <DayView date={today} courts={courts} slots={availability.data} bookings={todays} timeZone={tz} now={now} sessionTitle={sessionTitle}
                  hoursLabel={todayHoursLabel(staffHours.data ?? [], tz, today)} />
              </>
            )}
            {posting && <PostOpenSlotsDialog settings={settings} courts={courts} today={today} onClose={() => setPosting(false)} />}
          </section>

          {/* T42.4: Today at a glance, last on Today (it replaced T40.4's four headline cards). Owners only (2026-12-07). */}
          {isOwner && (
            <HeadlineNumbers today={today} now={now} timeZone={tz} currency={currency}
              todays={schedulePending || scheduleError ? null : todays} todaysError={scheduleError} onRetry={retrySchedule} quiet={quiet} />
          )}
        </div>
      )}
    </DashboardFrame>
  )
}
