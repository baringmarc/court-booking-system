// POST from pg_cron (private.kick_proof_purge, through pg_net, nightly at 02:15 UTC) or by hand: deletes payment proof
// files past retention and orphan files (T36.2, SPEC §6). The caller proves itself with the x-worker-secret header
// (PROOF_PURGE_SECRET); the body is ignored.
//   PROOF_PURGE_MODE=delete removes the files and records the expired proofs; anything else (or unset) is a dry run
//   that only counts. Replies and logs { mode, expired, orphans, removed, recorded, failedPages, capped, samples }.
import { withSupabase } from 'npm:@supabase/server@1'
import { workerAuthorized, workerSecret } from '../_shared/email.ts'
import { proofStorageAdapter, purgeMode, purgeProofs, type PurgeQueue, type PurgeRow } from '../_shared/proofPurge.ts'
import * as Sentry from 'npm:@sentry/deno@10.76.2'
import { withSentry } from '../_shared/sentry.ts'

const json = (body: unknown, status = 200) => Response.json(body, { status })
/** The .env.example value; usable on the local stack only. */
const LOCAL_PURGE_SECRET = 'proof_purge_local_dev_only'

export default {
  fetch: withSupabase({ auth: 'none' }, withSentry('purge-payment-proofs', async (req, ctx) => {
    if (req.method !== 'POST') return json({ code: 'method_not_allowed' }, 405)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const local = typeof supabaseUrl === 'string' && supabaseUrl.startsWith('http://')
    const configured = workerSecret({ secret: Deno.env.get('PROOF_PURGE_SECRET'), supabaseUrl })
    const secret = configured && (local || configured !== LOCAL_PURGE_SECRET) ? configured : null
    // Without a usable secret nobody is authorized; the reason goes to the logs only.
    if (!secret) console.error('purge-payment-proofs: PROOF_PURGE_SECRET is missing (or a local one on a deployed project)')
    if (!secret || !workerAuthorized(req.headers.get('x-worker-secret'), secret)) return json({ code: 'unauthorized' }, 401)

    const admin = ctx.supabaseAdmin
    const queue: PurgeQueue = {
      async list(limit) {
        const { data, error } = await admin.rpc('list_proof_purge', { p_limit: limit })
        if (error) throw new Error(`list_proof_purge: ${error.message}`)
        return (data ?? []) as PurgeRow[]
      },
      async finish(paymentIds) {
        const { data, error } = await admin.rpc('finish_proof_purge', { p_payment_ids: paymentIds })
        // The files are gone but the rows still name them; the next run lists them again and removing a missing
        // file is harmless, so it is recorded then.
        if (error) {
          console.error('purge-payment-proofs: finish_proof_purge failed', paymentIds.length, error.message)
          return 0
        }
        return data ?? 0
      },
    }

    try {
      const result = await purgeProofs(queue, proofStorageAdapter(admin), { mode: purgeMode(Deno.env.get('PROOF_PURGE_MODE')) })
      console.log('purge-payment-proofs:', JSON.stringify(result))
      return json(result)
    } catch (e) {
      console.error('purge-payment-proofs: run failed', e instanceof Error ? e.message : String(e))
      return json({ code: 'server_error' }, 500)
    }
  }, Sentry)),
}
