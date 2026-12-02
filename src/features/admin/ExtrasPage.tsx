import { useId, useState, type FormEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PageLoader } from '../../components/PageLoader'
import { errorMessage } from '../../lib/errors'
import { formatMoney } from '../../lib/format'
import { SPORT_LABELS, type Sport } from '../catalog/api'
import { useCourts, useVenueSettings } from '../catalog/hooks'
import { orderedSports } from '../catalog/sportOrder'
import type { VenueExtra, VenueExtraInput } from './api'
import { useDeleteVenueExtra, useReorderVenueExtras, useSaveVenueExtra, useVenueExtras } from './hooks'
import { SortableList } from './SortableList'

const NAME_MAX = 40
const UNIT_LABELS = { per_hour: 'per hour', per_booking: 'per booking' } as const

/**
 * Rentals & Extras (T37.2): the venue's extras (a paddle, balls, a trainer) that players add at checkout (T37.3).
 * Add, edit, turn off, delete and reorder. Admins write `venue_extras` directly through RLS (T37.1).
 */
export function ExtrasPage() {
  const extras = useVenueExtras()
  const courts = useCourts()
  const settings = useVenueSettings()
  const save = useSaveVenueExtra()
  const add = useSaveVenueExtra() // its own, so an open edit form never shows the add form's state
  const remove = useDeleteVenueExtra()
  const move = useReorderVenueExtras()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [addKey, setAddKey] = useState(0) // bumped after adding, so the add form empties

  function startEdit(id: string | null) {
    save.reset()
    setEditingId(id)
  }

  function handleDelete(extra: VenueExtra) {
    remove.reset()
    if (window.confirm(`Delete "${extra.name}"? Players will no longer see it.`)) remove.mutate(extra.id)
  }

  const failed = extras.isError ? extras : courts.isError ? courts : settings.isError ? settings : null

  let body
  if (failed) {
    body = <ErrorMessage error={failed.error} onRetry={() => { void extras.refetch(); void courts.refetch(); void settings.refetch() }} />
  } else if (!extras.data || !courts.data || !settings.data) {
    body = <PageLoader />
  } else {
    const currency = settings.data.currency
    const order = orderedSports(settings.data.sport_order)
    const venueSports = order.filter((s) => courts.data.some((c) => c.sport === s))
    body = (
      <>
        <section className="card stack" aria-label="Extras">
          {extras.data.length === 0 ? (
            <p className="muted">No extras yet. Players don't see this section until you add one.</p>
          ) : (
            <SortableList
              className="list order-list"
              label="Extras in order"
              items={extras.data.map((x) => ({ ...x, label: x.name }))}
              // Not while an extra is being edited: its form would move under the cursor.
              disabled={editingId !== null}
              onReorder={(ids) => move.mutate(ids)}
              renderItem={(x) => editingId === x.id ? (
                <ExtraForm key={x.id} initial={x} label={`Edit ${x.name}`} order={order} venueSports={venueSports}
                  saving={save.isPending} error={save.error} onCancel={() => startEdit(null)}
                  onSave={(input) => save.mutate({ id: x.id, input }, { onSuccess: () => setEditingId(null) })} />
              ) : (
                <span className="list-row">
                  <span>
                    <strong>{x.name}</strong>{' '}
                    <span className="muted small">
                      {formatMoney(x.price, currency)} {UNIT_LABELS[x.price_unit as keyof typeof UNIT_LABELS] ?? x.price_unit}
                      {x.stock !== null && ` · Limit ${x.stock}`}
                      {!x.active && ' · Off'}
                    </span>
                  </span>
                  <span className="list-row-end">
                    <button type="button" className="btn btn-small btn-outline" aria-label={`Edit ${x.name}`}
                      disabled={editingId !== null} onClick={() => startEdit(x.id)}>Edit</button>
                    <button type="button" className="btn btn-small btn-ghost" aria-label={`Delete ${x.name}`}
                      disabled={remove.isPending} onClick={() => handleDelete(x)}>Delete</button>
                  </span>
                </span>
              )}
            />
          )}
          {(remove.error || move.error) && <p className="form-error" role="alert">{errorMessage(remove.error ?? move.error)}</p>}
        </section>
        <section className="card stack" aria-labelledby="extras-add-heading">
          <h2 id="extras-add-heading">Add an extra</h2>
          <ExtraForm key={addKey} initial={null} label="New extra" order={order} venueSports={venueSports}
            saving={add.isPending} error={add.error}
            onSave={(input) => add.mutate({ id: null, input }, { onSuccess: () => { add.reset(); setAddKey((k) => k + 1) } })} />
        </section>
      </>
    )
  }

  return (
    <section className="page">
      <h1>Rentals &amp; Extras</h1>
      <p className="muted">Paddles, balls, trainers and other extras players can add to a booking at checkout.</p>
      {body}
    </section>
  )
}

function ExtraForm({ initial, label, order, venueSports, saving, error, onSave, onCancel }: {
  initial: VenueExtra | null
  label: string
  /** The venue's sport order (for the checkboxes). */
  order: Sport[]
  /** The sports of the venue's active courts, in order. */
  venueSports: Sport[]
  saving: boolean
  error: Error | null
  onSave: (input: VenueExtraInput) => void
  onCancel?: () => void
}) {
  const hintId = useId()
  const switchId = useId()
  const stockId = useId()
  const [name, setName] = useState(initial?.name ?? '')
  const [price, setPrice] = useState(initial ? String(initial.price) : '')
  const [unit, setUnit] = useState<VenueExtraInput['price_unit']>(initial?.price_unit === 'per_booking' ? 'per_booking' : 'per_hour')
  const [stock, setStock] = useState(initial?.stock != null ? String(initial.stock) : '')
  const [sports, setSports] = useState<Sport[]>(initial?.sports ?? venueSports)
  const [active, setActive] = useState(initial?.active ?? true)
  const [problem, setProblem] = useState<string | null>(null)

  // The venue's sports, plus any the extra names that no active court has any more (so they can be unticked).
  const shown = order.filter((s) => venueSports.includes(s) || sports.includes(s))

  function toggle(sport: Sport, on: boolean) {
    setProblem(null)
    setSports((current) => (on ? [...current, sport] : current.filter((s) => s !== sport)))
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (shown.length > 0 && sports.length === 0) {
      setProblem('Tick at least one sport.')
      return
    }
    const everySport = venueSports.every((s) => sports.includes(s)) && sports.every((s) => venueSports.includes(s))
    onSave({
      name: name.trim(),
      price: Number(price),
      price_unit: unit,
      stock: stock.trim() === '' ? null : Number(stock),
      sports: everySport ? null : order.filter((s) => sports.includes(s)),
      active,
    })
  }

  const message = problem ?? (error ? errorMessage(error) : null)

  return (
    <form className="stack" aria-label={label} onSubmit={handleSubmit}>
      <label className="field">
        <span>Name</span>
        <input required maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Price</span>
        <input type="number" required min={0} step={0.01} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      <label className="field">
        <span>Charged</span>
        <select value={unit} onChange={(e) => setUnit(e.target.value === 'per_booking' ? 'per_booking' : 'per_hour')}>
          <option value="per_hour">Per hour</option>
          <option value="per_booking">Per booking</option>
        </select>
      </label>
      <div className="field">
        <label htmlFor={stockId}>How many do you have?</label>
        <input id={stockId} type="number" min={1} max={999} step={1} inputMode="numeric" aria-describedby={hintId} value={stock}
          onChange={(e) => setStock(e.target.value)} />
        <span id={hintId} className="muted small">A trainer is usually 1.</span>
      </div>
      {shown.length > 0 && (
        <fieldset className="field">
          <legend>Sports</legend>
          <div className="check-list">
            {shown.map((s) => (
              <label key={s} className="check">
                <input type="checkbox" checked={sports.includes(s)} onChange={(e) => toggle(s, e.target.checked)} />
                {SPORT_LABELS[s]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="field">
        <span id={switchId}>Offered to players</span>
        <button type="button" role="switch" aria-checked={active} aria-labelledby={switchId} className="switch"
          onClick={() => setActive((a) => !a)}>
          <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
          <span className="switch-text">{active ? 'On' : 'Off'}</span>
        </button>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save extra' : 'Add extra'}</button>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}
        {message && <span className="form-error" role="alert">{message}</span>}
      </div>
    </form>
  )
}
