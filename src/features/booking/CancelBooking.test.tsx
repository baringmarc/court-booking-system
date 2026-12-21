import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import { CancelBooking } from './CancelBooking'

function renderCancel({ pending = false, error = null as unknown } = {}) {
  const onCancel = vi.fn()
  const view = render(<CancelBooking pending={pending} error={error} onCancel={onCancel} />)
  return { onCancel, ...view }
}

describe('CancelBooking (T55.2: unpaid bookings only)', () => {
  it('says you can cancel online until you send payment, with no deadline', () => {
    renderCancel()
    expect(screen.getByRole('heading', { name: 'Need to cancel?' })).toBeInTheDocument()
    expect(screen.getByText('You can cancel online until you send payment.')).toBeInTheDocument()
    expect(screen.queryByText(/closed at/)).not.toBeInTheDocument()
  })

  it('asks for confirmation before cancelling, with an optional reason', async () => {
    const { onCancel } = renderCancel()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }))
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByText(/^Cancel this booking\? The times will be released for others to book\.$/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Reason (optional)'), 'Rain')
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel booking' }))
    expect(onCancel).toHaveBeenCalledWith('Rain')
  })

  it('can back out of the confirmation', async () => {
    const { onCancel } = renderCancel()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }))
    await userEvent.click(screen.getByRole('button', { name: 'Keep booking' }))
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeInTheDocument()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('no longer carries the paid-refund warning', async () => {
    renderCancel()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }))
    expect(screen.queryByText(/not refunded online/)).not.toBeInTheDocument()
    expect(screen.queryByText(/contact the venue about a refund/i)).not.toBeInTheDocument()
  })

  it('shows the server error and disables the buttons while cancelling', async () => {
    const error = new ApiError('Online cancellation is only available until you send payment. Please contact the venue.', 'P0001', 'payment_sent')
    const { rerender } = renderCancel({ error })
    expect(screen.getByRole('alert')).toHaveTextContent('contact the venue')

    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }))
    rerender(<CancelBooking pending error={null} onCancel={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Cancelling…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Keep booking' })).toBeDisabled()
  })
})
