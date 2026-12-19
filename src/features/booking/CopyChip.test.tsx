// T46.5 (F19) and T54.1: CopyChip shows the text and a round icon button named "Copy <label>" that copies value.
// After a copy: a check icon, a visible aria-hidden "Copied" tag next to the button, and a polite status, for 2 s.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CopyChip } from './CopyChip'

const writeText = vi.fn()
const setClipboard = (value: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true })

beforeEach(() => {
  writeText.mockReset()
  setClipboard({ writeText })
})
afterEach(() => {
  vi.useRealTimers()
  setClipboard(undefined)
})

describe('CopyChip (T46.5, T54.1)', () => {
  it('renders the text and an icon button named "Copy <label>" with no text of its own and an empty status', () => {
    render(<CopyChip label="amount" value="1200.00" text="₱1,200" />)
    expect(screen.getByText('₱1,200')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Copy amount' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveClass('icon-btn')
    expect(button).toHaveClass('btn-outline')
    expect(button.textContent).toBe('')
    const icon = button.querySelector('.copy-icon')
    expect(icon).not.toBeNull()
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(button.querySelector('.copy-icon-done')).toBeNull()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('copies value (not the display text), then shows the check, a Copied tag and the status', async () => {
    writeText.mockResolvedValue(undefined)
    const { container } = render(<CopyChip label="amount" value="1200.00" text="₱1,200" />)
    const button = screen.getByRole('button', { name: 'Copy amount' })
    fireEvent.click(button)
    expect(writeText).toHaveBeenCalledWith('1200.00')
    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied'))
    // The button keeps its name and has no text; the icon is now the check.
    expect(screen.getByRole('button', { name: 'Copy amount' })).toBe(button)
    expect(button.textContent).toBe('')
    expect(button.querySelector('.copy-icon-done')).toHaveAttribute('aria-hidden', 'true')
    expect(button.querySelector('.copy-icon')).toBeNull()
    // The visible tag is a sibling of the button and hidden from screen readers (the status says it once).
    const tag = screen.getAllByText('Copied').find((el) => el.getAttribute('role') !== 'status')!
    expect(tag).toHaveAttribute('aria-hidden', 'true')
    expect(tag).not.toBe(button)
    expect(button.contains(tag)).toBe(false)
    expect(container.contains(tag)).toBe(true)
    expect(screen.getAllByText('Copied')).toHaveLength(2)
  })

  it('goes back to the copy icon, drops the tag and empties the status after 2000 ms', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    writeText.mockResolvedValue(undefined)
    render(<CopyChip label="amount" value="900.00" text="₱900" />)
    const button = screen.getByRole('button', { name: 'Copy amount' })
    await act(async () => { fireEvent.click(button) })
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(button.querySelector('.copy-icon')).not.toBeNull()
    expect(button.querySelector('.copy-icon-done')).toBeNull()
  })

  it('a rejected clipboard write shows no tag, no check, an empty status and no alert', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    render(<CopyChip label="amount" value="1.00" text="₱1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy amount' }))
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    const button = screen.getByRole('button', { name: 'Copy amount' })
    expect(button.querySelector('.copy-icon-done')).toBeNull()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('without navigator.clipboard nothing throws and nothing says Copied', async () => {
    setClipboard(undefined)
    render(<CopyChip label="amount" value="1.00" text="₱1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy amount' }))
    })
    expect(screen.getByRole('button', { name: 'Copy amount' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
