// T49.2: the confirmation line names the courts when one walk-in covered several (courts > 1); otherwise unchanged.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

async function recordWith(result: { referenceCode: string; courts?: number }) {
  h.mutate.mockImplementation((_input: unknown, opts: { onSuccess: (r: typeof result) => void }) => opts.onSuccess(result))
  const { WalkInSection } = await import('./WalkInSection')
  const props = { today: '2030-01-07', courts, now: new Date('2030-01-07T02:30:00.000Z'), timeZone: 'Asia/Manila', currency: 'PHP', periods: [] as StaffSchedulePeriod[], onClose: vi.fn(), open: true }
  render(<WalkInSection {...props} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Record walk-in' }))
}

describe('WalkInSection confirmation (T49.2)', () => {
  beforeEach(() => { h.mutate.mockReset() })

  it('names the number of courts when several were booked', async () => {
    await recordWith({ referenceCode: 'CB-GRP123', courts: 2 })
    expect(screen.getByRole('status')).toHaveTextContent('Walk-in CB-GRP123 recorded and confirmed: 2 courts.')
  })

  it('says 3 courts for three', async () => {
    await recordWith({ referenceCode: 'CB-GRP123', courts: 3 })
    expect(screen.getByRole('status')).toHaveTextContent('Walk-in CB-GRP123 recorded and confirmed: 3 courts.')
  })

  it('is unchanged for one court', async () => {
    await recordWith({ referenceCode: 'CB-ONE123', courts: 1 })
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Walk-in CB-ONE123 recorded and confirmed.')
    expect(status).not.toHaveTextContent('courts')
  })
})
