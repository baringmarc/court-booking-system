import { formatHour } from '../../lib/format'
import { hourInZone } from '../../lib/time'
import type { Sport } from '../catalog/api'
import type { ChosenExtra, VenueExtra } from './api'

/** The most of one extra a checkout can take: 20, or the extra's stock if lower (SPEC §5 rule 11). */
export const maxQuantity = (extra: VenueExtra) => Math.min(20, extra.stock ?? 20)

/** The extras offered for at least one sport of the checkout (null sports = every sport). */
export function extrasFor(extras: VenueExtra[], sports: Sport[]) {
  return extras.filter((e) => !e.sports || e.sports.some((s) => sports.includes(s)))
}

export type Quantities = Record<string, number>

/** The chosen extras for the RPC: quantity above 0 only, in the listed order. */
export function chosenExtras(extras: VenueExtra[], quantities: Quantities): ChosenExtra[] {
  return extras.filter((e) => (quantities[e.id] ?? 0) > 0).map((e) => ({ extraId: e.id, quantity: quantities[e.id] }))
}

/** Display only: per hour × hours played, per booking × 1. The server prices the booking. */
export function extrasAmount(extras: VenueExtra[], quantities: Quantities, hoursPlayed: number) {
  return extras.reduce((sum, e) => sum + Number(e.price) * (quantities[e.id] ?? 0) * (e.price_unit === 'per_hour' ? hoursPlayed : 1), 0)
}

const HOUR = 3_600_000

/**
 * The hours covered by any run of a checkout, overlapping or touching runs merged (3–5 PM plus 3–4 PM is one stretch of
 * 2 hours; 3–4 PM plus 6–7 PM is two stretches, 2 hours).
 */
export function playedStretches(runs: { start: string; slots: number }[]) {
  const spans = runs.map((r) => ({ start: Date.parse(r.start), end: Date.parse(r.start) + r.slots * HOUR })).sort((a, b) => a.start - b.start)
  const merged: { start: number; end: number }[] = []
  for (const span of spans) {
    const last = merged.at(-1)
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end)
    else merged.push({ ...span })
  }
  const hours = merged.reduce((sum, s) => sum + (s.end - s.start) / HOUR, 0)
  return { stretches: merged, hours }
}

/** "3 PM–5 PM, 2 hours" or "3 PM–4 PM, 6 PM–7 PM, 2 hours". */
export function hoursPlayedLabel(runs: { start: string; slots: number }[], tz: string) {
  const { stretches, hours } = playedStretches(runs)
  const at = (ms: number) => formatHour(hourInZone(new Date(ms).toISOString(), tz))
  const ranges = stretches.map((s) => `${at(s.start)}–${at(s.end)}`)
  return `${ranges.join(', ')}, ${hours} ${hours === 1 ? 'hour' : 'hours'}`
}

/** "Paddle × 2, Balls × 1": a checkout's reserved extras in one line (the dashboard's schedule, T37.5). */
export const extrasSummary = (extras: readonly { name: string; quantity: number }[]) =>
  extras.map((e) => `${e.name} × ${e.quantity}`).join(', ')
