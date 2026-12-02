// T40.4: the headline cards' trend line: a visible caption and a text alternative with every value.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TrendLine } from './TrendLine'

const money = (n: number) => `₱${n}`

describe('TrendLine', () => {
  it('shows its label and an image whose name lists every value', () => {
    render(<TrendLine label="Collected per day, last 14 days" values={[100, 0, 250]} format={money} />)
    expect(screen.getByText('Collected per day, last 14 days')).toBeVisible()
    expect(screen.getByRole('img', { name: 'Collected per day, last 14 days: ₱100, ₱0, ₱250' })).toBeInTheDocument()
  })

  it('all-zero values still render a flat line with no NaN', () => {
    const { container } = render(<TrendLine label="Bookings per day, last 14 days" values={[0, 0, 0, 0]} format={String} />)
    expect(screen.getByRole('img', { name: 'Bookings per day, last 14 days: 0, 0, 0, 0' })).toBeInTheDocument()
    expect(container.innerHTML).not.toContain('NaN')
  })

  it('empty values still render without NaN', () => {
    const { container } = render(<TrendLine label="Trend" values={[]} format={String} />)
    expect(screen.getByRole('img', { name: /^Trend:/ })).toBeInTheDocument()
    expect(container.innerHTML).not.toContain('NaN')
  })

  it('a single value renders without NaN', () => {
    const { container } = render(<TrendLine label="Trend" values={[7]} format={String} />)
    expect(screen.getByRole('img', { name: 'Trend: 7' })).toBeInTheDocument()
    expect(container.innerHTML).not.toContain('NaN')
  })
})
