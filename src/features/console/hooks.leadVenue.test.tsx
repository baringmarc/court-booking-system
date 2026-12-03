// T17.25 reworked for T41.2: converting a lead makes the venue and marks the lead won; it no longer invites the owner.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lead } from './api'

const mocks = vi.hoisted(() => ({ create: vi.fn(), invite: vi.fn(), update: vi.fn() }))
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  createVenue: mocks.create, inviteVenueOwner: mocks.invite, updateLead: mocks.update,
}))

const { useCreateVenueFromLead } = await import('./hooks')

const lead = { id: 'lead-1', status: 'talking' } as Lead
const input = { lead, slug: 'e2e-x', name: 'E2E X', timezone: 'Asia/Manila' }

function setup() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return renderHook(() => useCreateVenueFromLead(), { wrapper })
}

beforeEach(() => {
  mocks.create.mockReset().mockResolvedValue('venue-1')
  mocks.invite.mockReset()
  mocks.update.mockReset().mockResolvedValue(undefined)
})

describe('useCreateVenueFromLead (T41.2)', () => {
  it('creates the venue, marks the lead won and sends no invite', async () => {
    const { result } = setup()
    await act(async () => { await result.current.mutateAsync(input) })
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.create).toHaveBeenCalledWith({ slug: 'e2e-x', name: 'E2E X', timezone: 'Asia/Manila' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.update).toHaveBeenCalledWith('lead-1', { status: 'won' })
    expect(mocks.invite).not.toHaveBeenCalled()
  })

  it('leaves the lead alone and surfaces the error when createVenue fails', async () => {
    mocks.create.mockRejectedValue(new Error('That subdomain is taken.'))
    const { result } = setup()
    await act(async () => { await result.current.mutateAsync(input).catch(() => {}) })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toBe('That subdomain is taken.')
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.invite).not.toHaveBeenCalled()
  })
})
