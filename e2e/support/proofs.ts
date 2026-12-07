// H29: payment-proof storage helpers for e2e setup and teardown. Everything goes through the Storage API
// (a SQL delete on storage.objects would orphan the files' metadata).
import { serviceClient } from './helpers.ts'

const BUCKET = 'payment-proofs'
const PAGE = 1000

/** Top-level folders of the bucket (one per booking). A folder entry has no id. */
export async function proofFolders() {
  const storage = serviceClient().storage.from(BUCKET)
  const folders: string[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await storage.list('', { limit: PAGE, offset })
    if (error) throw error
    folders.push(...data.filter((e) => e.id === null).map((e) => e.name))
    if (data.length < PAGE) return folders
  }
}

/**
 * Removes the files in folders that were not there before the run and that no payment points at, then returns how many.
 * Run after the tagged bookings are deleted: a file a surviving payment references is real data and stays.
 */
export async function sweepNewProofFiles(before: readonly string[]) {
  const service = serviceClient()
  const storage = service.storage.from(BUCKET)
  const known = new Set(before)
  let removed = 0
  for (const folder of (await proofFolders()).filter((f) => !known.has(f))) {
    const { data: files, error: listError } = await storage.list(folder, { limit: PAGE })
    if (listError) throw listError
    // Per folder, so the lookup never meets PostgREST's row cap (a folder holds a few files at most).
    const { data: payments, error } = await service.from('payments').select('storage_path').like('storage_path', `${folder}/%`)
    if (error) throw error
    const referenced = new Set((payments ?? []).map((p) => p.storage_path))
    const orphans = (files ?? []).map((f) => `${folder}/${f.name}`).filter((path) => !referenced.has(path))
    if (!orphans.length) continue
    const { error: removeError } = await storage.remove(orphans)
    if (removeError) throw removeError
    removed += orphans.length
  }
  return removed
}
