import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Court } from '../catalog/api'
import { formatHour, formatMoney } from '../../lib/format'
import { hourInZone } from '../../lib/time'
import { isAfterMidnight } from '../catalog/hours'
import { groupBlocks, joinNames } from './blocks'
import type { Selection, Slot, SlotStatus } from './selection'
import { slotCountText } from './stripWindow'

/** What a slot looks like: its availability, or `selected` for a free slot in the current pick. */
export type SlotLook = SlotStatus | 'selected'

/** Each look has its own class and words, so colour is never the only signal (SPEC §7). */
const SLOT_LOOK_LABEL: Record<SlotLook, string> = {
  free: 'Available',
  selected: 'Selected',
  booked: 'Booked',
  blackout: 'Closed',
  open_play: 'Open play',
  past: 'Past',
}
/** The key's order; Promo and Selected follow. */
const LEGEND: SlotLook[] = ['free', 'booked', 'blackout', 'open_play', 'past']
const VISIBLE_LABEL: Partial<Record<SlotLook, string>> = { past: '—' }

type Props = {
  courts: Court[]
  times: string[]
  slotsByCourt: Map<string, Slot[]>
  selection: Selection
  onToggle: (slot: Slot) => void
  /** Open play slots can't be booked; pressing one shows its session's details (T9.11d). */
  onOpenPlay?: (sessionId: string) => void
  timeZone: string
  /** The operating date shown; slots on the next calendar day (after midnight) are marked (T9.10). */
  date?: string
  currency: string
  /** Marks a free slot as the hour in progress (the walk-in grid, T49.2): its label ends ", now". */
  isNow?: (slot: Slot) => boolean
  /** The current time: a court with none free whose last slot has started reads "Closed", not "Full" (T57.4a). */
  now?: Date
  /** A short note at the end of the key's row (T57.5). */
  keyNote?: string
}

/**
 * Times down the side, courts across the top. Free slots select; open play slots open their details; the rest are
 * disabled. The hours of one booking, open play session or blackout are one cell (T10.5), spanning neighbouring
 * courts when they share it exactly; free slots stay one per hour.
 */
export function SlotGrid({ courts, times, slotsByCourt, selection, onToggle, onOpenPlay, timeZone, currency, date, isNow, now, keyNote }: Props) {
  const slotAt = (row: number, col: number) => slotsByCourt.get(courts[col].id)?.find((s) => s.slot_start === times[row])
  const grid = groupBlocks(times.length, courts.length, (row, col) => slotAt(row, col)?.block_key ?? null)
  const hour = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const nextDayOf = (iso: string) => !!date && isAfterMidnight(iso, date, timeZone)
  const lookOf = (slot: Slot): SlotLook =>
    slot.status === 'free' && selection.some((p) => p.courtId === slot.court_id && p.start === slot.slot_start) ? 'selected' : slot.status
  // The key lists only what the courts shown look like now (T57.4).
  const shown = courts.flatMap((c) => slotsByCourt.get(c.id) ?? [])
  const looks = new Set(shown.map(lookOf))
  const hasPromo = shown.some((s) => s.promo_label && lookOf(s) === 'free')
  const hasPick = looks.has('selected')
  /** A court's free slots, picked ones included, so the courts add up to the day's count; nothing without slots that day. */
  const countText = (courtId: string) => {
    const slots = slotsByCourt.get(courtId) ?? []
    if (slots.length === 0) return ''
    const over = !!now && slots.every((s) => Date.parse(s.slot_start) <= now.getTime())
    return slotCountText(slots.filter((s) => s.status === 'free').length, over)
  }

  // Today's grid opens at the row holding the current time (T39.1), once per day and sport shown: a refetch, a pick
  // or the player's own scrolling never moves it. Only the region scrolls (not the page), instantly.
  const regionRef = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string | null>(null)
  const scrollKey = `${date ?? ''}|${courts.map((c) => c.id).join(',')}`
  useLayoutEffect(() => {
    const region = regionRef.current
    if (!region || scrolledFor.current === scrollKey) return
    scrolledFor.current = scrollKey
    region.scrollTop = 0
    const now = Date.now()
    const rowEnd = (time: string) => {
      const slot = courts.map((c) => slotsByCourt.get(c.id)?.find((s) => s.slot_start === time)).find((s) => s)
      return slot ? Date.parse(slot.slot_end) : Date.parse(time) + 3_600_000
    }
    const row = times.findIndex((time) => Date.parse(time) <= now && now < rowEnd(time))
    const head = region.querySelector('thead')
    const header = row > 0 ? region.querySelectorAll('tbody th[scope="row"]')[row] : null
    if (!head || !header) return
    region.scrollTop += header.getBoundingClientRect().top - head.getBoundingClientRect().bottom
  }, [scrollKey, times, courts, slotsByCourt])

  // When courts overflow the region to the right, an edge fade and a "Swipe for more courts" cue show until the region
  // is scrolled to its end (T47.4). Re-read on mount, on scroll, on resize and whenever the grid's shape changes.
  const [moreRight, setMoreRight] = useState(false)
  const measure = useCallback(() => {
    const region = regionRef.current
    if (!region) return
    const { scrollWidth, clientWidth, scrollLeft } = region
    setMoreRight(scrollWidth > clientWidth && scrollLeft + clientWidth < scrollWidth - 1)
  }, [])
  useLayoutEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    // The region can change width without the window resizing (a late font, a reflow); jsdom has no ResizeObserver.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (observer && regionRef.current) observer.observe(regionRef.current)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [measure, courts.length, times.length])

  return (
    <div>
      <div className="slot-key">
        <ul className="slot-legend" aria-label="Slot key">
          {LEGEND.filter((look) => looks.has(look)).map((look) => (
            <li key={look}>
              <span className={`slot-swatch slot-${look}`} aria-hidden="true" />
              {SLOT_LOOK_LABEL[look]}
            </li>
          ))}
          {hasPromo && (
            <li>
              <span className="slot-swatch slot-free slot-promo-free" aria-hidden="true" />
              Promo
            </li>
          )}
          {/* Last, and its space is kept while nothing is picked, so the first tap can't wrap the key and move the grid. */}
          <li className={hasPick ? undefined : 'slot-key-held'} aria-hidden={hasPick ? undefined : true}>
            <span className="slot-swatch slot-selected" aria-hidden="true">✓</span>
            {SLOT_LOOK_LABEL.selected}
          </li>
        </ul>
        {keyNote && <p className="slot-key-note">{keyNote}</p>}
        {moreRight && <p className="slot-grid-cue">Swipe for more courts</p>}
      </div>
      {/* Keyboard-reachable even when every slot is past or taken (axe scrollable-region-focusable, T27.6), like DayView. */}
      <div className={moreRight ? 'slot-grid-wrap slot-grid-fade' : 'slot-grid-wrap'}>
        <div ref={regionRef} className="table-scroll" tabIndex={0} role="region" aria-label="Court times" onScroll={measure}>
          <table className="slot-grid">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Time</span></th>
                {courts.map((c) => <th key={c.id} scope="col">{c.name}{' '}<span className="slot-count">{countText(c.id)}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {times.map((time, row) => {
                const rowSlots = courts.map((_, col) => slotAt(row, col))
                // Rows show their range, ending where the row's slots end (T9.11b).
                const end = rowSlots.find((s) => s)?.slot_end
                const nextDay = nextDayOf(time)
                return (
                  <tr key={time}>
                    <th scope="row">
                      {/* The end sits under the start, so the column stays narrow and every time lines up (T57.5). */}
                      <span className="slot-time">{hour(time)}</span>
                      {end && <>{' '}<span className="slot-time slot-time-end">– {hour(end)}</span></>}
                      {nextDay && <>{' '}<span className="slot-next-day">(next day)</span></>}
                    </th>
                    {courts.map((court, col) => {
                      const cell = grid[row][col]
                      if (cell.kind === 'covered') return null
                      const slot = rowSlots[col]
                      if (!slot) return <td key={court.id} className="slot-none">—</td>
                      // A block runs from this row to its last row's end, across its courts.
                      const lastEnd = slotAt(cell.lastRow, col)?.slot_end ?? slot.slot_end
                      const spans = cell.rowSpan > 1 || cell.colSpan > 1
                      const blockRange = `${hour(slot.slot_start)} – ${hour(lastEnd)}`
                      const where = joinNames(cell.columns.map((c) => courts[c].name))
                      const when = `${blockRange}${nextDayOf(times[cell.lastRow]) ? ' (next day)' : ''}`
                      const free = slot.status === 'free'
                      const look = lookOf(slot)
                      const selected = look === 'selected'
                      const sessionId = slot.status === 'open_play' && onOpenPlay ? slot.open_play_session_id : null
                      // Booked slots name the booker by first name only (T9.8; the server never sends more).
                      const booker = slot.status === 'booked' ? slot.booker_first_name : null
                      const promo = free ? slot.promo_label || null : null
                      const nowSlot = free && !!isNow?.(slot)
                      const label = free
                        ? `${formatMoney(slot.price, currency)}${promo ? `, promo: ${promo}` : ''}${nowSlot ? ', now' : ''}`
                        : booker ? `Booked by ${booker}` : SLOT_LOOK_LABEL[slot.status]
                      return (
                        <td key={court.id} rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                          colSpan={cell.colSpan > 1 ? cell.colSpan : undefined} className={spans ? 'slot-span' : undefined}>
                          <button
                            type="button"
                            className={`slot slot-${look}${look === 'free' && promo ? ' slot-promo-free' : ''}`}
                            disabled={!free && !sessionId}
                            aria-pressed={free ? selected : undefined}
                            aria-haspopup={sessionId ? 'dialog' : undefined}
                            aria-label={`${where}, ${when}, ${label}`}
                            onClick={() => (sessionId ? onOpenPlay?.(sessionId) : onToggle(slot))}
                          >
                            {selected && <span aria-hidden="true">✓ </span>}
                            {booker ? (
                              <>Booked<span className="slot-name">{booker}</span></>
                            ) : promo ? (
                              <>{formatMoney(slot.price, currency)}<span className="slot-promo">{promo}</span></>
                            ) : nowSlot ? (
                              <>{formatMoney(slot.price, currency)}<span className="slot-name">now</span></>
                            ) : (
                              VISIBLE_LABEL[look] ?? label
                            )}
                            {cell.rowSpan > 1 && <span className="slot-range">{blockRange}</span>}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
