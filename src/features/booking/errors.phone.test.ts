// T38.1: phone_required (a P0001 hint from the create_booking RPCs) is a known code; the message is the server's.
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import { bookingErrorCode, bookingErrorMessage } from './errors'

const error = new ApiError('Please enter your mobile number.', 'P0001', 'phone_required')

describe('phone_required', () => {
  it('is a known code', () => {
    expect(bookingErrorCode(error)).toBe('phone_required')
  })

  it('shows the server message as it is', () => {
    expect(bookingErrorMessage(error)).toBe('Please enter your mobile number.')
  })
})
