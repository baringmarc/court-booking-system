import { useMemo, useState, type FormEvent } from 'react'
import { formatHour, formatMoney } from '../../lib/format'
import { normalizePhMobile, PHONE_ERROR } from '../../lib/phone'
import { hourInZone } from '../../lib/time'
import { bookingErrorMessage } from '../booking/errors'
import { METHOD_LABELS } from '../booking/proofInput'
import { reconcileSelection, removeRun, selectionRuns, summarizeSelection, toggleSlot, TOO_MANY_RUNS_MESSAGE, type RunSummary, type Selection, type Slot } from '../booking/selection'
import { SlotGrid } from '../booking/SlotGrid'
import type { Court } from '../catalog/api'
import type { WalkInGroupInput, WalkInInput } from './api'
import { isWalkInStartable } from './dashboard'

const METHODS = ['cash', 'gcash', 'maya', 'bank_transfer'] as const

type Props = {
  courts: Court[]
  /** Today's availability, per court, sorted by start. */
  slotsByCourt: Map<string, Slot[]>
  now: Date
  timeZone: string
  /** The operating date the form books on; after-midnight times are marked (T9.10). */
  date?: string
  currency: string
  pending: boolean
  error: unknown
  /** One run is a plain walk-in; two or more are one walk-in group (T49.2). */
  onSubmit: (input: WalkInInput | WalkInGroupInput) => void
}

/**
 * Counter walk-ins for today (SPEC §5.8), picked on the /book tap grid over any courts and times (T49.2). The hour in
 * progress is pickable and marked "now". The server re-checks every rule and computes the booking total.
 */
export function WalkInForm({ courts, slotsByCourt, now, timeZone, currency, pending, error, onSubmit, date }: Props) {
  const [selection, setSelection] = useState<Selection>([])
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash')
  const [amountOverride, setAmountOverride] = useState<string | null>(null)
  const [reference, setReference] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  // The grid only lets free slots be tapped: the hour in progress (status 'past' until it ends) is offered as free.
  const gridSlots = useMemo(() => {
    const map = new Map<string, Slot[]>()
    for (const [courtId, slots] of slotsByCourt) {
      map.set(courtId, slots.map((s) => (s.status === 'past' && isWalkInStartable(s, now) ? { ...s, status: 'free' as const } : s)))
    }
    return map
  }, [slotsByCourt, now])
  const times = useMemo(
    () => [...new Set(courts.flatMap((c) => (gridSlots.get(c.id) ?? []).map((s) => s.slot_start)))].sort(),
    [courts, gridSlots],
  )
  const isNow = (s: Slot) => Date.parse(s.slot_start) <= now.getTime() && now.getTime() < Date.parse(s.slot_end)

  // A refetch (or the clock) can take a picked slot away: derive the live selection instead of syncing state.
  const active = reconcileSelection(selection, gridSlots).selection
  const summary = summarizeSelection(active, gridSlots)
  const runs = summary?.runs ?? []
  const total = summary?.total ?? 0
  // The amount follows the total until the admin types their own (e.g. a discount).
  const amount = amountOverride ?? (runs.length ? String(total) : '')
  const courtName = (id: string) => courts.find((c) => c.id === id)?.name ?? ''
  const hour = (iso: string) => formatHour(hourInZone(iso, timeZone))
  const runText = (run: RunSummary) => `${courtName(run.courtId)} · ${hour(run.start)}–${hour(run.end)}`

  function toggle(slot: Slot) {
    const result = toggleSlot(active, slot, gridSlots)
    if (result.refused) return setFormError(TOO_MANY_RUNS_MESSAGE)
    setFormError(null)
    setSelection(result.selection)
  }

  function remove(index: number) {
    setFormError(null)
    setSelection(removeRun(active, selectionRuns(active, gridSlots)[index]))
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const value = Number(amount)
    if (runs.length === 0) return setFormError('Choose a court and a start time.')
    if (!name.trim()) return setFormError('Enter the customer’s name.')
    const mobile = normalizePhMobile(phone)
    if (mobile === 'invalid') return setFormError(PHONE_ERROR)
    if (!amount.trim() || !Number.isFinite(value) || value < 0) return setFormError('Enter the amount received.')
    setFormError(null)
    const details = { name: name.trim(), phone: mobile ?? '', method, amount: value, referenceNumber: reference.trim() }
    const items = runs.map((r) => ({ courtId: r.courtId, start: r.start, slots: r.slots }))
    onSubmit(items.length === 1 ? { ...items[0], ...details } : { items, ...details })
  }

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate aria-label="Walk-in booking">
      <SlotGrid courts={courts} times={times} slotsByCourt={gridSlots} selection={active} onToggle={toggle}
        timeZone={timeZone} currency={currency} date={date} isNow={isNow} now={now} />
      {runs.length > 0 && (
        <div className="walkin-runs">
          <ul className="walkin-run-list" aria-label="Walk-in times">
            {runs.map((run, index) => (
              <li key={`${run.courtId}|${run.start}`}>
                <span>{runText(run)}</span>
                <button type="button" className="btn btn-small btn-outline" aria-label={`Remove ${runText(run)}`} onClick={() => remove(index)}>Remove</button>
              </li>
            ))}
          </ul>
          <p><strong>{`Total: ${formatMoney(total, currency)}`}</strong></p>
        </div>
      )}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="walkin-name">Customer name</label>
          <input id="walkin-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="walkin-phone">Mobile number (optional)</label>
          <input id="walkin-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
        </div>
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="walkin-method">Payment</label>
          <select id="walkin-method" value={method} onChange={(e) => setMethod(e.target.value as (typeof METHODS)[number])}>
            {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="walkin-amount">Amount received</label>
          <input id="walkin-amount" type="number" inputMode="decimal" min={0} step="0.01" value={amount}
            onChange={(e) => setAmountOverride(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="walkin-reference">Reference (optional)</label>
          <input id="walkin-reference" value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" />
        </div>
      </div>
      {formError && <p className="form-error" role="alert">{formError}</p>}
      {error != null && <div className="alert alert-error" role="alert"><p>{bookingErrorMessage(error)}</p></div>}
      <button type="submit" className="btn" disabled={pending}>{pending ? 'Saving…' : 'Record walk-in'}</button>
    </form>
  )
}
