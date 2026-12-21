// T56.2: sendOwnerAlerts, the send path of the owner alert (SPEC §8 "Owner alert"): fakes for claim, finish and send.
import { describe, expect, it, vi } from 'vitest'
import { sendEmail, type OutgoingEmail, type SendResult } from './email.ts'
import { sendOwnerAlerts, ownerAlertFrom, type ClaimedOwnerAlert, type OwnerAlertDeps, type OwnerAlertOutcome } from './ownerAlerts.ts'

const alert = (n: number, over: Partial<ClaimedOwnerAlert> = {}): ClaimedOwnerAlert => ({
  id: `a${n}`, venue_id: `v${n}`, to_email: `owner${n}@example.com`, attempts: 1,
  venue_name: `Venue ${n}`, venue_slug: `venue-${n}`, proofs_waiting: 2, refunds_owed: 0, ...over,
})

type Finish = [string, OwnerAlertOutcome, string | undefined]

function setup(batches: ClaimedOwnerAlert[][], over: Partial<OwnerAlertDeps> = {}, results: (SendResult | ((e: OutgoingEmail) => SendResult))[] = []) {
  const finished: Finish[] = []
  const sent: { email: OutgoingEmail; key: string }[] = []
  const claim = vi.fn(async (limit: number) => { void limit; return batches.shift() ?? [] })
  const deps: OwnerAlertDeps = {
    transport: 'mailpit',
    claim,
    finish: async (id, outcome, error) => { finished.push([id, outcome, error]) },
    send: async (email, key) => {
      sent.push({ email, key })
      const r = results.shift() ?? { ok: true }
      return typeof r === 'function' ? r(email) : r
    },
    siteFor: (slug) => `https://${slug}.plotline.fit`,
    ...over,
  }
  return { deps, finished, sent, claim }
}

const QUOTA = (error: string, quota: 'daily' | 'monthly' = 'daily') => ({ ok: false as const, error, quota })

describe('sendOwnerAlerts (T56.2)', () => {
  it('sends a claimed alert to its owner with the rendered email and the owner-alert-<id> idempotency key, then finishes it sent', async () => {
    const { deps, finished, sent } = setup([[alert(1, { proofs_waiting: 1, refunds_owed: 2 })]])
    const run = await sendOwnerAlerts(deps)
    expect(sent).toHaveLength(1)
    expect(sent[0].key).toBe('owner-alert-a1')
    expect(sent[0].email.to).toBe('owner1@example.com')
    expect(sent[0].email.subject).toBe('You have 1 payment waiting for confirmation at Venue 1')
    expect(sent[0].email.text).toContain('Review payments: https://venue-1.plotline.fit/admin/bookings')
    expect(sent[0].email.text).toContain('2 refunds owed.')
    expect(finished).toEqual([['a1', 'sent', undefined]])
    expect(run).toEqual({ sent: 1, skipped: 0, failed: 0, deferred: 0, quotaError: null })
  })

  it('counts a send that answers ok with a note as sent', async () => {
    const { deps, finished } = setup([[alert(1)]], {}, [{ ok: true, note: 'Resend 409 (already sent with this key): x' }])
    const run = await sendOwnerAlerts(deps)
    expect(finished).toEqual([['a1', 'sent', undefined]])
    expect(run.sent).toBe(1)
  })

  it('skips an alert whose count is zero, never calls send, with the reason', async () => {
    const { deps, finished, sent } = setup([[alert(1, { proofs_waiting: 0 })]])
    const run = await sendOwnerAlerts(deps)
    expect(sent).toEqual([])
    expect(finished).toEqual([['a1', 'skipped', 'No payments waiting any more.']])
    expect(run).toEqual({ sent: 0, skipped: 1, failed: 0, deferred: 0, quotaError: null })
  })

  it('skips every alert while the transport is disabled, even a zero count, and sends nothing', async () => {
    const { deps, finished, sent } = setup([[alert(1), alert(2, { proofs_waiting: 0 })]], { transport: 'disabled' })
    const run = await sendOwnerAlerts(deps)
    expect(sent).toEqual([])
    expect(finished).toEqual([
      ['a1', 'skipped', 'Email is turned off (EMAIL_TRANSPORT=disabled).'],
      ['a2', 'skipped', 'Email is turned off (EMAIL_TRANSPORT=disabled).'],
    ])
    expect(run.skipped).toBe(2)
  })

  it('fails an alert for a venue with no site URL, sending nothing for it', async () => {
    const { deps, finished, sent } = setup([[alert(1), alert(2)]], { siteFor: (slug) => (slug === 'venue-1' ? null : 'https://x.plotline.fit') })
    const run = await sendOwnerAlerts(deps)
    expect(sent).toHaveLength(1)
    expect(sent[0].key).toBe('owner-alert-a2')
    expect(finished).toEqual([['a1', 'failed', 'No site URL for this venue.'], ['a2', 'sent', undefined]])
    expect(run).toMatchObject({ sent: 1, failed: 1 })
  })

  it('fails an alert on any other send error and carries on with the next', async () => {
    const { deps, finished } = setup([[alert(1), alert(2)]], {}, [{ ok: false, error: 'Resend 500: boom' }, { ok: true }])
    const run = await sendOwnerAlerts(deps)
    expect(finished).toEqual([['a1', 'failed', 'Resend 500: boom'], ['a2', 'sent', undefined]])
    expect(run).toEqual({ sent: 1, skipped: 0, failed: 1, deferred: 0, quotaError: null })
  })

  it('on a quota 429 defers that alert and the rest of the batch with the quota message, and claims no more', async () => {
    const message = "Deferred: Resend's daily quota is used up. Resend 429: daily_quota_exceeded"
    const { deps, finished, sent, claim } = setup(
      [[alert(1), alert(2), alert(3)], [alert(4)]],
      { batch: 3 },
      [{ ok: true }, QUOTA('Resend 429: daily_quota_exceeded')],
    )
    const run = await sendOwnerAlerts(deps)
    expect(sent.map((s) => s.key)).toEqual(['owner-alert-a1', 'owner-alert-a2'])
    expect(finished).toEqual([['a1', 'sent', undefined], ['a2', 'deferred', message], ['a3', 'deferred', message]])
    expect(claim).toHaveBeenCalledTimes(1)
    expect(run).toEqual({ sent: 1, skipped: 0, failed: 0, deferred: 2, quotaError: message })
  })

  it('names a monthly quota in the deferral message', async () => {
    const { deps, finished, sent } = setup([[alert(1)]], {}, [QUOTA('Resend 429: monthly_quota_exceeded', 'monthly')])
    const run = await sendOwnerAlerts(deps)
    expect(finished).toEqual([['a1', 'deferred', "Deferred: Resend's monthly quota is used up. Resend 429: monthly_quota_exceeded"]])
    expect(sent).toHaveLength(1)
    expect(run.quotaError).toBe("Deferred: Resend's monthly quota is used up. Resend 429: monthly_quota_exceeded")
  })

  it('still skips a zero-count alert after a quota error earlier in the batch', async () => {
    const message = "Deferred: Resend's daily quota is used up. q"
    const { deps, finished, sent } = setup([[alert(1), alert(2, { proofs_waiting: 0 }), alert(3)]], {}, [QUOTA('q')])
    const run = await sendOwnerAlerts(deps)
    expect(sent).toHaveLength(1)
    expect(finished).toEqual([['a1', 'deferred', message], ['a2', 'skipped', 'No payments waiting any more.'], ['a3', 'deferred', message]])
    expect(run).toMatchObject({ deferred: 2, skipped: 1, sent: 0 })
  })

  it('claims nothing when the booking emails already hit the quota, and returns that message', async () => {
    const { deps, finished, sent, claim } = setup([[alert(1)]], { quotaError: "Deferred: Resend's daily quota is used up. x" })
    const run = await sendOwnerAlerts(deps)
    expect(claim).not.toHaveBeenCalled()
    expect(sent).toEqual([])
    expect(finished).toEqual([])
    expect(run).toEqual({ sent: 0, skipped: 0, failed: 0, deferred: 0, quotaError: "Deferred: Resend's daily quota is used up. x" })
  })

  it('claims in batches of 20 by default, up to 3 batches, stopping at a short batch', async () => {
    const full = (from: number) => Array.from({ length: 20 }, (_, i) => alert(from + i))
    const a = setup([full(0), full(20), full(40), full(60)])
    const runA = await sendOwnerAlerts(a.deps)
    expect(a.claim).toHaveBeenCalledTimes(3)
    expect(a.claim).toHaveBeenCalledWith(20)
    expect(runA.sent).toBe(60)

    const b = setup([full(0), [alert(99)], full(100)])
    const runB = await sendOwnerAlerts(b.deps)
    expect(b.claim).toHaveBeenCalledTimes(2)
    expect(runB.sent).toBe(21)
  })

  it('honours batch and maxBatches', async () => {
    const { deps, claim } = setup([[alert(1), alert(2)], [alert(3), alert(4)], [alert(5), alert(6)]], { batch: 2, maxBatches: 2 })
    const run = await sendOwnerAlerts(deps)
    expect(claim).toHaveBeenCalledTimes(2)
    expect(claim).toHaveBeenCalledWith(2)
    expect(run.sent).toBe(4)
  })

  it('claims once and returns zeros when nothing is waiting', async () => {
    const { deps, claim } = setup([])
    expect(await sendOwnerAlerts(deps)).toEqual({ sent: 0, skipped: 0, failed: 0, deferred: 0, quotaError: null })
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it('rejects with the error when claim throws', async () => {
    const { deps } = setup([], { claim: async () => { throw new Error('claim failed') } })
    await expect(sendOwnerAlerts(deps)).rejects.toThrow('claim failed')
  })

  it('defers through the real sendEmail when Resend answers 429 daily_quota_exceeded', async () => {
    const body = '{"statusCode":429,"name":"daily_quota_exceeded","message":"You have reached your daily email sending quota."}'
    const fetchFn = vi.fn().mockResolvedValue({ ok: false, status: 429, text: async () => body })
    const { deps, finished } = setup([[alert(1), alert(2)]], {
      send: (email, key) => sendEmail(fetchFn, 'resend', { resendKey: 're_1', from: 'Plotline <bookings@mail.plotline.fit>' }, email, key),
    })
    const run = await sendOwnerAlerts(deps)
    const message = `Deferred: Resend's daily quota is used up. Resend 429: ${body}`
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(finished).toEqual([['a1', 'deferred', message], ['a2', 'deferred', message]])
    expect(run).toMatchObject({ deferred: 2, sent: 0, quotaError: message })
  })
})

describe('ownerAlertFrom (T56.2)', () => {
  it('is Plotline with the address part of EMAIL_FROM', () => {
    expect(ownerAlertFrom('Claudex Courts <bookings@mail.plotline.fit>')).toBe('Plotline <bookings@mail.plotline.fit>')
    expect(ownerAlertFrom('bookings@mail.plotline.fit')).toBe('Plotline <bookings@mail.plotline.fit>')
  })
})
