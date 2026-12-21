// T55.2: the note a paid booking shows instead of Cancel (SPEC §7 `/booking/:ref`): contact the venue to move the
// booking, with a Messenger link when the venue has one, else Facebook, else none.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchSocialLinks, type SocialLink } from '../venue/api'
import { ChangeTimeNote } from './ChangeTimeNote'

vi.mock('../venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchSocialLinks: vi.fn() }))

const MESSENGER: SocialLink = { platform: 'messenger', url: 'https://m.me/claudexcourts' }
const FACEBOOK: SocialLink = { platform: 'facebook', url: 'https://www.facebook.com/claudex' }
const WEBSITE: SocialLink = { platform: 'website', url: 'https://claudex.example.ph' }

function renderNote() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><ChangeTimeNote venueName="Claudex Courts" /></QueryClientProvider>)
}

beforeEach(() => {
  vi.mocked(fetchSocialLinks).mockReset().mockResolvedValue([])
})

describe('ChangeTimeNote', () => {
  it('has the heading and says online cancellation is not available once payment is sent, naming the venue', async () => {
    renderNote()
    expect(screen.getByRole('heading', { level: 2, name: 'Need to change your time?' })).toBeInTheDocument()
    expect(screen.getByText("Online cancellation isn't available once payment is sent. Contact Claudex Courts to move your booking to another time.")).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('links to Messenger in a new tab when the venue has it, ahead of Facebook', async () => {
    vi.mocked(fetchSocialLinks).mockResolvedValue([FACEBOOK, WEBSITE, MESSENGER])
    renderNote()
    const link = await screen.findByRole('link', { name: 'Message Claudex Courts on Messenger (opens in a new tab)' })
    expect(link).toHaveAttribute('href', MESSENGER.url)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByRole('link', { name: /Facebook/ })).not.toBeInTheDocument()
  })

  it('falls back to Facebook when there is no Messenger link', async () => {
    vi.mocked(fetchSocialLinks).mockResolvedValue([WEBSITE, FACEBOOK])
    renderNote()
    const link = await screen.findByRole('link', { name: 'Message Claudex Courts on Facebook (opens in a new tab)' })
    expect(link).toHaveAttribute('href', FACEBOOK.url)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('shows no link with neither, while loading, or when the read fails', async () => {
    vi.mocked(fetchSocialLinks).mockResolvedValue([WEBSITE])
    const view = renderNote()
    await vi.waitFor(() => expect(fetchSocialLinks).toHaveBeenCalled())
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    view.unmount()

    vi.mocked(fetchSocialLinks).mockReset().mockRejectedValue(new Error('boom'))
    renderNote()
    await vi.waitFor(() => expect(fetchSocialLinks).toHaveBeenCalled())
    expect(screen.getByText(/Contact Claudex Courts to move your booking/)).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
