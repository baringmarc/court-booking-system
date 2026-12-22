import { useIsFetching } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'

const INPUT_EVENTS = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const

/**
 * Opens a page scrolled to the element `id` (null: leaves the page alone), once per `visit` (T57.3). What sits above it
 * loads later and pushes it down, so it is put back in place as each request settles, until the visitor does anything:
 * a tap, a key, or a scroll of their own.
 */
export function useArrival(id: string | null, visit: string) {
  const fetching = useIsFetching()
  /** This visit's state: whether it's over, and where the last scroll here left the page. */
  const arrival = useRef<{ over: boolean; y: number | null }>({ over: true, y: null })

  const settle = useCallback(() => {
    const target = id ? document.getElementById(id) : null
    const state = arrival.current
    if (!target || state.over) return
    const offTarget = Math.abs(target.getBoundingClientRect().top - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0)) > 2
    if (state.y !== null && offTarget && Math.abs(window.scrollY - state.y) > 2) {
      state.over = true // someone else scrolled
      return
    }
    target.scrollIntoView({ block: 'start' })
    state.y = window.scrollY
  }, [id])

  useEffect(() => {
    arrival.current = { over: id === null, y: null }
    if (id === null) return
    const end = () => { arrival.current.over = true }
    for (const event of INPUT_EVENTS) window.addEventListener(event, end, { passive: true })
    return () => {
      for (const event of INPUT_EVENTS) window.removeEventListener(event, end)
    }
  }, [id, visit])

  useEffect(() => {
    settle()
    // Again once what that request brought has rendered.
    const timer = setTimeout(settle, 100)
    return () => clearTimeout(timer)
  }, [settle, visit, fetching])
}
