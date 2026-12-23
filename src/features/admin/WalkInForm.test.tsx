import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import type { Slot } from '../booking/selection'
import type { Court } from '../catalog/api'
import { WalkInForm } from './WalkInForm'

const now = new Date('2030-01-07T02:30:00.000Z') // 10:30 Manila
const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h - 8)).toISOString()
const slot = (court: string, h: number, status: Slot['status'], price = 400): Slot =>
  ({ court_id: court, slot_start: at(h), slot_end: at(h + 1), price, status, booker_first_name: null, open_play_session_id: null, block_key: null })
const courts = [{ id: 'A', name: 'Badminton 1' }, { id: 'B', name: 'Badminton 2' }] as Court[]
// Slots come without period_end here: selection.ts treats that as contiguous. Hour 9 has ended, hour 10 is in progress.
const slotsByCourt = new Map<string, Slot[]>([
  ['A', [slot('A', 9, 'past'), slot('A', 10, 'past'), slot('A', 11, 'free', 450), slot('A', 12, 'booked')]],
  ['B', [slot('B', 9, 'past'), slot('B', 10, 'past'), slot('B', 11, 'free')]],
])

const A9 = 'Badminton 1, 9 AM – 10 AM, Past'
const A10 = 'Badminton 1, 10 AM – 11 AM, ₱400, now'
const A11 = 'Badminton 1, 11 AM – 12 PM, ₱450'
const A12 = 'Badminton 1, 12 PM – 1 PM, Booked'
const B10 = 'Badminton 2, 10 AM – 11 AM, ₱400, now'
const B11 = 'Badminton 2, 11 AM – 12 PM, ₱400'

function renderForm(error: unknown = null, map = slotsByCourt, list = courts) {
  const onSubmit = vi.fn()
  render(<WalkInForm courts={list} slotsByCourt={map} now={now} timeZone="Asia/Manila" currency="PHP"
    pending={false} error={error} onSubmit={onSubmit} />)
  return onSubmit
}
const grid = () => screen.getByRole('region', { name: 'Court times' })
const pick = async (name: string) => { await userEvent.click(within(grid()).getByRole('button', { name })) }
const list = () => screen.getByRole('list', { name: 'Walk-in times' })
const record = () => userEvent.click(screen.getByRole('button', { name: 'Record walk-in' }))

describe('WalkInForm grid', () => {
  it('replaces the Court, Start and Hours selects with the court times grid', () => {
    renderForm()
    expect(grid()).toBeInTheDocument()
    expect(screen.queryByLabelText('Start')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Hours')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Court', { exact: true })).not.toBeInTheDocument()
  })

  // T57.5: the price note belongs to the booking page's grid only.
  it('has no "Prices are per hour" note by its slot key', () => {
    renderForm()
    expect(screen.queryByText(/Prices are per hour/)).not.toBeInTheDocument()
  })

  it('offers the hour in progress (labelled now) and later free hours; ended and booked hours are disabled', () => {
    renderForm()
    expect(within(grid()).getByRole('button', { name: A10 })).toBeEnabled()
    expect(within(grid()).getByRole('button', { name: B10 })).toBeEnabled()
    expect(within(grid()).getByRole('button', { name: A11 })).toBeEnabled()
    expect(within(grid()).getByRole('button', { name: A9 })).toBeDisabled()
    expect(within(grid()).getByRole('button', { name: A12 })).toBeDisabled()
  })

  it('shows no times list and no total while nothing is picked', () => {
    renderForm()
    expect(screen.queryByRole('list', { name: 'Walk-in times' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Total:/)).not.toBeInTheDocument()
  })

  it('picking one time on each of two courts lists both runs and the summed total', async () => {
    renderForm()
    await pick(B11)
    await pick(A11)
    const items = within(list()).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Badminton 1 · 11 AM–12 PM') // same start: ties by court id
    expect(items[1]).toHaveTextContent('Badminton 2 · 11 AM–12 PM')
    expect(screen.getByText('Total: ₱850')).toBeInTheDocument()
    expect(screen.getByLabelText('Amount received')).toHaveValue(850)
    expect(within(grid()).getByRole('button', { name: A11 })).toHaveAttribute('aria-pressed', 'true')
  })

  it('two touching hours on one court make one run', async () => {
    renderForm()
    await pick(A10)
    await pick(A11)
    const items = within(list()).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveTextContent('Badminton 1 · 10 AM–12 PM')
    expect(screen.getByText('Total: ₱850')).toBeInTheDocument()
  })

  it('the Remove button drops that run and its price', async () => {
    renderForm()
    await pick(A11)
    await pick(B11)
    await userEvent.click(screen.getByRole('button', { name: 'Remove Badminton 2 · 11 AM–12 PM' }))
    expect(within(list()).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Total: ₱450')).toBeInTheDocument()
    expect(within(grid()).getByRole('button', { name: B11 })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Remove Badminton 1 · 11 AM–12 PM' }))
    expect(screen.queryByRole('list', { name: 'Walk-in times' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Total:/)).not.toBeInTheDocument()
  })

  it('tapping a picked time again unpicks it', async () => {
    renderForm()
    await pick(A11)
    await pick(A11)
    expect(screen.queryByRole('list', { name: 'Walk-in times' })).not.toBeInTheDocument()
  })

  it('the amount follows the picks until the admin types over it', async () => {
    renderForm()
    await pick(A11)
    expect(screen.getByLabelText('Amount received')).toHaveValue(450)
    await pick(B11)
    expect(screen.getByLabelText('Amount received')).toHaveValue(850)
    await userEvent.clear(screen.getByLabelText('Amount received'))
    await userEvent.type(screen.getByLabelText('Amount received'), '800')
    await pick(A10)
    expect(screen.getByLabelText('Amount received')).toHaveValue(800)
    expect(screen.getByText('Total: ₱1,250')).toBeInTheDocument()
  })

  it('refuses a 7th separate time with the checkout message and keeps the selection', async () => {
    const ids = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7']
    const many = ids.map((id, i) => ({ id, name: `Court ${i + 1}` })) as Court[]
    const map = new Map<string, Slot[]>(ids.map((id) => [id, [slot(id, 11, 'free')]]))
    renderForm(null, map, many)
    for (let i = 1; i <= 6; i++) await pick(`Court ${i}, 11 AM – 12 PM, ₱400`)
    expect(within(list()).getAllByRole('listitem')).toHaveLength(6)
    await pick('Court 7, 11 AM – 12 PM, ₱400')
    expect(screen.getByRole('alert')).toHaveTextContent('You can book up to 6 separate times in one checkout.')
    expect(within(list()).getAllByRole('listitem')).toHaveLength(6)
    expect(within(grid()).getByRole('button', { name: 'Court 7, 11 AM – 12 PM, ₱400' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Total: ₱2,400')).toBeInTheDocument()
  })
})

describe('WalkInForm submit', () => {
  it('one run submits the single-court shape with its hour count and the typed amount', async () => {
    const onSubmit = renderForm()
    await pick(A10)
    await pick(A11)
    await userEvent.clear(screen.getByLabelText('Amount received'))
    await userEvent.type(screen.getByLabelText('Amount received'), '800')
    await userEvent.type(screen.getByLabelText('Customer name'), ' Wendy ')
    await userEvent.selectOptions(screen.getByLabelText('Payment'), 'gcash')
    await record()
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith({
      courtId: 'A', start: at(10), slots: 2, name: 'Wendy', phone: '', method: 'gcash', amount: 800, referenceNumber: '',
    })
  })

  it('two runs submit items in start order (ties by court) with the typed amount as one number', async () => {
    const onSubmit = renderForm()
    await pick(A11)
    await pick(B10)
    await userEvent.clear(screen.getByLabelText('Amount received'))
    await userEvent.type(screen.getByLabelText('Amount received'), '800')
    await userEvent.type(screen.getByLabelText('Customer name'), 'Wendy')
    await userEvent.type(screen.getByLabelText('Reference (optional)'), ' R-1 ')
    await record()
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith({
      items: [{ courtId: 'B', start: at(10), slots: 1 }, { courtId: 'A', start: at(11), slots: 1 }],
      name: 'Wendy', phone: '', method: 'cash', amount: 800, referenceNumber: 'R-1',
    })
  })

  it('two runs on one court (a gap between) also use the items shape, with hours per run', async () => {
    const map = new Map<string, Slot[]>([['A', [slot('A', 10, 'past'), slot('A', 11, 'free'), slot('A', 12, 'free'), slot('A', 13, 'free')]]])
    const onSubmit = renderForm(null, map, [courts[0]])
    await pick('Badminton 1, 10 AM – 11 AM, ₱400, now')
    await pick('Badminton 1, 12 PM – 1 PM, ₱400')
    await pick('Badminton 1, 1 PM – 2 PM, ₱400')
    await userEvent.type(screen.getByLabelText('Customer name'), 'Wendy')
    await record()
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ courtId: 'A', start: at(10), slots: 1 }, { courtId: 'A', start: at(12), slots: 2 }], amount: 1200,
    }))
  })

  it('labels the phone field as optional and submits the normalized number', async () => {
    const onSubmit = renderForm()
    await pick(A11)
    await userEvent.type(screen.getByLabelText('Customer name'), 'Wendy')
    await userEvent.type(screen.getByLabelText('Mobile number (optional)'), '+63 917 123 4567')
    await record()
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: 'Wendy', phone: '09171234567', courtId: 'A', start: at(11), slots: 1 }))
  })

  it('shows PHONE_ERROR for an invalid number and does not submit', async () => {
    const onSubmit = renderForm()
    await pick(A11)
    await userEvent.type(screen.getByLabelText('Customer name'), 'Wendy')
    await userEvent.type(screen.getByLabelText('Mobile number (optional)'), '12345')
    await record()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an 11-digit mobile number, like 09171234567.')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('requires a picked time, then a name, then an amount', async () => {
    const onSubmit = renderForm()
    await record()
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a court and a start time.')
    await pick(A11)
    await record()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the customer’s name.')
    await userEvent.type(screen.getByLabelText('Customer name'), 'Wendy')
    await userEvent.clear(screen.getByLabelText('Amount received'))
    await record()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the amount received.')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('shows a server refusal that names the court', () => {
    renderForm(new ApiError('Badminton 2: that time was just booked.', 'P0001', 'slot_unavailable'))
    expect(screen.getByRole('alert')).toHaveTextContent('Badminton 2: that time was just booked.')
  })
})
