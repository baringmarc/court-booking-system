// T46.6: one phrase names the payment methods the venue offers, from online_payments_enabled.
import { describe, expect, it } from 'vitest'
import { paymentMethodsPhrase } from './paymentMethods'

describe('paymentMethodsPhrase', () => {
  it('online payments on: names the card, GCash or Maya, and a bank transfer', () => {
    expect(paymentMethodsPhrase(true)).toBe('online with a card, GCash or Maya, or by bank transfer')
  })

  it('online payments off: names GCash, Maya or a bank transfer', () => {
    expect(paymentMethodsPhrase(false)).toBe('with GCash, Maya or a bank transfer')
  })
})
