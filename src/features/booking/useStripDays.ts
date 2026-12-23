import { useState } from 'react'
import { stripDays, stripStart } from './stripWindow'

/** The days the date strip shows. It slides only as far as it must to keep `value` in view (T11.4a). */
export function useStripDays(value: string, today: string, lastDay: string) {
  // Where the strip started last time, so it moves only as far as it must (stored information from a previous render).
  const [start, setStart] = useState(() => stripStart(today, value, today, lastDay))
  const shownStart = stripStart(start, value, today, lastDay)
  if (shownStart !== start) setStart(shownStart)
  return stripDays(shownStart, today, lastDay)
}
