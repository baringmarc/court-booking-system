// POST JSON { reference_code, token? } -> { checkout_url }. Starts (or resumes) a PayMongo test-mode checkout for a
// booking that is waiting for payment. Guests authenticate with the private booking token; signed-in players with
// their session. The amount always comes from the database (RESEARCH "Milestone 7", SPEC §4).
//   1. proof_target                 -> authorize and check the booking is payable (same rules as proof upload)
//      venue_settings of the booking's venue -> refuse (409 online_payments_off) unless Plotline turned online payments on
//   2. paymongo_checkout_for        -> reuse the booking's stored, still usable session
//      booking_extras of the booking (a group's: of its lead) -> one line per extra (T37.4)
//   3. create a session at PayMongo with the test key (or a fake one with PAYMONGO_MODE=stub on the local stack)
//   4. record_paymongo_checkout     -> store it; if another request stored one first, return that one
import { withSupabase } from 'npm:@supabase/server@1'
import { ProofError } from '../_shared/proof.ts'
import { callerUserId, normalizeReference, rpcError } from '../_shared/payable.ts'
import {
  checkAmountPayable,
  checkoutMode,
  checkoutRequestBody,
  extraLineItems,
  feeCentavosFor,
  groupCheckoutRequestBody,
  PAYMONGO_API,
  parseCheckoutResponse,
  stubCheckoutSession,
  toCentavos,
  type CheckoutSession,
} from '../_shared/paymongo.ts'
import { venueSiteBase } from '../_shared/venueSite.ts'
import * as Sentry from 'npm:@sentry/deno@10.76.2'
import { withSentry } from '../_shared/sentry.ts'

const unavailable = () => new ProofError('payments_unavailable', "Online payment isn't available right now. Please upload a proof instead.", 503)

async function createSession(body: unknown): Promise<CheckoutSession> {
  const key = Deno.env.get('PAYMONGO_SECRET_KEY')
  const mode = checkoutMode({ secretKey: key, mode: Deno.env.get('PAYMONGO_MODE'), supabaseUrl: Deno.env.get('SUPABASE_URL') })
  if (mode === 'stub') return stubCheckoutSession(crypto.randomUUID().replaceAll('-', ''))
  if (mode === 'unavailable') {
    // No test key (a live key counts as none: SPEC keeps PayMongo in test mode), and no local stub.
    console.error('create-paymongo-checkout: no PayMongo test key, and stub mode is off or not local')
    throw unavailable()
  }
  const res = await fetch(PAYMONGO_API, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${key!}:`)}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    // PayMongo's error details are for our logs only (their best practices); the client gets a generic message.
    console.error('PayMongo checkout failed', res.status, JSON.stringify(json?.errors ?? null))
    throw new ProofError('payments_failed', "We couldn't start the online payment. Please try again or upload a proof.", 502)
  }
  return parseCheckoutResponse(json)
}

export default {
  fetch: withSupabase({ auth: ['user', 'publishable'] }, withSentry('create-paymongo-checkout', async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ code: 'method_not_allowed', message: 'Use POST.' }, { status: 405 })
    }
    try {
      const input = (await req.json().catch(() => null)) as { reference_code?: unknown; token?: unknown } | null
      const referenceCode = normalizeReference(input?.reference_code)
      const token = typeof input?.token === 'string' && input.token.trim() ? input.token.trim() : null
      const admin = ctx.supabaseAdmin

      const target = await admin.rpc('proof_target', {
        p_reference_code: referenceCode,
        p_token: token,
        p_user_id: callerUserId(ctx),
      })
      if (target.error) throw rpcError(target.error)
      const booking = target.data?.[0]
      if (!booking) throw new ProofError('not_found', 'Booking not found.', 404)
      // A booking group (T33.2) pays once for every court: the group total, one line per court.
      const groupId = booking.booking_group_id

      // The booking's venue's online payments switch (T11.22, per venue since T12.10): Plotline turns it on once the
      // venue's PayMongo account is ready.
      const venue = await admin.from('bookings').select('venue_id, venues(slug)').eq('id', booking.booking_id).single()
      if (venue.error) throw rpcError(venue.error)
      const settings = await admin.from('venue_settings').select('online_payments_enabled').eq('venue_id', venue.data.venue_id).single()
      if (settings.error) throw rpcError(settings.error)
      if (!settings.data.online_payments_enabled) {
        throw new ProofError('online_payments_off', "Online payment isn't offered here. Please upload a proof of payment instead.", 409)
      }

      // The court price plus the extras and the booking fee (T11.12, T37.1); record_paymongo_payment checks the same amount. For a group,
      // the sum over its courts (record_paymongo_checkout refuses any other amount).
      const amountCentavos = toCentavos(groupId ? booking.group_amount_due : booking.amount_due)
      const courtCentavos = toCentavos(booking.total_amount)
      checkAmountPayable(amountCentavos)

      const existing = await admin.rpc('paymongo_checkout_for', { p_booking_id: booking.booking_id })
      if (existing.error) throw rpcError(existing.error)
      if (existing.data?.[0]) return Response.json({ checkout_url: existing.data[0].checkout_url })

      const base = venueSiteBase({
        slug: venue.data.venues?.slug,
        origin: req.headers.get('origin'),
        rootDomain: Deno.env.get('PUBLIC_ROOT_DOMAIN'),
        allowList: Deno.env.get('PUBLIC_SITE_URL'),
      })
      if (!base) {
        console.error('create-paymongo-checkout: neither PUBLIC_ROOT_DOMAIN nor PUBLIC_SITE_URL is set')
        throw unavailable()
      }
      // The checkout's extras (T37.4) are on its one booking, or for a group on its lead (T37.1). Their stored amounts
      // are part of amount_due, so they get their own lines and the fee line is what is left.
      const extrasRows = await admin
        .from('booking_extras')
        .select('name, quantity, amount')
        .eq('booking_id', groupId ? (booking.lead_booking_id ?? booking.booking_id) : booking.booking_id)
        .order('created_at')
        .order('name')
      if (extrasRows.error) throw rpcError(extrasRows.error)
      const extras = extraLineItems(extrasRows.data)
      const extrasCentavos = extras.reduce((sum, x) => sum + x.centavos, 0)

      let body: ReturnType<typeof checkoutRequestBody>
      if (groupId) {
        const courts = await admin
          .from('bookings')
          .select('reference_code, total_amount, booking_fee, courts(name)')
          .eq('booking_group_id', groupId)
          .order('during')
          .order('court_id')
        if (courts.error) throw rpcError(courts.error)
        const lines = courts.data.map((c) => ({
          label: `${c.courts?.name ?? 'Court'} · ${c.reference_code}`,
          centavos: toCentavos(c.total_amount),
        }))
        body = groupCheckoutRequestBody({
          leadBookingId: booking.lead_booking_id ?? booking.booking_id,
          referenceCode,
          courts: lines,
          extras,
          feeCentavos: feeCentavosFor({
            amountDueCentavos: amountCentavos,
            courtCentavos: lines.reduce((sum, l) => sum + l.centavos, 0),
            extrasCentavos,
          }),
          base,
        })
      } else {
        body = checkoutRequestBody({
          bookingId: booking.booking_id,
          referenceCode,
          courtCentavos,
          extras,
          feeCentavos: feeCentavosFor({ amountDueCentavos: amountCentavos, courtCentavos, extrasCentavos }),
          base,
        })
      }
      const session = await createSession(body)

      const stored = await admin.rpc('record_paymongo_checkout', {
        p_booking_id: booking.booking_id,
        p_checkout_id: session.id,
        p_checkout_url: session.checkoutUrl,
        p_amount_centavos: amountCentavos,
      })
      if (stored.error) throw rpcError(stored.error)
      return Response.json({ checkout_url: stored.data?.[0]?.checkout_url ?? session.checkoutUrl })
    } catch (e) {
      if (e instanceof ProofError) {
        return Response.json({ code: e.code, message: e.message }, { status: e.status })
      }
      console.error('create-paymongo-checkout failed', e instanceof Error ? e.message : e)
      return Response.json({ code: 'server_error', message: 'Something went wrong. Please try again.' }, { status: 500 })
    }
  }, Sentry)),
}
