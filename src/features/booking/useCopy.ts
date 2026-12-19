import { useEffect, useRef, useState } from 'react'

/** How long the check and the "Copied" tag stay after a successful copy (T54.1). */
const COPIED_MS = 2000
/** How long a failure message stays (the account number's 3 s from before T54.1). */
const FAILED_MS = 3000

export type CopyState = 'idle' | 'copied' | 'failed'

/** Copies `value`, then goes back to idle, so copying again is announced again. No clipboard counts as a failure. */
export function useCopy(value: string) {
  const [state, setState] = useState<CopyState>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copy() {
    window.clearTimeout(timer.current)
    let next: CopyState
    try {
      await navigator.clipboard.writeText(value)
      next = 'copied'
    } catch {
      next = 'failed'
    }
    setState(next)
    timer.current = window.setTimeout(() => setState('idle'), next === 'copied' ? COPIED_MS : FAILED_MS)
  }

  return { state, copy }
}
