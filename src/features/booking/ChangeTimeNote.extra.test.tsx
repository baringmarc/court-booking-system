// T55.2, builder's edge cases: once the social links have loaded, only Messenger or Facebook becomes the note's link,
// never another platform (the test check's finding: the locked test asserted before the query resolved).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchSocialLinks, type SocialLink } from '../venue/api'
import { ChangeTimeNote } from './ChangeTimeNote'

vi.mock('../venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchSocialLinks: vi.fn() }))

const OTHERS: SocialLink[] = [
  { platform: 'website', url: 'https://claudex.example.ph' },
  { platform: 'instagram', url: 'https://www.instagram.com/claudex' },
  { platform: 'tiktok', url: 'https://www.tiktok.com/@claudex' },
]

function renderNote() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><ChangeTimeNote venueName="Claudex Courts" /></QueryClientProvider>)
  return client
}

beforeEach(() => {
  vi.mocked(fetchSocialLinks).mockReset()
})

describe('ChangeTimeNote links', () => {
  it('shows no link after the links load when the venue has only other platforms', async () => {
    vi.mocked(fetchSocialLinks).mockResolvedValue(OTHERS)
    const client = renderNote()
    await vi.waitFor(() => expect(client.getQueryCache().getAll()[0]?.state.status).toBe('success'))
    expect(screen.getByText(/Contact Claudex Courts to move your booking/)).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows no link while the links are still loading, then the Messenger link once they arrive', async () => {
    let resolve: (links: SocialLink[]) => void = () => {}
    vi.mocked(fetchSocialLinks).mockReturnValue(new Promise((r) => { resolve = r }))
    renderNote()
    expect(screen.getByRole('heading', { name: 'Need to change your time?' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    resolve([...OTHERS, { platform: 'messenger', url: 'https://m.me/claudexcourts' }])
    expect(await screen.findByRole('link', { name: 'Message Claudex Courts on Messenger (opens in a new tab)' })).toHaveAttribute('href', 'https://m.me/claudexcourts')
  })
})
