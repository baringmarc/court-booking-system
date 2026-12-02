// T41.1: fetchIsPlatformAdmin lives in the auth feature (console re-exports it).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  row: null as unknown,
  error: null as { message: string } | null,
  tables: [] as string[],
  selects: [] as string[],
  eqs: [] as [string, unknown][],
}))

vi.mock('../../lib/supabase', () => {
  const chain: Record<string, unknown> = {}
  chain.select = (s: string) => { h.selects.push(s); return chain }
  chain.eq = (c: string, v: unknown) => { h.eqs.push([c, v]); return chain }
  chain.maybeSingle = () => Promise.resolve({ data: h.error ? null : h.row, error: h.error })
  return { supabase: { from: (t: string) => { h.tables.push(t); return chain } } }
})

import { fetchIsPlatformAdmin } from './api'
import { fetchIsPlatformAdmin as fromConsole } from '../console/api'

beforeEach(() => {
  h.row = null
  h.error = null
  for (const a of [h.tables, h.selects, h.eqs]) a.length = 0
})

describe('fetchIsPlatformAdmin in auth/api (T41.1)', () => {
  it("is true when the user's own platform_admins row exists", async () => {
    h.row = { user_id: 'u1' }
    await expect(fetchIsPlatformAdmin('u1')).resolves.toBe(true)
    expect(h.tables).toEqual(['platform_admins'])
    expect(h.eqs).toContainEqual(['user_id', 'u1'])
  })

  it('is false when there is no row', async () => {
    await expect(fetchIsPlatformAdmin('u1')).resolves.toBe(false)
  })

  it('throws when the read fails', async () => {
    h.error = { message: 'boom' }
    await expect(fetchIsPlatformAdmin('u1')).rejects.toBeTruthy()
  })

  it('console/api re-exports the same function', () => {
    expect(fromConsole).toBe(fetchIsPlatformAdmin)
  })
})
