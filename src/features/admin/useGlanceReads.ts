import { addDays, zonedLocalToISO } from '../../lib/time'
import { sameTimeWindows } from './headline'
import { useBookingsInRange, useEarnings, usePaymentsInRange } from './hooks'

/**
 * Today at a glance's own reads (T42.4). The dashboard calls it too (T42.8), to know whether the glance failed
 * alongside another block; both callers share the same React Query reads.
 */
export function useGlanceReads(today: string, now: Date, timeZone: string) {
  // The cut moves once a minute, not with every tick of the clock.
  const cutAt = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  const windows = sameTimeWindows(today, cutAt, timeZone)
  const yesterday = addDays(today, -1)
  const payments = usePaymentsInRange(windows.yesterdayStart, windows.todayCut)
  // Only yesterday's count is read here (for the change line); today's bookings come from the schedule.
  const bookings = useBookingsInRange(zonedLocalToISO(`${yesterday}T00:00`, timeZone), zonedLocalToISO(`${addDays(today, 1)}T00:00`, timeZone))
  const earningsToday = useEarnings(today, today)
  const earningsYesterday = useEarnings(yesterday, yesterday)
  const reads = [payments, bookings, earningsToday, earningsYesterday]
  const failed = reads.filter((q) => q.isError)
  return { cutAt, windows, yesterday, payments, bookings, earningsToday, earningsYesterday, failed, retry: () => failed.forEach((q) => q.refetch()) }
}
