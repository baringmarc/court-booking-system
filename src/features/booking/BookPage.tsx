import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { formatHour, formatMoney } from '../../lib/format'
import { addDays, hourInZone, todayInZone } from '../../lib/time'
import { SPORT_LABELS, type CourtWithPhotos, type PublicSchedulePeriod, type Sport, type VenueSettings } from '../catalog/api'
import { isAfterMidnight } from '../catalog/hours'
import { sportsOf } from '../catalog/sportOrder'
import { useCourts, usePublicSchedule, useVenueSettings } from '../catalog/hooks'
import { useUpcomingOpenPlay } from '../openPlay/hooks'
import { OpenPlayBand } from '../openPlay/OpenPlayBand'
import { OpenPlayDialog } from '../openPlay/OpenPlayDialog'
import { joinNames } from './blocks'
import { toRunsSearch } from './checkoutParams'
import { useAvailability, useFreeSlotCounts, usePlatformFee } from './hooks'
import { nextFreeBySport } from './nextFree'
import { paymentMethodsPhrase } from './paymentMethods'
import {
  reconcileSelection, removeRun, selectionRuns, summarizeSelection, toggleSlot, TOO_MANY_RUNS_MESSAGE, type Selection, type Slot,
} from './selection'
import { SelectionBar } from './SelectionBar'
import { SlotGrid } from './SlotGrid'
import { DateStrip } from './DateStrip'
import { useNow } from './useNow'
import { useStripDays } from './useStripDays'

/**
 * The booking on the venue page (T57.3): the "Book a court" part (sport, day, times and the selection), then the open play
 * band (T57.5). /book opens scrolled to `section#book`, so it is there while things load, too.
 */
export function BookPage() {
  const settings = useVenueSettings()
  const courts = useCourts()
  const hours = usePublicSchedule()

  const part = (content: ReactNode) => <BookSection settings={settings.data}>{content}</BookSection>
  if (settings.isPending || courts.isPending || hours.isPending) return part(<PageLoader />)
  if (settings.isError) return part(<ErrorMessage error={settings.error} onRetry={() => settings.refetch()} />)
  if (courts.isError) return part(<ErrorMessage error={courts.error} onRetry={() => courts.refetch()} />)
  if (courts.data.length === 0) return part(<p className="muted">No courts are open for booking right now.</p>)
  if (hours.isError) return part(<ErrorMessage error={hours.error} onRetry={() => hours.refetch()} />)
  return <BookingBoard settings={settings.data} courts={courts.data} hours={hours.data} />
}

function BookSection({ settings, children }: { settings: VenueSettings | undefined; children: ReactNode }) {
  return (
    <section id="book" className="venue-book" aria-labelledby="book-title">
      <h2 id="book-title">Book a court</h2>
      {settings && (
        <p className="venue-lead">
          {`Pick a court and a time, then pay ${paymentMethodsPhrase(settings.online_payments_enabled === true)}.`}
        </p>
      )}
      {children}
    </section>
  )
}

/** The chosen sport's court descriptions: once when its courts share one, otherwise each after its court's name. */
function CourtNotes({ courts }: { courts: CourtWithPhotos[] }) {
  const notes = courts.map((c) => ({ id: c.id, name: c.name, text: (c.description ?? '').trim() }))
  if (notes.every((n) => n.text === notes[0].text)) return notes[0].text ? <p className="court-notes">{notes[0].text}</p> : null
  return (
    <ul className="court-notes">
      {notes.filter((n) => n.text).map((n) => <li key={n.id}><strong>{n.name}:</strong> {n.text}</li>)}
    </ul>
  )
}

function clampDate(value: string | null, min: string, max: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return min
  return value < min ? min : value > max ? max : value
}

function BookingBoard({ settings, courts, hours }: { settings: VenueSettings; courts: CourtWithPhotos[]; hours: PublicSchedulePeriod[] }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [selection, setSelection] = useState<Selection>([])
  // A tap refused for the 6-run cap (T33.3); cleared by the next tap, Clear, or a date or sport change.
  const [refused, setRefused] = useState(false)
  const [openPlayId, setOpenPlayId] = useState<string | null>(null)
  const board = useRef<HTMLDivElement>(null)

  const tz = settings.timezone
  // The operating day running now: at 1 AM after a 6 AM–5 AM day, that's still yesterday (T9.10).
  const today = hours.map((h) => h.booking_start).sort()[0] ?? todayInZone(tz)
  const lastDay = hours.map((h) => h.booking_end).sort().at(-1) ?? addDays(today, settings.booking_window_days)
  const date = clampDate(params.get('date'), today, lastDay)
  // Picks belong to one day, however it changes: the date strip, a link, or the day turning over.
  const [pickedFor, setPickedFor] = useState(date)
  if (pickedFor !== date) {
    setPickedFor(date)
    setSelection([])
    setRefused(false)
  }
  const sports = sportsOf(courts) // in the venue's sport order (fetchCourts sorts by it)
  const sportParam = params.get('sport')
  const sport: Sport = sports.find((s) => s === sportParam) ?? sports[0]
  const sportCourts = courts.filter((c) => c.sport === sport)

  const availability = useAvailability(date)
  const todaySlots = useAvailability(today)
  const stripDays = useStripDays(date, today, lastDay)
  const counts = useFreeSlotCounts(stripDays[0], stripDays[stripDays.length - 1], availability.dataUpdatedAt)
  // A day this sport's courts have no hours is 0 in the counts, but the grid says "closed" there, not full.
  const sportHours = hours.filter((h) => courts.some((c) => c.sport === sport && c.id === h.court_id))
  const openDays = new Set(sportHours.map((h) => h.operating_date))
  // A failed refresh keeps the last data: no counts rather than old ones, as for "Next free today" and the band below.
  const freeSlots = new Map((counts.isError ? [] : counts.data ?? []).filter((c) => c.sport === sport && openDays.has(c.operating_date)).map((c) => [c.operating_date, c.free_slots]))
  // Today's last slot of this sport starts an hour before its courts' hours end (T57.4a).
  const now = useNow(30_000)
  const todayOver = sportHours.filter((h) => h.operating_date === today).every((h) => Date.parse(h.period_end) - 3_600_000 <= now.getTime())
  const platformFee = usePlatformFee()
  const openPlay = useUpcomingOpenPlay()
  // A failed refresh keeps the last data, but "Next free today" and the band hide after any error rather than show it.
  const nextFree = nextFreeBySport(todaySlots.isError ? [] : todaySlots.data ?? [], courts, now)
  // Each session's courts in the venue's order, as in the grid; the database returns them in any order.
  const sessions = openPlay.data?.map((s) => ({ ...s, court_ids: courts.map((c) => c.id).filter((id) => s.court_ids.includes(id)) }))

  const slotsByCourt = useMemo(() => {
    const map = new Map<string, Slot[]>()
    for (const slot of availability.data ?? []) {
      const period = hours.find((p) => p.court_id === slot.court_id && p.operating_date === date && Date.parse(p.period_start) <= Date.parse(slot.slot_start) && Date.parse(slot.slot_end) <= Date.parse(p.period_end))
      map.set(slot.court_id, [...(map.get(slot.court_id) ?? []), { ...slot, period_end: period?.period_end }])
    }
    return map
  }, [availability.data, hours, date])

  const times = useMemo(
    () => [...new Set(sportCourts.flatMap((c) => (slotsByCourt.get(c.id) ?? []).map((s) => s.slot_start)))].sort(),
    [sportCourts, slotsByCourt],
  )

  // A refetch can make picked slots unavailable; derive the live selection instead of syncing state. Only the taken
  // picks are dropped, and the page names them until the next change.
  const reconciled = availability.data ? reconcileSelection(selection, slotsByCourt) : { selection, dropped: [] }
  const activeSelection = reconciled.selection
  const summary = summarizeSelection(activeSelection, slotsByCourt)
  const courtName = (id: string) => courts.find((c) => c.id === id)?.name ?? ''
  const droppedNames = joinNames(reconciled.dropped.map((p) => `${courtName(p.courtId)} at ${formatHour(hourInZone(p.start, tz))}`))

  function update(next: { date?: string; sport?: Sport }) {
    const p = new URLSearchParams(params)
    if (next.date) p.set('date', next.date)
    if (next.sport) p.set('sport', next.sport)
    if (p.toString() !== params.toString()) setParams(p, { replace: true })
    // Picks belong to one date; switching sport tabs keeps them (T33.3).
    if (next.date) setSelection([])
    setRefused(false)
  }

  function handleToggle(slot: Slot) {
    const result = toggleSlot(activeSelection, slot, slotsByCourt)
    setSelection(result.selection)
    setRefused(result.refused !== null)
  }

  /** Drops picks from the bar. When none are left the bar goes, so focus moves to the grid rather than to <body>. */
  function dropFromBar(next: Selection) {
    if (next.length === 0) board.current?.querySelector<HTMLElement>('[role="region"][aria-label="Court times"]')?.focus({ preventScroll: true })
    setSelection(next)
    setRefused(false)
  }

  function handleContinue() {
    const runs = selectionRuns(activeSelection, slotsByCourt).map((r) => ({ courtId: r.courtId, start: r.starts[0], slots: r.starts.length }))
    navigate(`/book/checkout?${toRunsSearch(runs)}`)
  }

  return (
    <>
      <BookSection settings={settings}>
        <div ref={board} className="stack">
          {sports.length > 1 && (
            <div className="sport-picker" role="group" aria-label="Sport">
              {sports.map((s) => {
                const own = courts.filter((c) => c.sport === s)
                const from = formatMoney(Math.min(...own.map((c) => c.default_hourly_rate)), settings.currency)
                const next = nextFree.get(s)
                return (
                  <button key={s} type="button" className="sport-option" aria-pressed={s === sport} onClick={() => update({ sport: s })}>
                    <span className="sport-option-name">{SPORT_LABELS[s]}</span>{' '}
                    <span className="sport-option-meta">{`${own.length} ${own.length === 1 ? 'court' : 'courts'}, from ${from}`}</span>{' '}
                    {/* Its space is kept during today's first load, so the page doesn't move when it arrives (not isPending: that
                        comes back on each retry after a failed load). */}
                    {next ? (
                      <span className="sport-option-next">
                        {`Next free today: ${formatHour(hourInZone(next, tz))}${isAfterMidnight(next, today, tz) ? ' (next day)' : ''}`}
                      </span>
                    ) : !todaySlots.isFetched && <span className="sport-option-next" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          )}

          <CourtNotes courts={sportCourts} />
          <DateStrip value={date} today={today} lastDay={lastDay} closedDays={Array.from({ length: 7 }, (_, d) => d).filter((d) => !hours.some((h) => new Date(`${h.operating_date}T12:00:00Z`).getUTCDay() === d))}
            days={stripDays} freeSlots={freeSlots} todayOver={todayOver} onChange={(d) => update({ date: clampDate(d, today, lastDay) })} />
          {reconciled.dropped.length > 0 && (
            <div className="alert alert-error" role="alert">
              <p>{`${droppedNames} ${reconciled.dropped.length === 1 ? 'is' : 'are'} no longer available. Please choose again.`}</p>
            </div>
          )}
          {refused && (
            <div className="alert alert-error" role="alert">
              <p>{TOO_MANY_RUNS_MESSAGE}</p>
            </div>
          )}

          {availability.isPending ? (
            <PageLoader />
          ) : availability.isError ? (
            <ErrorMessage error={availability.error} onRetry={() => availability.refetch()} />
          ) : times.length === 0 ? (
            <p className="muted">We're closed on this day. Please pick another date.</p>
          ) : (
            <SlotGrid
              courts={sportCourts}
              times={times}
              slotsByCourt={slotsByCourt}
              selection={activeSelection}
              onToggle={handleToggle}
              onOpenPlay={setOpenPlayId}
              timeZone={tz}
              currency={settings.currency}
              date={date}
              now={now}
              keyNote="Prices are per hour"
            />
          )}

          {openPlayId && (
            <OpenPlayDialog
              sessionId={openPlayId}
              sessions={{ isPending: openPlay.isPending, isError: openPlay.isError, error: openPlay.error, data: sessions, refetch: openPlay.refetch }}
              courtName={(id) => courts.find((c) => c.id === id)?.name}
              timeZone={tz}
              onClose={() => setOpenPlayId(null)}
            />
          )}

          {summary && !availability.isError && (
            <SelectionBar
              summary={summary}
              courtName={courtName}
              date={todayInZone(tz, new Date(summary.runs[0].start))}
              timeZone={tz}
              currency={settings.currency}
              fee={platformFee.data ?? null}
              onRemoveRun={(run) => {
                const picked = selectionRuns(activeSelection, slotsByCourt).find((r) => r.courtId === run.courtId && r.starts[0] === run.start)
                if (picked) dropFromBar(removeRun(activeSelection, picked))
              }}
              onClear={() => dropFromBar([])}
              onContinue={handleContinue}
            />
          )}
        </div>
      </BookSection>
      <OpenPlayBand sessions={openPlay.isError ? undefined : sessions} courtName={(id) => courts.find((c) => c.id === id)?.name} timeZone={tz} now={now}
        onDetails={setOpenPlayId} />
    </>
  )
}
