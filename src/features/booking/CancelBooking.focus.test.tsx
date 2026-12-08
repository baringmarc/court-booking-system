// T46.3: opening the cancel confirmation moves focus to the reason field, every time it opens.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CancelBooking } from './CancelBooking'

const check = { kind: 'allowed' as const, deadline: new Date('2030-01-07T08:00:00.000Z') }
const ui = (courts?: number) => (
  <CancelBooking check={check} timeZone="Asia/Manila" paid={false} pending={false} error={null} onCancel={vi.fn()} courts={courts} />
)

describe('CancelBooking focus (T46.3)', () => {
  it('moves focus to Reason (optional) when Cancel booking is clicked', async () => {
    const user = userEvent.setup()
    render(ui())
    await user.click(screen.getByRole('button', { name: 'Cancel booking' }))
    expect(screen.getByLabelText('Reason (optional)')).toHaveFocus()
  })

  it('does the same for Cancel all bookings on a group', async () => {
    const user = userEvent.setup()
    render(ui(2))
    await user.click(screen.getByRole('button', { name: 'Cancel all bookings' }))
    expect(screen.getByLabelText('Reason (optional)')).toHaveFocus()
  })

  it('does not take focus before the confirmation is opened', () => {
    render(ui())
    expect(document.activeElement).toBe(document.body)
  })

  it('Keep booking closes it and reopening focuses the field again', async () => {
    const user = userEvent.setup()
    render(ui())
    await user.click(screen.getByRole('button', { name: 'Cancel booking' }))
    await user.click(screen.getByRole('button', { name: 'Keep booking' }))
    expect(screen.queryByLabelText('Reason (optional)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel booking' }))
    expect(screen.getByLabelText('Reason (optional)')).toHaveFocus()
  })
})
