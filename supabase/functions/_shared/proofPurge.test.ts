// T36.2: the payment-proof purge worker. Pure logic over an in-memory queue and Storage (no network).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_PURGE_CAP, PROOF_BUCKET, PURGE_PAGE, purgeMode, purgeProofs,
  type PurgeQueue, type PurgeRow, type PurgeStorage,
} from './proofPurge.ts'

function expired(n: number): PurgeRow {
  return { kind: 'expired', payment_id: `pay-${n}`, path: `v/b/expired-${n}.jpg` }
}
function orphan(n: number): PurgeRow {
  return { kind: 'orphan', payment_id: null, path: `v/b/orphan-${n}.jpg` }
}

/** A queue that returns `rows` (sliced to the asked limit) and records each finish call. */
function fakeQueue(rows: PurgeRow[]) {
  const list = vi.fn(async (limit: number) => rows.slice(0, limit))
  const finish = vi.fn(async (ids: string[]) => ids.length)
  const queue: PurgeQueue = { list, finish }
  return { queue, list, finish }
}

/** Storage whose remove call number `n` (1-based) fails when `failCalls` has it. */
function fakeStorage(failCalls: number[] = []) {
  let n = 0
  const remove = vi.fn(async (...args: [string, string[]]) => {
    void args
    n += 1
    return { error: failCalls.includes(n) ? { message: `boom ${n}` } : null }
  })
  const storage: PurgeStorage = { remove }
  return { storage, remove }
}

describe('constants', () => {
  it('uses the payment-proofs bucket, pages of 100 and a default cap of 1000', () => {
    expect(PROOF_BUCKET).toBe('payment-proofs')
    expect(PURGE_PAGE).toBe(100)
    expect(DEFAULT_PURGE_CAP).toBe(1000)
  })
})

describe('purgeMode', () => {
  it('is delete only for exactly "delete" (trimmed, case-insensitive)', () => {
    expect(purgeMode('delete')).toBe('delete')
    expect(purgeMode('  DeLeTe ')).toBe('delete')
  })
  it('defaults to dry-run for missing, empty or anything else', () => {
    expect(purgeMode(undefined)).toBe('dry-run')
    expect(purgeMode(null)).toBe('dry-run')
    expect(purgeMode('')).toBe('dry-run')
    expect(purgeMode('   ')).toBe('dry-run')
    expect(purgeMode('dry-run')).toBe('dry-run')
    expect(purgeMode('deleted')).toBe('dry-run')
    expect(purgeMode('true')).toBe('dry-run')
  })
})

describe('purgeProofs', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
  })

  it('dry run removes nothing, records nothing and counts both kinds', async () => {
    const rows = [expired(1), expired(2), expired(3), orphan(1), orphan(2)]
    const { queue, list, finish } = fakeQueue(rows)
    const { storage, remove } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'dry-run' })
    expect(remove).not.toHaveBeenCalled()
    expect(finish).not.toHaveBeenCalled()
    expect(list).toHaveBeenCalledTimes(1)
    expect(out).toMatchObject({ mode: 'dry-run', expired: 3, orphans: 2, removed: 0, recorded: 0, failedPages: 0, capped: false })
  })

  it('asks list for the default cap once when no cap is given', async () => {
    const { queue, list } = fakeQueue([])
    const { storage } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(list).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledWith(DEFAULT_PURGE_CAP)
    expect(out).toMatchObject({ expired: 0, orphans: 0, removed: 0, recorded: 0, failedPages: 0, capped: false })
  })

  it('delete removes 250 rows in three pages of 100, 100 and 50 from the payment-proofs bucket', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => expired(i))
    const { queue, finish } = fakeQueue(rows)
    const { storage, remove } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(remove).toHaveBeenCalledTimes(3)
    expect(remove.mock.calls.map(c => c[0])).toEqual(['payment-proofs', 'payment-proofs', 'payment-proofs'])
    expect(remove.mock.calls.map(c => c[1].length)).toEqual([100, 100, 50])
    expect(remove.mock.calls.flatMap(c => c[1])).toEqual(rows.map(r => r.path))
    expect(finish).toHaveBeenCalledTimes(3)
    expect(out).toMatchObject({ mode: 'delete', expired: 250, orphans: 0, removed: 250, recorded: 250, failedPages: 0 })
  })

  it('records only the expired payment ids of a page, never null ids or orphans', async () => {
    const rows = [expired(1), orphan(1), expired(2), orphan(2)]
    const { queue, finish } = fakeQueue(rows)
    const { storage, remove } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove.mock.calls[0][1]).toEqual(rows.map(r => r.path))
    expect(finish).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledWith(['pay-1', 'pay-2'])
    expect(out).toMatchObject({ expired: 2, orphans: 2, removed: 4, recorded: 2 })
  })

  it('an orphan-only page removes the files and makes no finish call', async () => {
    const { queue, finish } = fakeQueue([orphan(1), orphan(2)])
    const { storage, remove } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(remove).toHaveBeenCalledTimes(1)
    expect(finish).not.toHaveBeenCalled()
    expect(out).toMatchObject({ expired: 0, orphans: 2, removed: 2, recorded: 0 })
  })

  it('a failed page records nothing for that page, logs, and later pages are still tried', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => expired(i))
    const { queue, finish } = fakeQueue(rows)
    const { storage, remove } = fakeStorage([2]) // the second page (rows 100-199) fails
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(remove).toHaveBeenCalledTimes(3)
    expect(finish).toHaveBeenCalledTimes(2)
    const recordedIds = finish.mock.calls.flatMap(c => c[0])
    expect(recordedIds).toHaveLength(150)
    expect(recordedIds).toContain('pay-0')
    expect(recordedIds).toContain('pay-99')
    expect(recordedIds).not.toContain('pay-100')
    expect(recordedIds).not.toContain('pay-199')
    expect(recordedIds).toContain('pay-200')
    expect(errorSpy).toHaveBeenCalled()
    expect(out).toMatchObject({ failedPages: 1, removed: 150, recorded: 150 })
  })

  it('does not throw when every remove fails', async () => {
    const { queue, finish } = fakeQueue([expired(1), orphan(1)])
    const { storage } = fakeStorage([1])
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(finish).not.toHaveBeenCalled()
    expect(out).toMatchObject({ failedPages: 1, removed: 0, recorded: 0 })
  })

  it('sums what finish returned into recorded', async () => {
    const { queue, finish } = fakeQueue([expired(1), expired(2), expired(3)])
    finish.mockResolvedValueOnce(2) // one row was already recorded elsewhere
    const { storage } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'delete' })
    expect(out.recorded).toBe(2)
    expect(out.removed).toBe(3)
  })

  it('a list error propagates', async () => {
    const queue: PurgeQueue = {
      list: async () => { throw new Error('list failed') },
      finish: async () => 0,
    }
    const { storage, remove } = fakeStorage()
    await expect(purgeProofs(queue, storage, { mode: 'delete' })).rejects.toThrow('list failed')
    expect(remove).not.toHaveBeenCalled()
  })

  it('passes the cap to list, handles only cap rows and reports capped', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => expired(i))
    const { queue, list } = fakeQueue(rows)
    const { storage, remove } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'delete', cap: 5 })
    expect(list).toHaveBeenCalledWith(5)
    expect(remove.mock.calls.flatMap(c => c[1])).toHaveLength(5)
    expect(out).toMatchObject({ expired: 5, removed: 5, recorded: 5, capped: true })
  })

  it('capped is false when the list returns fewer rows than the cap', async () => {
    const { queue } = fakeQueue([expired(1), expired(2)])
    const { storage } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'dry-run', cap: 5 })
    expect(out.capped).toBe(false)
  })

  it('capped is true when the list returns exactly cap rows', async () => {
    const { queue } = fakeQueue([expired(1), expired(2)])
    const { storage } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'dry-run', cap: 2 })
    expect(out.capped).toBe(true)
  })

  it('samples hold at most 5 paths, in list order', async () => {
    const rows = Array.from({ length: 9 }, (_, i) => expired(i))
    const { queue } = fakeQueue(rows)
    const { storage } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'dry-run' })
    expect(out.samples).toEqual(rows.slice(0, 5).map(r => r.path))
  })

  it('samples hold every path when there are fewer than 5', async () => {
    const rows = [expired(1), orphan(1)]
    const { queue } = fakeQueue(rows)
    const { storage } = fakeStorage()
    const out = await purgeProofs(queue, storage, { mode: 'dry-run' })
    expect(out.samples).toEqual(rows.map(r => r.path))
  })
})
