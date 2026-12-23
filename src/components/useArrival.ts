import { useIsFetching } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'

const INPUT_EVENTS = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const

/**
 * Opens a page scrolled to the element `id` (null: leaves the page alone), once per `visit` (T57.3). What sits above it
 * loads later and pushes it down, so it is put back in place as each request settles, until the visitor does anything:
 * a tap, a key, or a scroll of their own. Until then the browser's own scroll anchoring is off: it would hold what is
 * below the target in place while the target's content loads, which moves the page past it (T57.5).
 */
export function useArrival(id: string | null, visit: string) {
  const fetching = useIsFetching()
  /** This visit's state: whether it's over, and where the last scroll here left the page. */
  const arrival = useRef<{ over: boolean; y: number | null }>({ over: true, y: null })

  const finish = useCallback(() => {
    arrival.current.over = true
    document.body.style.overflowAnchor = ''
  }, [])

  const settle = useCallback(() => {
    const target = id ? document.getElementById(id) : null
    const state = arrival.current
    if (!target || state.over) return
    const offTarget = Math.abs(target.getBoundingClientRect().top - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0)) > 2
    if (state.y !== null && offTarget && Math.abs(window.scrollY - state.y) > 2) {
      finish() // someone else scrolled
      return
    }
    target.scrollIntoView({ block: 'start' })
    state.y = window.scrollY
  }, [id, finish])

  useEffect(() => {
    arrival.current = { over: id === null, y: null }
    if (id === null) return
    document.body.style.overflowAnchor = 'none' // on <html> it does nothing in Chrome
    for (const event of INPUT_EVENTS) window.addEventListener(event, finish, { passive: true })
    return () => {
      finish()
      for (const event of INPUT_EVENTS) window.removeEventListener(event, finish)
    }
  }, [id, visit, finish])

  useEffect(() => {
    settle()
    // Again once what that request brought has rendered.
    const timer = setTimeout(settle, 100)
    return () => clearTimeout(timer)
  }, [settle, visit, fetching])
}
