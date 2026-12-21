import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { useAuth } from '../auth/useAuth'
import { useVenueSettings } from '../catalog/hooks'
import { VenueLocation } from '../venue/VenueInfo'
import { PaymentAccountList } from './PaymentAccountList'
import { BookingSummary } from './BookingSummary'
import { CancelBooking } from './CancelBooking'
import { ChangeTimeNote } from './ChangeTimeNote'
import { playerCancel } from './cancellation'
import { groupCancelInput } from './group'
import { bookingErrorCode } from './errors'
import type { BookingDetail } from './api'
import { readGuestToken, tokenHash } from './guestLink'
import { useBooking, useCancelBooking, useStartPaymongoCheckout, useSubmitPaymentProof } from './hooks'
import { PaymongoReturnNotice, PayOnline, type PayOnlineState } from './PayOnline'
import { paymongoReturnState, readPaidParam, readReturnState, recallCheckoutStart, returnPollMs, tokenToRestore } from './paymongoReturn'
import { ProofForm } from './ProofForm'
import { ACCOUNT_PREFIX } from './proofInput'
import { useNow } from './useNow'
import { displayStatus } from './status'
import { errorMessage } from '../../lib/errors'

export function BookingPage() {
  const { ref = '' } = useParams()
  const location = useLocation()
  const { token, rewriteTo } = readGuestToken(location.search, location.hash)
  const justBooked = (location.state as { justBooked?: boolean } | null)?.justBooked === true
  // Back from PayMongo (?paid=1 or ?paid=0): a guest's token comes back from this tab's storage (SPEC §4), and the
  // return moves from the URL into history state so later copies of the link don't re-enter it.
  const paidInUrl = readPaidParam(location.search)
  const paid = paidInUrl ?? readReturnState(location.state)
  const restoredToken = tokenToRestore(ref, token, paidInUrl)
  const [returnedAt] = useState(() => Date.now())
  const [checkoutStartedAt] = useState(() => recallCheckoutStart(ref))
  // "Paid with", shared by the payment account cards and the proof form (T27.4); '' until the player picks one.
  const [paidWith, setPaidWith] = useState('')
  const { user, isAdmin, loading: authLoading } = useAuth()
  const settings = useVenueSettings()
  // Without a token, only a logged-in owner (or admin) can read the booking.
  const canLoad = token !== null || !!user
  const now = useNow()
  const elapsed = now.getTime() - returnedAt
  const booking = useBooking(canLoad ? ref : undefined, token, {
    pollMs: (b) => returnPollMs(paymongoReturnState(paid, b, elapsed, checkoutStartedAt)),
  })

  // Old ?token= links: move the token into the fragment (no server ever sees it) and keep the page state.
  if (rewriteTo) return <Navigate replace to={{ pathname: location.pathname, ...rewriteTo }} state={location.state} />
  if (paidInUrl) {
    const hash = restoredToken ? tokenHash(restoredToken) : location.hash
    const state = { ...(location.state as object | null), paymongoReturn: paidInUrl }
    return <Navigate replace to={{ pathname: location.pathname, hash }} state={state} />
  }
  const returnState = booking.data ? paymongoReturnState(paid, booking.data, elapsed, checkoutStartedAt) : null

  return (
    <section className="page narrow">
      <h1>{justBooked ? 'Booking reserved' : 'Your booking'}</h1>
      {authLoading || settings.isPending || (canLoad && booking.isPending) ? (
        <PageLoader />
      ) : !canLoad ? (
        <div className="card stack">
          <p>Log in to see this booking, or open the private link from your confirmation.</p>
          <Link to="/login" state={{ from: location.pathname }} className="btn">Log in</Link>
        </div>
      ) : settings.isError ? (
        <ErrorMessage error={settings.error} onRetry={() => settings.refetch()} />
      ) : booking.isError ? (
        bookingErrorCode(booking.error) === 'not_found' ? (
          <div className="card stack">
            <p>{errorMessage(booking.error)}</p>
            {token !== null && !user && (
              <p className="small">
                Lost your link? <Link to="/signup">Sign up</Link> or <Link to="/login">log in</Link> with the email you
                booked with, and your booking will appear in My bookings.
              </p>
            )}
            <Link to="/book" className="btn btn-outline">Book a court</Link>
          </div>
        ) : (
          <ErrorMessage error={booking.error} onRetry={() => booking.refetch()} />
        )
      ) : booking.data ? (
        <div className="stack">
          <BookingSummary
            booking={booking.data}
            paymentInstructions={settings.data.payment_instructions}
            timeZone={settings.data.timezone}
            currency={settings.data.currency}
            now={now}
            paymentNotice={<PaymongoReturnNotice state={returnState} />}
            // Not while we wait for PayMongo's confirmation (no second payment), and not for staff viewing someone
            // else's booking without its link (create-paymongo-checkout only authorizes the owner or the guest token).
            // An admin's own booking is theirs to pay. Only when Plotline has turned online payments on (T11.22).
            payOnline={!settings.data.online_payments_enabled || returnState === 'confirming'
              || (isAdmin && token === null && booking.data.user_id !== user?.id)
              ? undefined
              : <PayOnlineButton reference={booking.data.reference_code} token={token} />}
            paymentAccounts={
              <PaymentAccountList
                selectedId={paidWith.startsWith(ACCOUNT_PREFIX) ? paidWith.slice(ACCOUNT_PREFIX.length) : null}
                onSelect={(id) => setPaidWith(`${ACCOUNT_PREFIX}${id}`)}
              />
            }
            proofForm={
              // A new attempt round (after a rejection) remounts this, clearing any earlier upload error.
              <ProofUpload key={booking.data.payments.length} booking={booking.data} token={token} currency={settings.data.currency}
                method={paidWith} onMethodChange={setPaidWith} />
            }
            // Not on a cancelled booking or an expired hold: nothing is left to come back to (T47.2).
            saveLink={token !== null && !['cancelled', 'expired'].includes(displayStatus(booking.data, now)) ? <SaveLinkCard url={window.location.origin + location.pathname + location.hash} /> : undefined}
            venueLocation={<VenueLocation address={settings.data.address} mapsUrl={settings.data.maps_url} />}
            cancelSection={
              <CancelSection booking={booking.data} token={token} venueName={settings.data.name} now={now} />
            }
          />
        </div>
      ) : null}
    </section>
  )
}

function ProofUpload({ booking, token, currency, method, onMethodChange }: {
  booking: BookingDetail; token: string | null; currency: string; method: string; onMethodChange: (method: string) => void
}) {
  const submitProof = useSubmitPaymentProof(booking.reference_code, token)
  return (
    <ProofForm
      total={booking.group?.amount_due ?? booking.amount_due}
      currency={currency}
      pending={submitProof.isPending}
      error={submitProof.isError ? submitProof.error : null}
      onSubmit={(values) => submitProof.mutate(values)}
      method={method}
      onMethodChange={onMethodChange}
    />
  )
}

function PayOnlineButton({ reference, token }: { reference: string; token: string | null }) {
  const checkout = useStartPaymongoCheckout(reference, token)
  const { reset } = checkout
  // Back from PayMongo through the back/forward cache: the page is restored as it was ("Taking you to PayMongo…").
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) reset() }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [reset])
  // isSuccess: the browser is already on its way to PayMongo, so the page stays busy until it leaves (T9.11f).
  const state: PayOnlineState = checkout.isPending ? 'opening' : checkout.isSuccess ? 'redirecting' : 'idle'
  return <PayOnline state={state} error={checkout.isError ? checkout.error : null} onPay={() => checkout.mutate()} />
}

function CancelSection({ booking, token, venueName, now }: {
  booking: BookingDetail
  token: string | null
  venueName: string
  now: Date
}) {
  const { isAdmin } = useAuth()
  const cancel = useCancelBooking(booking.reference_code, token)
  // Signed in as staff (no guest link), cancel_booking applies the admin rules: reason required, until the end.
  if (isAdmin && token === null) {
    return <p className="muted small">Staff: cancel this booking from <Link to="/admin/bookings?status=all">Admin → Bookings</Link>.</p>
  }
  // A group (T33.4): cancel_booking cancels every active court, and only while every one is unpaid (T55.1).
  const target = booking.group ? groupCancelInput(booking, booking.group.bookings, now) : null
  const check = playerCancel(target ?? booking, now)
  if (check.kind === 'allowed') {
    return (
      <CancelBooking
        courts={target?.courts}
        pending={cancel.isPending}
        error={cancel.isError ? cancel.error : null}
        onCancel={(reason) => cancel.mutate({ bookingId: booking.id, reason })}
      />
    )
  }
  // Payment sent (T55.2): the venue moves or cancels it. Not once play has begun (a group: its earliest active start),
  // nor on a moved part, whose payment is covered by the booking it came from (`source = 'moved'`).
  const started = now.getTime() >= Date.parse((target ?? booking).slot_start)
  if (check.kind === 'payment_sent' && !started && booking.parent_reference_code === null) {
    return <ChangeTimeNote venueName={venueName} />
  }
  return null
}

/** Guests have no account: this private link is the only way back to the booking. */
function SaveLinkCard({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="save-link-bar" aria-labelledby="save-link-heading">
      <h2 id="save-link-heading" className="save-link-title">Save this link</h2>
      <p className="small">It's the only way back to this booking without an account. Bookmark it or copy it somewhere safe.</p>
      <div className="copy-row">
        <input readOnly value={url} aria-label="Private booking link" onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-small btn-outline" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
      </div>
      <p className="small muted">Lost it? Sign up with the email you booked with to find it in My bookings.</p>
    </section>
  )
}
