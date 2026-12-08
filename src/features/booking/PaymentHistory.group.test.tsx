// T46.1: a group's payment is stored as one row per court; the player's booking holds only its share (SPEC §4), so
// with `group` set the amount line shows the checkout total and how many courts it covers.
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PaymentAttempt } from './api'
import { PaymentHistory } from './PaymentHistory'

const attempt = (over: Partial<PaymentAttempt>): PaymentAttempt => ({
  id: 'p1', method: 'gcash', amount: 660, reference_number: null, submitted_at: '2030-01-07T02:00:00.000Z',
  review_status: 'approved', reviewed_at: null, review_note: null, ...over,
})
const renderHistory = (payments: PaymentAttempt[], group?: { amount_due: number; courts: number }) =>
  render(<PaymentHistory payments={payments} timeZone="Asia/Manila" currency="PHP" group={group} />)

describe('PaymentHistory with a group', () => {
  it('shows the checkout total and "covers 2 courts" instead of the row’s own share', () => {
    renderHistory([attempt({})], { amount_due: 1060, courts: 2 })
    const [row] = screen.getAllByRole('listitem')
    expect(row).toHaveTextContent('₱1,060 · covers 2 courts')
    expect(row).not.toHaveTextContent('₱660')
  })

  it('does the same for an online row and a pending proof row, keeping their badges', () => {
    renderHistory([
      attempt({ id: 'a', method: 'paymongo', review_status: 'approved' }),
      attempt({ id: 'b', method: 'gcash', review_status: 'pending', submitted_at: '2030-01-07T03:00:00.000Z' }),
    ], { amount_due: 1060, courts: 2 })
    const [online, proof] = screen.getAllByRole('listitem')
    expect(online).toHaveTextContent('₱1,060 · covers 2 courts')
    expect(online).not.toHaveTextContent('₱660')
    expect(within(online).getByText('Paid online')).toBeInTheDocument()
    expect(proof).toHaveTextContent('₱1,060 · covers 2 courts')
    expect(proof).not.toHaveTextContent('₱660')
    expect(within(proof).getByText('Under review')).toBeInTheDocument()
  })

  it('shows the row’s own amount and no "covers" without a group', () => {
    renderHistory([attempt({})])
    const [row] = screen.getAllByRole('listitem')
    expect(row).toHaveTextContent('₱660')
    expect(row).not.toHaveTextContent('covers')
  })

  it('shows the row’s own amount when the group has a single court', () => {
    renderHistory([attempt({})], { amount_due: 660, courts: 1 })
    const [row] = screen.getAllByRole('listitem')
    expect(row).toHaveTextContent('₱660')
    expect(row).not.toHaveTextContent('covers')
  })
})
