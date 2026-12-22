// T22.1: /book?sport=<sport> opens that sport's tab; an unknown value falls back to the first sport.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type VenueSettings,
} from '../catalog/api'
import { fetchAvailability } from './api'
import { BookPage } from './BookPage'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchPublicSchedule: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchFreeSlotCounts: vi.fn(async () => []),
}))

const mk = (id: string, name: string, sport: string) =>
  ({ id, name, sport, description: '', is_active: true, court_photos: [] }) as unknown as CourtWithPhotos

function renderPage(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/book${search}`]}><BookPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

/** The sports of the pressed buttons: each button also carries its court count and starting price (T57.3). */
async function pressed() {
  const group = await screen.findByRole('group', { name: 'Sport' })
  return within(group).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent?.match(/^(Badminton|Pickleball|Basketball|Tennis)/)?.[0])
}

describe('BookPage sport param', () => {
  beforeEach(() => {
    vi.mocked(fetchVenueSettings).mockResolvedValue({ timezone: 'Asia/Manila', currency: 'PHP', booking_window_days: 30 } as VenueSettings)
    vi.mocked(fetchCourts).mockResolvedValue([mk('A', 'Badminton 1', 'badminton'), mk('B', 'Pickleball 1', 'pickleball')])
    vi.mocked(fetchPublicSchedule).mockResolvedValue([])
    vi.mocked(fetchAvailability).mockResolvedValue([])
  })

  it('?sport=<second sport> opens that tab', async () => {
    renderPage('?sport=pickleball')
    expect(await pressed()).toEqual(['Pickleball'])
  })

  it('each sport button says how many courts it has and the lowest starting price, with no photos (T57.3)', async () => {
    const photos = [{ id: 'p', path: 'courts/A/x.webp', sort_order: 0 }]
    const court = (id: string, name: string, sport: string, rate: number) =>
      ({ ...mk(id, name, sport), default_hourly_rate: rate, court_photos: photos }) as CourtWithPhotos
    vi.mocked(fetchCourts).mockResolvedValue([
      court('A', 'Badminton 1', 'badminton', 500), court('B', 'Badminton 2', 'badminton', 400), court('C', 'Pickleball 1', 'pickleball', 350.5),
    ])
    renderPage('')
    const group = await screen.findByRole('group', { name: 'Sport' })
    const [badminton, pickleball] = within(group).getAllByRole('button')
    expect(badminton).toHaveTextContent(/^Badminton\s*2 courts, from ₱400$/)
    expect(pickleball).toHaveTextContent(/^Pickleball\s*1 court, from ₱350\.50$/)
    expect(within(group).getByRole('button', { name: /^Badminton\s*2 courts, from ₱400$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(group.querySelector('img')).toBeNull()
    expect(within(group).queryByRole('img')).not.toBeInTheDocument()
  })

  it('one sport: no sport picker', async () => {
    vi.mocked(fetchCourts).mockResolvedValue([mk('A', 'Badminton 1', 'badminton')])
    renderPage('')
    await screen.findByRole('group', { name: 'Date' })
    expect(screen.queryByRole('group', { name: 'Sport' })).not.toBeInTheDocument()
  })

  it('an unknown sport value falls back to the first sport', async () => {
    renderPage('?sport=curling')
    expect(await pressed()).toEqual(['Badminton'])
  })

  it('no sport param opens the first sport', async () => {
    renderPage('')
    expect(await pressed()).toEqual(['Badminton'])
  })
})
