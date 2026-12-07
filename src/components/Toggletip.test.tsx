// T42.6: a toggletip is an info button whose text opens on click, closes on Escape or a click outside, and always
// stays in the DOM so a screen reader can read it.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Toggletip } from './Toggletip'

const TEXT = 'Plotline fees are the booking fee on each confirmed online booking.'

function setup() {
  const user = userEvent.setup()
  render(
    <div>
      <p>Somewhere else</p>
      <Toggletip label="About Plotline fees">{TEXT}</Toggletip>
      <button type="button">After</button>
    </div>,
  )
  return { user, button: screen.getByRole('button', { name: 'About Plotline fees' }) }
}

describe('Toggletip (T42.6)', () => {
  it('renders a button named by its label, closed, that does not submit a form', () => {
    const { button } = setup()
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps the text in the DOM while closed, not hidden from a screen reader', () => {
    setup()
    const text = screen.getByText(TEXT)
    expect(text).toBeInTheDocument()
    expect(text.closest('[hidden]')).toBeNull()
    expect(text.closest('[aria-hidden="true"]')).toBeNull()
    expect(getComputedStyle(text).display).not.toBe('none')
  })

  it('opens on click and closes on a second click', async () => {
    const { user, button } = setup()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText(TEXT)).toBeInTheDocument()
  })

  it('opens from the keyboard (Enter)', async () => {
    const { user, button } = setup()
    button.focus()
    await user.keyboard('{Enter}')
    expect(button).toHaveAttribute('aria-expanded', 'true')
  })

  it('closes on Escape and returns focus to the button', async () => {
    const { user, button } = setup()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
  })

  it('closes on a click outside', async () => {
    const { user, button } = setup()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByText('Somewhere else'))
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes when another control is clicked, and stays closed on an outside click', async () => {
    const { user, button } = setup()
    await user.click(button)
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByText('Somewhere else'))
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('stays open on a click inside its own text', async () => {
    const { user, button } = setup()
    await user.click(button)
    await user.click(screen.getByText(TEXT))
    expect(button).toHaveAttribute('aria-expanded', 'true')
  })

  it('two toggletips are independent buttons with their own labels', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <Toggletip label="About Plotline fees">Fee text</Toggletip>
        <Toggletip label="About Rebooked weekly">Rebooked text</Toggletip>
      </div>,
    )
    const fees = screen.getByRole('button', { name: 'About Plotline fees' })
    const rebooked = screen.getByRole('button', { name: 'About Rebooked weekly' })
    await user.click(fees)
    expect(fees).toHaveAttribute('aria-expanded', 'true')
    expect(rebooked).toHaveAttribute('aria-expanded', 'false')
    await user.click(rebooked)
    expect(rebooked).toHaveAttribute('aria-expanded', 'true')
    expect(fees).toHaveAttribute('aria-expanded', 'false')
  })
})
