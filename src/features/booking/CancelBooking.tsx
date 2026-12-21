import { useEffect, useRef, useState, type FormEvent } from 'react'
import { bookingErrorMessage } from './errors'

type Props = {
  pending: boolean
  error: unknown
  onCancel: (reason: string) => void
  /** The active courts a group's cancel covers (T33.4): above 1 the copy says it cancels them all. */
  courts?: number
}

/**
 * Cancel button with a confirmation step for guests and owners. Shown only while the booking is unpaid (T55.2): once
 * payment is sent the page shows ChangeTimeNote instead.
 */
export function CancelBooking({ pending, error, onCancel, courts = 1 }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const reasonField = useRef<HTMLTextAreaElement>(null)
  // Opening the confirmation puts the player in the reason field.
  useEffect(() => {
    if (confirming) reasonField.current?.focus()
  }, [confirming])

  const all = courts > 1

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    onCancel(reason)
  }

  return (
    <section className="card stack" aria-labelledby="cancel-heading">
      <h2 id="cancel-heading" className="card-head">Need to cancel?</h2>
      <p className="small muted">You can cancel online until you send payment.</p>
      {all && <p className="small">This cancels all {courts} bookings.</p>}
      {error != null && <div className="alert alert-error" role="alert"><p>{bookingErrorMessage(error)}</p></div>}
      {confirming ? (
        <form className="stack" onSubmit={handleSubmit}>
          <p className="small">
            {all ? `Cancel all ${courts} bookings?` : 'Cancel this booking?'} The times will be released for others to book.
          </p>
          <div className="field">
            <label htmlFor="cancel-reason">Reason (optional)</label>
            <textarea id="cancel-reason" ref={reasonField} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-danger" disabled={pending}>
              {pending ? 'Cancelling…' : all ? 'Yes, cancel all bookings' : 'Yes, cancel booking'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setConfirming(false)}>
              Keep booking
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button type="button" className="btn btn-outline" onClick={() => setConfirming(true)}>{all ? 'Cancel all bookings' : 'Cancel booking'}</button>
        </div>
      )}
    </section>
  )
}
