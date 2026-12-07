// T40.8: the coloured change line ("8% vs yesterday") with its words for a screen reader.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ChangeLine } from './ChangeLine'
import type { Comparison } from './headline'

const money = (n: number) => `₱${n}`
const up: Comparison = { direction: 'up', diff: 650, percent: 8.3 }
const down: Comparison = { direction: 'down', diff: -200, percent: 20 }
const same: Comparison = { direction: 'same', diff: 0, percent: 0 }
const none: Comparison = { direction: 'none', diff: 0, percent: null }

function line(container: HTMLElement) {
  return container.querySelector('.change-line') as HTMLElement
}

describe('ChangeLine', () => {
  it('up: the visible figure and an up arrow icon, hidden from assistive tech, with the words in sr-only', () => {
    const { container } = render(<ChangeLine c={up} format={money} against="yesterday by 4 PM" shown="yesterday" />)
    const el = line(container)
    expect(el).toHaveAttribute('data-direction', 'up')
    const visible = screen.getByText('8% vs yesterday')
    expect(visible).toHaveAttribute('aria-hidden', 'true')
    expect(visible.querySelector('svg.change-icon')).not.toBeNull()
    expect(screen.getByText('Up 8% on yesterday by 4 PM')).toHaveClass('sr-only')
    expect(el.textContent).not.toMatch(/[▲▼↑↓]/)
  })

  it('down has an icon too', () => {
    const { container } = render(<ChangeLine c={down} format={money} against="last week" />)
    expect(line(container)).toHaveAttribute('data-direction', 'down')
    expect(screen.getByText('20% vs last week').querySelector('svg.change-icon')).not.toBeNull()
    expect(screen.getByText('Down 20% on last week')).toHaveClass('sr-only')
  })

  it('up and down draw different arrows', () => {
    const a = render(<ChangeLine c={up} format={money} against="yesterday" />)
    const upSvg = a.container.querySelector('svg.change-icon')!.innerHTML
    a.unmount()
    const b = render(<ChangeLine c={down} format={money} against="yesterday" />)
    expect(b.container.querySelector('svg.change-icon')!.innerHTML).not.toBe(upSvg)
  })

  it('same and none have no icon and are neutral', () => {
    const a = render(<ChangeLine c={same} format={money} against="yesterday" />)
    expect(screen.getByText('the same as yesterday')).toBeInTheDocument()
    expect(a.container.querySelector('svg')).toBeNull()
    expect(line(a.container)).toHaveAttribute('data-tone', 'neutral')
    a.unmount()
    const b = render(<ChangeLine c={none} format={money} against="yesterday" polarity="down-good" />)
    expect(screen.getByText('nothing to compare with yesterday')).toBeInTheDocument()
    expect(screen.getByText('Nothing to compare with yesterday')).toHaveClass('sr-only')
    expect(b.container.querySelector('svg')).toBeNull()
    expect(line(b.container)).toHaveAttribute('data-tone', 'neutral')
  })

  it('polarity up-good (the default): up is good, down is bad', () => {
    const a = render(<ChangeLine c={up} format={money} against="yesterday" />)
    expect(line(a.container)).toHaveAttribute('data-tone', 'good')
    a.unmount()
    const b = render(<ChangeLine c={down} format={money} against="yesterday" polarity="up-good" />)
    expect(line(b.container)).toHaveAttribute('data-tone', 'bad')
  })

  it('polarity down-good: down is good, up is bad', () => {
    const a = render(<ChangeLine c={down} format={money} against="yesterday" polarity="down-good" />)
    expect(line(a.container)).toHaveAttribute('data-tone', 'good')
    a.unmount()
    const b = render(<ChangeLine c={up} format={money} against="yesterday" polarity="down-good" />)
    expect(line(b.container)).toHaveAttribute('data-tone', 'bad')
  })

  it('polarity neutral: always neutral, the direction still shows', () => {
    const a = render(<ChangeLine c={up} format={money} against="yesterday" polarity="neutral" />)
    expect(line(a.container)).toHaveAttribute('data-tone', 'neutral')
    expect(line(a.container)).toHaveAttribute('data-direction', 'up')
    a.unmount()
    const b = render(<ChangeLine c={down} format={money} against="yesterday" polarity="neutral" />)
    expect(line(b.container)).toHaveAttribute('data-tone', 'neutral')
  })

  it('title is "Compared with <against>" only when shown differs from against', () => {
    const a = render(<ChangeLine c={up} format={money} against="the same days last month" shown="last month" />)
    expect(line(a.container)).toHaveAttribute('title', 'Compared with the same days last month')
    a.unmount()
    const b = render(<ChangeLine c={up} format={money} against="yesterday" shown="yesterday" />)
    expect(line(b.container)).not.toHaveAttribute('title')
    b.unmount()
    const c = render(<ChangeLine c={up} format={money} against="yesterday" />)
    expect(line(c.container)).not.toHaveAttribute('title')
  })

  it('unit amount shows the amount, a zero earlier figure shows the amount too', () => {
    const a = render(<ChangeLine c={{ direction: 'up', diff: 5, percent: 25 }} format={(n: number) => `${n} pts`} against="yesterday" unit="amount" />)
    expect(screen.getByText('5 pts vs yesterday')).toBeInTheDocument()
    expect(screen.getByText('Up 5 pts on yesterday')).toHaveClass('sr-only')
    a.unmount()
    render(<ChangeLine c={{ direction: 'up', diff: 360, percent: null }} format={money} against="yesterday" />)
    expect(screen.getByText('₱360 vs yesterday')).toBeInTheDocument()
  })

  it('is a paragraph by default and a span with as="span"', () => {
    const a = render(<ChangeLine c={up} format={money} against="yesterday" />)
    expect(line(a.container).tagName).toBe('P')
    expect(line(a.container)).toHaveClass('small', 'change-line')
    a.unmount()
    const b = render(<ChangeLine c={up} format={money} against="yesterday" as="span" />)
    expect(line(b.container).tagName).toBe('SPAN')
    expect(line(b.container)).toHaveClass('change-line')
  })
})
