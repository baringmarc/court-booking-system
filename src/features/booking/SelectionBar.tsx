import { X } from 'lucide-react'
import { useRef } from 'react'
import { formatHour, formatMoney } from '../../lib/format'
import { formatDateLabel, hourInZone } from '../../lib/time'
import type { RunSummary, SelectionSummary } from './selection'

type Props = {
  summary: SelectionSummary
  courtName: (courtId: string) => string
  date: string
  timeZone: string
  currency: string
  /** The booking fee; null while it loads or if it failed, so no total is guessed. One fee per checkout (T33.1). */
  fee: number | null
  onRemoveRun: (run: RunSummary) => void
  onClear: () => void
  onContinue: () => void
}

/**
 * The selection, floating at the bottom of the screen (T57.3): the day and total hours, a chip per chosen run with its
 * own Remove, Clear, the total and Continue. The chips scroll sideways, so the bar keeps its height with any number.
 */
export function SelectionBar({ summary, courtName, date, timeZone, currency, fee, onRemoveRun, onClear, onContinue }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const { runs, total, promoLabels } = summary
  const slots = runs.reduce((sum, r) => sum + r.slots, 0)
  const hour = (iso: string) => formatHour(hourInZone(iso, timeZone))

  function remove(run: RunSummary) {
    // The pressed button goes with its chip: keep focus in the bar rather than losing it to <body>.
    bar.current?.focus()
    onRemoveRun(run)
  }

  return (
    <div ref={bar} className="selection-bar" role="region" aria-label="Your selection" tabIndex={-1}>
      <p className="selection-day">
        <strong>{formatDateLabel(date, timeZone)}</strong>{' '}
        <span className="muted small">{`${slots} ${slots === 1 ? 'hour' : 'hours'}`}</span>
      </p>
      <ul className="selection-chips" aria-label="Selected times">
        {runs.map((run) => {
          const range = `${hour(run.start)}–${hour(run.end)}`
          return (
            <li key={`${run.courtId}-${run.start}`}>
              <span className="selection-chip-text">
                <strong>{courtName(run.courtId)}</strong>{' '}<span>{range}</span>
              </span>
              <button type="button" aria-label={`Remove ${courtName(run.courtId)}, ${range}`} onClick={() => remove(run)}>
                <X aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      <button type="button" className="selection-clear" onClick={onClear}>Clear</button>
      <div className="selection-total">
        <strong>{formatMoney(total + (fee ?? 0), currency)}</strong>
        {fee === null && <span className="muted small"> + booking fee</span>}
        {fee !== null && fee > 0 && <span className="muted small">{`includes ${formatMoney(fee, currency)} booking fee`}</span>}
        {promoLabels.length > 0 && <span className="selection-promo small">{`Promo: ${promoLabels.join(', ')}`}</span>}
      </div>
      <button type="button" className="btn selection-go" onClick={onContinue}>Continue</button>
    </div>
  )
}
