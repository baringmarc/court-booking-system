// T37.3: extra_unavailable (SPEC §6 create_booking / create_booking_group): the server says "Sorry, <name> is fully
// booked at that time."; the page adds how to go on. It is not a "pick another slot" error: the choices stay.
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import { bookingErrorCode, bookingErrorMessage, groupBookingErrorMessage, isSlotGone } from './errors'

const error = new ApiError('Sorry, Trainer is fully booked at that time.', 'P0001', 'extra_unavailable')

describe('extra_unavailable', () => {
  it('is a known code', () => {
    expect(bookingErrorCode(error)).toBe('extra_unavailable')
  })

  it('adds "Remove it or pick another time." to the server message', () => {
    expect(bookingErrorMessage(error)).toBe('Sorry, Trainer is fully booked at that time. Remove it or pick another time.')
  })

  it('reads the same for a group checkout', () => {
    expect(groupBookingErrorMessage(error)).toBe('Sorry, Trainer is fully booked at that time. Remove it or pick another time.')
  })

  it('is not a slot-gone error', () => {
    expect(isSlotGone(error)).toBe(false)
  })
})
