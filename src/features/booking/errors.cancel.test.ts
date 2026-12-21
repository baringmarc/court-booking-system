// T55.1: cancel_booking raises payment_sent for a paid booking; its message is shown as the server wrote it.
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import { bookingErrorCode, bookingErrorMessage } from './errors'

const MESSAGE = "This booking can't be cancelled online once payment is sent. Contact the venue to change your time."

describe('cancel_booking payment_sent hint (T55.1)', () => {
  it('is a known code', () => {
    expect(bookingErrorCode(new ApiError(MESSAGE, 'P0001', 'payment_sent'))).toBe('payment_sent')
  })

  it('shows the server message, not the generic line', () => {
    expect(bookingErrorMessage(new ApiError(MESSAGE, 'P0001', 'payment_sent'))).toBe(MESSAGE)
  })

  it('keeps cutoff_passed known while production still raises it', () => {
    expect(bookingErrorCode(new ApiError('It is too late to cancel online. Please contact the venue.', 'P0001', 'cutoff_passed'))).toBe('cutoff_passed')
  })
})
