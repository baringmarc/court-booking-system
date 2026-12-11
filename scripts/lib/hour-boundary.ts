// H33: the hour-in-progress walk-in specs pick the grid's "…, now" slot and submit it. Submitted as the hour ends, the
// slot has started by the time the RPC checks it (`slot_started`), so the specs wait out the hour's last minutes first.
// The venue zone (Asia/Manila, UTC+8) is a whole-hour offset, so the top of the hour is the same instant in UTC.

const HOUR_MS = 60 * 60 * 1000

/** Milliseconds from `now` to the next top of the hour when that is at most `marginMinutes` away, else 0. */
export function hourEndWaitMs(now: Date, marginMinutes = 2): number {
  const intoHour = now.getUTCMinutes() * 60_000 + now.getUTCSeconds() * 1000 + now.getUTCMilliseconds()
  if (intoHour === 0) return 0
  const left = HOUR_MS - intoHour
  return left <= marginMinutes * 60_000 ? left : 0
}
