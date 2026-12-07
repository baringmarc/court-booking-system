// T42.1: the walk-in card is opened from the page head. It renders nothing while closed and nothing recorded.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentType } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Court, StaffSchedulePeriod } from '../catalog/api'

const h = vi.hoisted(() => ({ mutate: vi.fn() }))
const query = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })

vi.mock('./hooks', () => ({
  useCreateWalkIn: () => ({ mutate: h.mutate, isPending: false, isError: false, error: null }),
}))
vi.mock('../booking/hooks', () => ({
  useAvailability: () => query([{ court_id: 'c1', slot_start: '2030-01-07T02:00:00.000Z', slot_end: '2030-01-07T03:00:00.000Z', price: 400, status: 'free' }]),
}))
vi.mock('./WalkInForm', () => ({
  WalkInForm: ({ onSubmit }: { onSubmit: (input: unknown) => void }) => (
    <form aria-label="Walk-in booking" onSubmit={(e) => { e.preventDefault(); onSubmit({ courtId: 'c1' }) }}>
      <button type="submit">Record walk-in</button>
    </form>
  ),
}))

const courts = [{ id: 'c1', name: 'Court A' }] as Court[]
const periods = [] as StaffSchedulePeriod[]
const NOW = new Date('2030-01-07T02:30:00.000Z')

async function renderSection(open: boolean, onClose = vi.fn()) {
  const mod = await import('./WalkInSection')
  // Typed with the new props so the file compiles before they exist.
  const WalkInSection = mod.WalkInSection as unknown as ComponentType<Record<string, unknown>>
  const props = { today: '2030-01-07', courts, now: NOW, timeZone: 'Asia/Manila', currency: 'PHP', periods, onClose }
  const view = render(<WalkInSection {...props} open={open} />)
  return { ...view, onClose, rerenderWith: (o: boolean) => view.rerender(<WalkInSection {...props} open={o} />) }
}

describe('WalkInSection (T42.1)', () => {
  beforeEach(() => { h.mutate.mockReset() })

  it('closed: renders nothing, and has no "+ Walk-in" button of its own', async () => {
    const { container } = await renderSection(false)
    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByRole('button', { name: '+ Walk-in' })).not.toBeInTheDocument()
  })

  it('open: the Walk-in heading, a Close button and the form', async () => {
    await renderSection(true)
    expect(screen.getByRole('heading', { level: 2, name: 'Walk-in' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
    expect(await screen.findByRole('form', { name: 'Walk-in booking' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Walk-in' })).not.toBeInTheDocument()
  })

  it('Close calls onClose', async () => {
    const { onClose } = await renderSection(true)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('recording a walk-in calls onClose and keeps the status line even once closed', async () => {
    h.mutate.mockImplementation((_input: unknown, opts: { onSuccess: (r: { referenceCode: string }) => void }) => opts.onSuccess({ referenceCode: 'CB-ABC123' }))
    const { onClose, rerenderWith } = await renderSection(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Record walk-in' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    rerenderWith(false)
    expect(screen.getByRole('status')).toHaveTextContent('Walk-in CB-ABC123 recorded and confirmed.')
    expect(screen.queryByRole('form', { name: 'Walk-in booking' })).not.toBeInTheDocument()
  })
})
