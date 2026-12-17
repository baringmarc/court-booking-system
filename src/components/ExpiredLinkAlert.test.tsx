// T53.2: one wording for a used or expired emailed link, shown on /admin/accept, /admin/login?link=expired and the
// staff sign-in form of a draft venue.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ExpiredLinkAlert } from './ExpiredLinkAlert'

const MESSAGE = "This link was already used or has expired. Reply to the email we sent you and we'll send a new one."

describe('ExpiredLinkAlert (T53.2)', () => {
  it('says the link was already used or has expired and how to get a new one, in an alert', () => {
    render(<ExpiredLinkAlert />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe(MESSAGE)
  })

  it('is a form-error paragraph, like the other messages on the sign-in forms', () => {
    render(<ExpiredLinkAlert />)
    const alert = screen.getByRole('alert')
    expect(alert.tagName).toBe('P')
    expect(alert).toHaveClass('form-error')
  })

  it('renders exactly one alert and nothing else', () => {
    const { container } = render(<ExpiredLinkAlert />)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(container.children).toHaveLength(1)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
