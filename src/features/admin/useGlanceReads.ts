import { addDays, zonedLocalToISO } from '../../lib/time'
import { sameTimeWindows } from './headline'
import { useBookingsInRange, useEarnings, usePaymentsInRange } from './hooks'

/**
 * Today at a glance's own reads (T42.4). The dashboard calls it too (T42.8), to know whether the glance failed
 * alongside another block; both callers share the same React Query reads. `enabled` false (staff, who don't see the
 * glance since the 2026-12-07 merge with M43) reads nothing and reports nothing failed.
 */
export function useGlanceReads(today: string, now: Date, timeZone: string, enabled = true) {
  // The cut moves once a minute, not with every tick of the clock.
  const cutAt = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  const windows = sameTimeWindows(today, cutAt, timeZone)
  const yesterday = addDays(today, -1)
  const payments = usePaymentsInRange(windows.yesterdayStart, windows.todayCut, enabled)
  // Only yesterday's count is read here (for the change line); today's bookings come from the schedule.
  const bookings = useBookingsInRange(zonedLocalToISO(`${yesterday}T00:00`, timeZone), zonedLocalToISO(`${addDays(today, 1)}T00:00`, timeZone), enabled)
  const earningsToday = useEarnings(today, today, enabled)
  const earningsYesterday = useEarnings(yesterday, yesterday, enabled)
  const reads = [payments, bookings, earningsToday, earningsYesterday]
  const failed = reads.filter((q) => q.isError)
  return { cutAt, windows, yesterday, payments, bookings, earningsToday, earningsYesterday, failed, retry: () => failed.forEach((q) => q.refetch()) }
}
