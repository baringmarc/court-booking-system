// T53.3: SetPasswordPrompt in recovery mode is the step after a password-reset link is verified. The owner chose to reset,
// so there is nothing to skip: no "Skip for now". The default rendering (an invited owner's prompt) stays as it was.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../auth/api', () => ({ setPassword: vi.fn() }))

import { setPassword } from '../auth/api'
import { SetPasswordPrompt } from './SetPasswordPrompt'

const mockSet = vi.mocked(setPassword)

async function fill(pw: string, confirm: string) {
  await userEvent.type(screen.getByLabelText('New password'), pw)
  await userEvent.type(screen.getByLabelText('Confirm password'), confirm)
}

beforeEach(() => {
  mockSet.mockReset()
})

describe('SetPasswordPrompt recovery mode (T53.3)', () => {
  it('asks for a new password: its own heading, both labelled fields, "Save new password", and no way to skip', () => {
    render(<SetPasswordPrompt recovery onDone={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument()
    expect(screen.getByLabelText('New password')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirm password')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set password' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Set your password' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('success: calls setPassword with the password, then onDone, once each and in that order', async () => {
    const order: string[] = []
    mockSet.mockImplementation(async () => {
      order.push('setPassword')
    })
    const onDone = vi.fn(() => {
      order.push('onDone')
    })
    render(<SetPasswordPrompt recovery onDone={onDone} />)
    await fill('longenough1', 'longenough1')
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(mockSet).toHaveBeenCalledTimes(1)
    expect(mockSet).toHaveBeenCalledWith('longenough1')
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['setPassword', 'onDone'])
  })

  it('mismatch: shows "Passwords do not match" and neither sets the password nor finishes', async () => {
    const onDone = vi.fn()
    render(<SetPasswordPrompt recovery onDone={onDone} />)
    await fill('longenough1', 'different123')
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match')
    expect(mockSet).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('too short (under 8 characters): shows "Use at least 8 characters" and neither sets the password nor finishes', async () => {
    const onDone = vi.fn()
    render(<SetPasswordPrompt recovery onDone={onDone} />)
    await fill('short12', 'short12')
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Use at least 8 characters')
    expect(mockSet).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('failure: shows the AuthError message in an alert, does not finish, and the button is usable again', async () => {
    mockSet.mockRejectedValue(new Error('New password should be different from the old password.'))
    const onDone = vi.fn()
    render(<SetPasswordPrompt recovery onDone={onDone} />)
    await fill('longenough1', 'longenough1')
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('New password should be different from the old password.')
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument()
  })

  it('a second try after a failure saves and finishes', async () => {
    mockSet.mockRejectedValueOnce(new Error('Network hiccup')).mockResolvedValueOnce(undefined)
    const onDone = vi.fn()
    render(<SetPasswordPrompt recovery onDone={onDone} />)
    await fill('longenough1', 'longenough1')
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }))
    await screen.findByRole('alert')
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }))
    expect(mockSet).toHaveBeenCalledTimes(2)
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

describe('SetPasswordPrompt default mode is unchanged (T53.3)', () => {
  it.each([
    ['no recovery prop', <SetPasswordPrompt key="a" onDone={vi.fn()} />],
    ['recovery={false}', <SetPasswordPrompt key="b" recovery={false} onDone={vi.fn()} />],
  ])('%s: still "Set your password", "Set password" and "Skip for now"', (_name, element) => {
    render(element)
    expect(screen.getByRole('heading', { name: 'Set your password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Set password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Choose a new password' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save new password' })).not.toBeInTheDocument()
  })
})
