// T43.1: the "change the order of sports in Settings" pointer is for owners; staff can't open Settings.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCourts, fetchVenueSettings, type CourtWithPhotos, type VenueSettings } from '../catalog/api'
import { CourtsPage } from './CourtsPage'

const h = vi.hoisted(() => ({ isOwner: false }))
vi.mock('../auth/useVenueAccess', () => ({ useVenueAccess: () => ({ isOwner: h.isOwner }) }))
vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', () => ({ reorderCourts: vi.fn() }))

const court = { id: 't1', name: 'Tennis Court', sport: 'tennis', sort_order: 0, is_active: true, default_hourly_rate: 350, court_photos: [] } as unknown as CourtWithPhotos

beforeEach(() => {
  h.isOwner = false
  vi.mocked(fetchCourts).mockReset().mockResolvedValue([court])
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue({ currency: 'PHP' } as VenueSettings)
})

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><CourtsPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('CourtsPage by role (T43.1)', () => {
  it('staff keep the ordering sentence but get no Settings link', async () => {
    renderPage()
    expect(await screen.findByText(/Courts are listed in the order players see them\./)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    expect(document.querySelector('a[href="/admin/settings"]')).toBeNull()
    expect(screen.queryByText(/Change the order of sports/)).not.toBeInTheDocument()
  })

  it('an owner gets the Settings link', async () => {
    h.isOwner = true
    renderPage()
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/admin/settings')
    expect(screen.getByText(/Change the order of sports in/)).toBeInTheDocument()
  })
})
