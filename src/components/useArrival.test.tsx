// T57.5: while a page is still arriving at its target, the browser's scroll anchoring is off (on <body>: Chrome ignores it
// on <html>), so content loading inside the target can't carry the page past it. It comes back as soon as the arrival ends.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useArrival } from './useArrival'

const anchoring = () => document.body.style.overflowAnchor
const originalScrollIntoView = Element.prototype.scrollIntoView
const intoView = vi.fn()
let target: HTMLElement

beforeEach(() => {
  vi.useFakeTimers()
  intoView.mockReset()
  Element.prototype.scrollIntoView = intoView
  document.body.style.overflowAnchor = ''
  target = document.createElement('section')
  target.id = 'book'
  document.body.append(target)
})
afterEach(() => {
  target.remove()
  Element.prototype.scrollIntoView = originalScrollIntoView
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function arrive(id: string | null = 'book') {
  const client = new QueryClient()
  return renderHook((props: { id: string | null; visit: string }) => useArrival(props.id, props.visit), {
    initialProps: { id, visit: 'first' },
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
}

describe('useArrival scroll anchoring (T57.5)', () => {
  it('is off while the page is arriving, also after the target is put back in place', () => {
    arrive()
    expect(anchoring()).toBe('none')
    vi.advanceTimersByTime(200)
    expect(intoView).toHaveBeenCalled()
    expect(anchoring()).toBe('none')
  })

  it.each(['pointerDown', 'touchStart', 'wheel', 'keyDown'] as const)('comes back on the visitor’s %s', (event) => {
    arrive()
    expect(anchoring()).toBe('none')
    fireEvent[event](window)
    expect(anchoring()).toBe('')
  })

  it('comes back when someone else’s scroll ends the arrival, and the page is not pulled back', () => {
    arrive()
    expect(anchoring()).toBe('none')
    intoView.mockReset()
    // The target is no longer at the top, and the page is not where the hook left it.
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 500 } as DOMRect)
    vi.stubGlobal('scrollY', 300)
    vi.advanceTimersByTime(100)
    expect(anchoring()).toBe('')
    expect(intoView).not.toHaveBeenCalled()
  })

  it('comes back when the page is left', () => {
    const { unmount } = arrive()
    expect(anchoring()).toBe('none')
    unmount()
    expect(anchoring()).toBe('')
  })

  it('comes back on going to a page with no target, and is off again on the next arrival', () => {
    const { rerender } = arrive()
    expect(anchoring()).toBe('none')
    rerender({ id: null, visit: 'home' })
    expect(anchoring()).toBe('')
    rerender({ id: 'book', visit: 'again' })
    expect(anchoring()).toBe('none')
  })

  it('is never turned off where there is no target (/)', () => {
    arrive(null)
    vi.advanceTimersByTime(200)
    expect(anchoring()).toBe('')
    expect(intoView).not.toHaveBeenCalled()
  })
})
