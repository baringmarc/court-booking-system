// T14.5d migrated for T17.19: a venue's owner can be sent a fresh invite or sign-in link from the venue's detail panel.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import type { VenueOverview } from './api'

const mocks = vi.hoisted(() => ({
  admin: vi.fn<() => Promise<boolean>>(), venues: vi.fn(), resend: vi.fn(), approvals: vi.fn(), leadEmail: vi.fn<(name: string) => Promise<string | null>>(),
}))
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchLeadEmailForVenue: mocks.leadEmail, // T41.2: the owner form's email seed
  fetchIsPlatformAdmin: mocks.admin, fetchVenuesPage: mocks.venues, resendOwnerInvite: mocks.resend, fetchShowcaseApprovals: mocks.approvals,
  // T18.2, T18.4: the panel also reads the online payments and walk-ins switches.
  fetchOnlinePayments: async () => [{ venue_id: 'v1', online_payments_enabled: false }],
  fetchWalkIns: async () => [{ venue_id: 'v1', walk_ins_enabled: false }],
}))

const { ConsoleApp } = await import('./ConsoleApp')

const venue: VenueOverview = {
  venue_id: 'v1', slug: 'e2e-alpha', name: 'E2E Alpha Courts', status: 'draft',
  month_transactions: 0, month_total: 0, open_invoices: 0,
}

async function mountPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><AuthContext.Provider value={authState('admin')}>
    <MemoryRouter initialEntries={['/venues?open=v1']}><ConsoleApp /></MemoryRouter>
  </AuthContext.Provider></QueryClientProvider>)
  const panel = await waitFor(() => {
    const el = screen.queryByRole('dialog', { name: /E2E Alpha Courts/ }) ?? screen.queryByRole('region', { name: /E2E Alpha Courts/ })
    expect(el).not.toBeNull()
    return el as HTMLElement
  })
  return panel
}

/** Opens the owner form and types an address (the lookup is null in these tests, so the field starts empty). */
async function openForm() {
  const panel = await mountPanel()
  await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
  await userEvent.type(within(panel).getByLabelText('Owner email'), 'owner@example.com')
  return panel
}

beforeEach(() => {
  mocks.admin.mockReset().mockResolvedValue(true)
  mocks.venues.mockReset().mockResolvedValue({ rows: [venue], total: 1 })
  mocks.approvals.mockReset().mockResolvedValue([{ id: 'v1', showcase_approved: false }])
  mocks.resend.mockReset()
  mocks.leadEmail.mockReset().mockResolvedValue(null)
})

describe('Venue detail resend invite (T14.5d)', () => {
  it('is offered for a draft venue too, as "Send invite" (T41.2: no invite has necessarily gone out yet)', async () => {
    const panel = await mountPanel()
    expect(within(panel).queryByRole('button', { name: 'Resend invite' })).toBeNull()
    expect(within(panel).getAllByRole('button', { name: 'Send invite' })).toHaveLength(1)
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(within(panel).getByLabelText('Owner email')).toBeInTheDocument()
    // The opener goes away once the form is open, so only the submit button has that name.
    expect(within(panel).getAllByRole('button', { name: 'Send invite' })).toHaveLength(1)
    expect(within(panel).getByText('Send the owner a fresh way in.')).toBeInTheDocument()
  })

  it('looks the lead up by the venue name', async () => {
    await mountPanel()
    await waitFor(() => expect(mocks.leadEmail).toHaveBeenCalledWith('E2E Alpha Courts'))
  })

  it('seeds the email from the won lead when exactly one matches', async () => {
    mocks.leadEmail.mockResolvedValue('ana@example.com')
    const panel = await mountPanel()
    await waitFor(() => expect(mocks.leadEmail).toHaveBeenCalled())
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    await waitFor(() => expect((within(panel).getByLabelText('Owner email') as HTMLInputElement).value).toBe('ana@example.com'))
  })

  it('sends the seeded email without typing and reports what was sent', async () => {
    mocks.leadEmail.mockResolvedValue('ana@example.com')
    mocks.resend.mockResolvedValue({ sent: 'invite' })
    const panel = await mountPanel()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    await waitFor(() => expect((within(panel).getByLabelText('Owner email') as HTMLInputElement).value).toBe('ana@example.com'))
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(mocks.resend).toHaveBeenCalledWith({ venueId: 'v1', email: 'ana@example.com' })
    expect(await within(panel).findByRole('status')).toHaveTextContent('An account setup invitation is on its way to ana@example.com.')
  })

  it('leaves the email empty when no lead matches (zero or two different emails give null)', async () => {
    const panel = await mountPanel()
    await waitFor(() => expect(mocks.leadEmail).toHaveBeenCalled())
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(within(panel).getByLabelText('Owner email')).toHaveValue('')
  })

  it('leaves the email empty and shows no error when the lookup fails', async () => {
    mocks.leadEmail.mockRejectedValue(new Error('lookup failed'))
    const panel = await mountPanel()
    await waitFor(() => expect(mocks.leadEmail).toHaveBeenCalled())
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(within(panel).getByLabelText('Owner email')).toHaveValue('')
    expect(within(panel).queryByText(/lookup failed/)).toBeNull()
    expect(within(panel).queryByRole('alert')).toBeNull()
  })

  it('keeps the form usable while the lookup is still loading (empty, typeable)', async () => {
    mocks.leadEmail.mockReturnValue(new Promise(() => {}))
    const panel = await mountPanel()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    const input = within(panel).getByLabelText('Owner email')
    expect(input).toHaveValue('')
    await userEvent.type(input, 'typed@example.com')
    expect(input).toHaveValue('typed@example.com')
  })

  it('sends the venue and the typed email, and says a fresh access link is on its way', async () => {
    mocks.resend.mockResolvedValue({ sent: 'link' })
    const panel = await openForm()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(mocks.resend).toHaveBeenCalledWith({ venueId: 'v1', email: 'owner@example.com' })
    expect(await within(panel).findByRole('status')).toHaveTextContent('A fresh access link is on its way to owner@example.com.')
  })

  it('says an account setup invitation is on its way for an email with no account', async () => {
    mocks.resend.mockResolvedValue({ sent: 'invite' })
    const panel = await openForm()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(await within(panel).findByRole('status')).toHaveTextContent('An account setup invitation is on its way to owner@example.com.')
  })

  it('says a welcome email with the sign-in link is on its way, and no longer mentions a password', async () => {
    mocks.resend.mockResolvedValue({ sent: 'welcome' })
    const panel = await openForm()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    const status = await within(panel).findByRole('status')
    expect(status).toHaveTextContent('A welcome email with the sign-in link is on its way to owner@example.com.')
    expect(status).not.toHaveTextContent('already has a password')
  })

  it('clears the status when the email is edited, so it never names an address that was not sent', async () => {
    mocks.resend.mockResolvedValue({ sent: 'link' })
    const panel = await openForm()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(await within(panel).findByRole('status')).toBeInTheDocument()
    await userEvent.type(within(panel).getByLabelText('Owner email'), 'x')
    expect(within(panel).queryByRole('status')).toBeNull()
  })

  it('shows the error when sending fails', async () => {
    mocks.resend.mockRejectedValue(new Error("We couldn't send the email."))
    const panel = await openForm()
    await userEvent.click(within(panel).getByRole('button', { name: 'Send invite' }))
    expect(await within(panel).findByRole('alert')).toHaveTextContent("We couldn't send the email.")
  })
})
