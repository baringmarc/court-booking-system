// T46.5 (F19): CopyChip shows text and a "Copy <label>" button that copies value.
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
  setClipboard(undefined)
})

describe('CopyChip (T46.5)', () => {
  it('renders the display text and a button named "Copy <label>" with an empty status region', () => {
    render(<CopyChip label="reference" value="CB-7KQ2XD" text="CB-7KQ2XD" />)
    expect(screen.getByText('CB-7KQ2XD')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Copy reference' })
    expect(button).toHaveAttribute('type', 'button')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('copies value (not the display text) and then says Copied in the button and the live region', async () => {
    writeText.mockResolvedValue(undefined)
    render(<CopyChip label="amount" value="1200.00" text="₱1,200" />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy amount' }))
    expect(writeText).toHaveBeenCalledWith('1200.00')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })

  it('a rejected clipboard write shows no Copied, no alert and keeps the button label', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    render(<CopyChip label="reference" value="CB-1" text="CB-1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy reference' }))
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Copy reference' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('without navigator.clipboard nothing throws and nothing says Copied', async () => {
    setClipboard(undefined)
    render(<CopyChip label="reference" value="CB-1" text="CB-1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy reference' }))
    })
    expect(screen.getByRole('button', { name: 'Copy reference' })).toBeInTheDocument()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
