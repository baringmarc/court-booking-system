import { useCallback, useSyncExternalStore } from 'react'

/** The phone layout's breakpoint, the same as the CSS's `@media (max-width: 640px)` (T42.5). */
export const PHONE_QUERY = '(max-width: 640px)'

/** Whether the media query matches now, following its changes; false where `window.matchMedia` doesn't exist. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    if (typeof window.matchMedia !== 'function') return () => {}
    const list = window.matchMedia(query)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return useSyncExternalStore(subscribe, () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches, () => false)
}
