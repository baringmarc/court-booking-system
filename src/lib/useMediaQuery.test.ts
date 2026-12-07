// T42.5: useMediaQuery follows window.matchMedia; false where it doesn't exist (jsdom).
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PHONE_QUERY, useMediaQuery } from './useMediaQuery'

function stubMatchMedia(initial: boolean) {
  let listener: ((e: { matches: boolean }) => void) | undefined
  const mql = {
    matches: initial,
    addEventListener: vi.fn((_type: string, l: (e: { matches: boolean }) => void) => { listener = l }),
    removeEventListener: vi.fn(),
  }
  const matchMedia = vi.fn(() => mql)
  vi.stubGlobal('matchMedia', matchMedia)
  return { mql, matchMedia, fire: (matches: boolean) => { mql.matches = matches; listener?.({ matches }) } }
}

describe('useMediaQuery (T42.5)', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('PHONE_QUERY is (max-width: 640px)', () => {
    expect(PHONE_QUERY).toBe('(max-width: 640px)')
  })

  it('returns the initial match of the query it was given', () => {
    const m = stubMatchMedia(true)
    const { result } = renderHook(() => useMediaQuery(PHONE_QUERY))
    expect(result.current).toBe(true)
    expect(m.matchMedia).toHaveBeenCalledWith('(max-width: 640px)')
  })

  it('returns false when the query does not match', () => {
    stubMatchMedia(false)
    const { result } = renderHook(() => useMediaQuery(PHONE_QUERY))
    expect(result.current).toBe(false)
  })

  it('follows the change event', () => {
    const m = stubMatchMedia(false)
    const { result } = renderHook(() => useMediaQuery(PHONE_QUERY))
    expect(result.current).toBe(false)
    act(() => m.fire(true))
    expect(result.current).toBe(true)
    act(() => m.fire(false))
    expect(result.current).toBe(false)
  })

  it('returns false when window.matchMedia is undefined', () => {
    vi.stubGlobal('matchMedia', undefined)
    const { result } = renderHook(() => useMediaQuery(PHONE_QUERY))
    expect(result.current).toBe(false)
  })
})
