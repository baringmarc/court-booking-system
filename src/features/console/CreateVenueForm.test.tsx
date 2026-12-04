// T14.6 reworked for T41.2 (no owner email, no invite): create a venue from a lead: seeding, success and failure paths.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/queryClient'
import type { Lead } from './api'

vi.mock('./api', () => ({
  fetchLeads: vi.fn(), updateLead: vi.fn(), fetchIsPlatformAdmin: vi.fn(),
  createVenue: vi.fn(), inviteVenueOwner: vi.fn(),
}))

const { createVenue, inviteVenueOwner, updateLead } = await import('./api')
const { CreateVenueForm } = await import('./CreateVenueForm')

function lead(over: Partial<Lead> = {}): Lead {
  return {
    id: 'l1', first_name: 'Ana', last_name: 'Reyes', email: 'ana@example.com', phone: '0917 000 0001',
    venue_name: 'Smash Pickleball Club', location: 'Cebu', courts: 4, facebook: null, message: null,
    status: 'new', notes: null, consented_at: '2030-01-01T00:00:00Z',
    created_at: '2030-01-02T00:00:00Z', updated_at: '2030-01-02T00:00:00Z', ...over,
  }
}

const onClose = vi.fn()

function renderForm(l: Lead = lead()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><CreateVenueForm lead={l} onClose={onClose} /></QueryClientProvider>)
}

const submit = () => userEvent.click(screen.getByRole('button', { name: 'Create venue' }))

beforeEach(() => {
  for (const f of [createVenue, inviteVenueOwner, updateLead]) vi.mocked(f).mockReset()
  onClose.mockReset()
  vi.mocked(createVenue).mockResolvedValue('v-1')
  vi.mocked(inviteVenueOwner).mockResolvedValue({ invited: true })
  vi.mocked(updateLead).mockResolvedValue(undefined)
})

describe('CreateVenueForm seeding', () => {
  it('seeds name, subdomain and timezone from the lead, with no owner email field', () => {
    renderForm()
    expect(screen.getByLabelText('Venue name')).toHaveValue('Smash Pickleball Club')
    expect(screen.getByLabelText('Subdomain')).toHaveValue('smash-pickleball-club')
    expect(screen.getByLabelText('Timezone')).toHaveValue('Asia/Manila')
    expect(screen.queryByLabelText('Owner email')).toBeNull()
    expect(screen.queryByRole('textbox', { name: /email/i })).toBeNull()
    expect(screen.getByText(/smash-pickleball-club\.plotline\.fit/)).toBeInTheDocument()
  })

  it('updates the address preview when the subdomain is edited', async () => {
    renderForm()
    const sub = screen.getByLabelText('Subdomain')
    await userEvent.clear(sub)
    await userEvent.type(sub, 'smash')
    expect(screen.getByText(/smash\.plotline\.fit/)).toBeInTheDocument()
  })
})

describe('CreateVenueForm success', () => {
  it('creates the venue, marks the lead won, sends no invite and says the venue is ready to set up', async () => {
    renderForm()
    await submit()
    const status = await screen.findByRole('status')
    expect(status).not.toHaveTextContent(/invit/i)
    expect(status).toHaveTextContent('smash-pickleball-club.plotline.fit')
    expect(status).toHaveTextContent('Smash Pickleball Club')
    expect(createVenue).toHaveBeenCalledWith({ slug: 'smash-pickleball-club', name: 'Smash Pickleball Club', timezone: 'Asia/Manila' })
    expect(inviteVenueOwner).not.toHaveBeenCalled()
    expect(updateLead).toHaveBeenCalledWith('l1', { status: 'won' })
  })

  it('links to the new venue\'s admin after creating it', async () => {
    renderForm()
    await submit()
    await screen.findByRole('status')
    expect(screen.getByRole('link', { name: 'Open admin' })).toHaveAttribute('href', 'https://smash-pickleball-club.plotline.fit/admin')
  })

  it('links to the edited subdomain, not the suggested one', async () => {
    renderForm()
    const sub = screen.getByLabelText('Subdomain')
    await userEvent.clear(sub)
    await userEvent.type(sub, 'smash')
    await submit()
    await screen.findByRole('status')
    expect(screen.getByRole('link', { name: 'Open admin' })).toHaveAttribute('href', 'https://smash.plotline.fit/admin')
  })

  it('uses the edited values when creating', async () => {
    renderForm()
    const sub = screen.getByLabelText('Subdomain')
    await userEvent.clear(sub)
    await userEvent.type(sub, 'smash')
    await submit()
    await screen.findByRole('status')
    expect(createVenue).toHaveBeenCalledWith(expect.objectContaining({ slug: 'smash' }))
    expect(inviteVenueOwner).not.toHaveBeenCalled()
  })

  it('the Close button calls onClose', async () => {
    renderForm()
    await submit()
    await screen.findByRole('status')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('disables the submit button while pending', async () => {
    vi.mocked(createVenue).mockReturnValue(new Promise(() => {}))
    renderForm()
    await submit()
    expect(await screen.findByRole('button', { name: 'Create venue' })).toBeDisabled()
  })
})

describe('CreateVenueForm failures', () => {
  it('slug_taken says the subdomain is taken, keeps typed values, does not mark the lead won', async () => {
    vi.mocked(createVenue).mockRejectedValue(new ApiError('slug taken', 'P0001', 'slug_taken'))
    renderForm()
    const sub = screen.getByLabelText('Subdomain')
    await userEvent.clear(sub)
    await userEvent.type(sub, 'smash')
    await submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(/taken/i)
    expect(screen.getByLabelText('Subdomain')).toHaveValue('smash')
    expect(inviteVenueOwner).not.toHaveBeenCalled()
    expect(updateLead).not.toHaveBeenCalled()
  })

  it('slug_reserved says the subdomain is reserved', async () => {
    vi.mocked(createVenue).mockRejectedValue(new ApiError('reserved', 'P0001', 'slug_reserved'))
    renderForm()
    await submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(/reserved/i)
  })

  it('other errors show the error message', async () => {
    vi.mocked(createVenue).mockRejectedValue(new ApiError('Platform admins only.', 'P0001', 'not_platform_admin'))
    renderForm()
    await submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Platform admins only.')
    expect(screen.getByLabelText('Venue name')).toHaveValue('Smash Pickleball Club')
  })
})
