// The owner alert's send path (M56, T56.2; SPEC §8 "Owner alert"): send-emails claims the alerts that
// private.queue_owner_alerts queued (T56.1) and sends each one through the usual transport. Plain TypeScript with no Deno
// APIs, so Vitest and tsc check it with the app; send-emails passes in the RPCs, the transport and the site lookup.
import { fromFor, type OutgoingEmail, type SendResult } from './email.ts'
import { renderOwnerAlert } from './emailTemplates.ts'

/** One row of claim_owner_alerts: the counts are the venue's at claim time, one per checkout. */
export type ClaimedOwnerAlert = {
  id: string
  venue_id: string
  to_email: string
  attempts: number
  venue_name: string
  venue_slug: string
  proofs_waiting: number
  refunds_owed: number
}

/** finish_owner_alert's outcomes, as finish_email's. */
export type OwnerAlertOutcome = 'sent' | 'skipped' | 'failed' | 'deferred'

export type OwnerAlertDeps = {
  transport: 'resend' | 'mailpit' | 'disabled'
  claim: (limit: number) => Promise<ClaimedOwnerAlert[]>
  finish: (id: string, outcome: OwnerAlertOutcome, error?: string) => Promise<void>
  send: (email: OutgoingEmail, idempotencyKey: string) => Promise<SendResult>
  /** The venue's own site (venueSiteBase), or null when none can be built. */
  siteFor: (slug: string) => string | null
  /** Set when Resend's quota already stopped this run's booking emails: nothing is claimed. */
  quotaError?: string | null
  batch?: number
  maxBatches?: number
}

export type OwnerAlertRun = { sent: number; skipped: number; failed: number; deferred: number; quotaError: string | null }

/** The alert comes from Plotline, not the venue (the user's call at T56.2's plan gate), like the invite and invoice emails. */
export function ownerAlertFrom(address: string | null | undefined): string {
  return fromFor('Plotline', address)
}

/**
 * Claims due owner alerts in batches and finishes each one: skipped while email is off or when no payment is waiting any
 * more (all reviewed since it was queued), deferred once Resend's quota is used up (with the rest of the batch, and
 * nothing more is claimed), failed without a site URL or on any other send error (finish_owner_alert retries it),
 * otherwise sent. The idempotency key is the alert's id, so a retry after a lost response can't send twice.
 */
export async function sendOwnerAlerts(deps: OwnerAlertDeps): Promise<OwnerAlertRun> {
  const run: OwnerAlertRun = { sent: 0, skipped: 0, failed: 0, deferred: 0, quotaError: deps.quotaError || null }
  if (run.quotaError) return run

  const batch = deps.batch ?? 20
  const maxBatches = deps.maxBatches ?? 3
  const finish = async (id: string, outcome: OwnerAlertOutcome, error?: string) => {
    await deps.finish(id, outcome, error)
    run[outcome]++
  }

  for (let round = 0; round < maxBatches && !run.quotaError; round++) {
    const rows = await deps.claim(batch)
    for (const row of rows) {
      if (deps.transport === 'disabled') {
        await finish(row.id, 'skipped', 'Email is turned off (EMAIL_TRANSPORT=disabled).')
        continue
      }
      if (row.proofs_waiting === 0) {
        await finish(row.id, 'skipped', 'No payments waiting any more.')
        continue
      }
      if (run.quotaError) {
        await finish(row.id, 'deferred', run.quotaError)
        continue
      }
      const site = deps.siteFor(row.venue_slug)
      if (!site) {
        await finish(row.id, 'failed', 'No site URL for this venue.')
        continue
      }
      const email = renderOwnerAlert({ venueName: row.venue_name, site, proofsWaiting: row.proofs_waiting, refundsOwed: row.refunds_owed })
      const result = await deps.send({ to: row.to_email, ...email }, `owner-alert-${row.id}`)
      if (result.ok) {
        await finish(row.id, 'sent')
      } else if (result.quota) {
        run.quotaError = `Deferred: Resend's ${result.quota} quota is used up. ${result.error}`
        await finish(row.id, 'deferred', run.quotaError)
      } else {
        await finish(row.id, 'failed', result.error)
      }
    }
    if (rows.length < batch) break
  }
  return run
}
