// H33: the hour-in-progress walk-in specs pick the grid's "…, now" slot and submit it. Submitted as the hour ends, the
// slot has started by the time the RPC checks it (`slot_started`), so the specs wait out the hour's last minutes first.
// H35: waiting until the top of the hour isn't enough. The walk-in form marks "now" with the dashboard's clock
// (`useNow(30_000)`, src/features/admin/DashboardPage.tsx), which can still read the ended hour for up to 30 s, so
// the grid offers the ended hour as "now" and the RPC refuses it. The wait runs on until that clock has caught up.
// The venue zone (Asia/Manila, UTC+8) is a whole-hour offset, so the top of the hour is the same instant in UTC.

const HOUR_MS = 60 * 60 * 1000

/** The admin dashboard's clock interval (its `useNow` call); a unit test keeps the two equal. */
export const DASHBOARD_CLOCK_MS = 30_000

/**
 * Milliseconds to wait so a walk-in picked now is in the hour the dashboard shows. In an hour's last `marginMinutes`,
 * until the next top of the hour plus `settleMs`; in an hour's first `settleMs`, until this top of the hour plus
 * `settleMs`; otherwise 0. With `settleMs` 0 it is H33's rule (the top of the hour itself doesn't wait).
 */
export function hourEndWaitMs(now: Date, marginMinutes = 2, settleMs = DASHBOARD_CLOCK_MS): number {
  const intoHour = now.getUTCMinutes() * 60_000 + now.getUTCSeconds() * 1000 + now.getUTCMilliseconds()
  if (intoHour < settleMs) return settleMs - intoHour
  const left = HOUR_MS - intoHour
  return left <= marginMinutes * 60_000 ? left + settleMs : 0
}
