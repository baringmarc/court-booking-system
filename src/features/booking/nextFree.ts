import type { Court, Sport } from '../catalog/api'
import type { Slot } from './selection'

/**
 * When each sport is next free (T57.5): its courts' soonest free start later than now. A slot that has started is left out
 * even while the data still calls it free, and a sport with nothing free isn't in the map.
 */
export function nextFreeBySport(slots: Slot[], courts: Pick<Court, 'id' | 'sport'>[], now: Date): Map<Sport, string> {
  const sportOf = new Map(courts.map((c) => [c.id, c.sport]))
  const next = new Map<Sport, string>()
  for (const slot of slots) {
    const sport = sportOf.get(slot.court_id)
    if (!sport || slot.status !== 'free' || Date.parse(slot.slot_start) <= now.getTime()) continue
    const best = next.get(sport)
    if (!best || Date.parse(slot.slot_start) < Date.parse(best)) next.set(sport, slot.slot_start)
  }
  return next
}
