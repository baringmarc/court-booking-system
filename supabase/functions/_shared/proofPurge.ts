// The payment-proof retention purge (T36.2, SPEC §6). list_proof_purge (T36.1) names the expired proofs (booking
// ended over 60 days ago, not pending, no owed refund) and the orphan files (no payment points to them, over 24 hours
// old); this removes them through the Storage API (never by deleting storage.objects rows) and records the expired
// ones with finish_proof_purge. Pure over the two interfaces below, so it can be tested without a network. Keep the
// syntax erasable.

export type PurgeRow = { kind: 'expired' | 'orphan'; payment_id: string | null; path: string }

export type PurgeQueue = {
  /** rpc list_proof_purge({ p_limit }): expired rows first, then orphans. */
  list(limit: number): Promise<PurgeRow[]>
  /** rpc finish_proof_purge({ p_payment_ids }): rows changed (it re-checks the rule). */
  finish(paymentIds: string[]): Promise<number>
}

export type PurgeStorage = {
  remove(bucket: string, paths: string[]): Promise<{ error: { message: string } | null }>
}

export type PurgeMode = 'dry-run' | 'delete'

export type PurgeResult = {
  mode: PurgeMode
  expired: number
  orphans: number
  removed: number
  recorded: number
  failedPages: number
  capped: boolean
  samples: string[]
}

export const PROOF_BUCKET = 'payment-proofs'
/** Paths per Storage remove call. */
export const PURGE_PAGE = 100
/** Rows handled per run, so a large first backlog finishes over several nights. */
export const DEFAULT_PURGE_CAP = 1000
const SAMPLES = 5

/** `delete` only when the variable says exactly that; anything else (missing, empty, a typo) is a dry run. */
export function purgeMode(value: string | null | undefined): PurgeMode {
  return value?.trim().toLowerCase() === 'delete' ? 'delete' : 'dry-run'
}

type StorageClient = {
  storage: { from(bucket: string): { remove(paths: string[]): Promise<{ error: { message: string } | null }> } }
}

/** Storage through a supabase-js client (the service-role client in the function). */
export function proofStorageAdapter(client: StorageClient): PurgeStorage {
  return {
    async remove(bucket, paths) {
      const { error } = await client.storage.from(bucket).remove(paths)
      return { error: error ? { message: error.message } : null }
    },
  }
}

/**
 * Lists up to `cap` rows once. A dry run only counts them. Delete mode removes them in pages of PURGE_PAGE and, after
 * a page's remove succeeds, records that page's expired payments (orphans have no row). A failed page is logged and
 * recorded nothing, so its proofs keep their storage_path and come back next run. A list error throws.
 */
export async function purgeProofs(queue: PurgeQueue, storage: PurgeStorage, opts: { mode: PurgeMode; cap?: number }): Promise<PurgeResult> {
  const cap = opts.cap ?? DEFAULT_PURGE_CAP
  const rows = (await queue.list(cap)).slice(0, cap)
  const result: PurgeResult = {
    mode: opts.mode,
    expired: rows.filter((r) => r.kind === 'expired').length,
    orphans: rows.filter((r) => r.kind === 'orphan').length,
    removed: 0,
    recorded: 0,
    failedPages: 0,
    capped: rows.length >= cap,
    samples: rows.slice(0, SAMPLES).map((r) => r.path),
  }
  if (opts.mode !== 'delete') return result

  for (let i = 0; i < rows.length; i += PURGE_PAGE) {
    const page = rows.slice(i, i + PURGE_PAGE)
    const { error } = await storage.remove(PROOF_BUCKET, page.map((r) => r.path))
    if (error) {
      result.failedPages += 1
      console.error('purge-payment-proofs: remove failed', page.length, error.message)
      continue
    }
    result.removed += page.length
    const ids = page.flatMap((r) => (r.kind === 'expired' && r.payment_id ? [r.payment_id] : []))
    if (ids.length > 0) result.recorded += await queue.finish(ids)
  }
  return result
}
