// T57.3: the "About the … courts" panel is gone; the chosen sport's court descriptions show above the grid, once when all
// of that sport's courts share one, otherwise each prefixed with its court's name. BookPage has no page heading of its own.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../catalog/api'
import { addDays, todayInZone } from '../../lib/time'
import { fetchAvailability, fetchPlatformFee } from './api'
import { BookPage } from './BookPage'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchPublicSchedule: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchPlatformFee: vi.fn(), fetchFreeSlotCounts: vi.fn(async () => []),
}))

const mk = (id: string, name: string, sport: string, description: string) =>
  ({ id, name, sport, description, default_hourly_rate: 400, is_active: true, court_photos: [] }) as unknown as CourtWithPhotos

const today = todayInZone('Asia/Manila')
const schedule: PublicSchedulePeriod[] = ['A', 'B', 'C'].map((court_id) => ({
  court_id, operating_date: today,
  period_start: new Date(`${today}T00:00:00+08:00`).toISOString(),
  period_end: new Date(`${addDays(today, 1)}T00:00:00+08:00`).toISOString(),
  booking_start: today, booking_end: addDays(today, 30),
}))

function renderPage(courts: CourtWithPhotos[]) {
  vi.mocked(fetchCourts).mockResolvedValue(courts)
  vi.mocked(fetchAvailability).mockResolvedValue(courts.map((c) => ({
    court_id: c.id, slot_start: new Date(`${today}T10:00:00+08:00`).toISOString(), slot_end: new Date(`${today}T11:00:00+08:00`).toISOString(),
    price: 400, status: 'free', booker_first_name: null, open_play_session_id: null, block_key: null,
  })))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/book?sport=tennis']}><BookPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

const grid = () => screen.findByRole('region', { name: 'Court times' })
const isBefore = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

/** T57.5: descriptions sit under the sport buttons (or the payment sentence), above the dates. */
function expectBetween(after: Element, notes: Element) {
  expect(isBefore(after, notes), 'after what is above it').toBe(true)
  expect(isBefore(notes, screen.getByRole('group', { name: 'Date' })), 'before the dates').toBe(true)
}

describe('BookPage court descriptions (T57.3)', () => {
  beforeEach(() => {
    vi.mocked(fetchVenueSettings).mockResolvedValue({ timezone: 'Asia/Manila', currency: 'PHP', booking_window_days: 30 } as VenueSettings)
    vi.mocked(fetchPublicSchedule).mockResolvedValue(schedule)
    vi.mocked(fetchPlatformFee).mockResolvedValue(0)
  })

  it('a description shared by all of the sport’s courts shows once, above the grid; no "About the … courts" panel', async () => {
    const { container } = renderPage([
      mk('A', 'Tennis 1', 'tennis', 'Clay surface.'), mk('B', 'Tennis 2', 'tennis', 'Clay surface.'),
      mk('C', 'Badminton 1', 'badminton', 'Wooden floor.'),
    ])
    const region = await grid()
    const text = screen.getByText('Clay surface.')
    expect(isBefore(text, region)).toBe(true)
    expect(screen.queryByText(/Wooden floor\./)).not.toBeInTheDocument()
    expect(screen.queryByText(/About the .* courts/)).not.toBeInTheDocument()
    expect(container.querySelector('details.court-info')).toBeNull()
  })

  it('different descriptions each show, prefixed with their court’s name', async () => {
    const { container } = renderPage([mk('A', 'Tennis 1', 'tennis', 'Clay surface.'), mk('B', 'Tennis 2', 'tennis', 'Hard court.')])
    const region = await grid()
    for (const description of [/Clay surface\./, /Hard court\./]) {
      const text = screen.getByText(description)
      expect(isBefore(text, region), `${description} comes before the grid`).toBe(true)
      expect(text.closest('details'), `${description} is not tucked in a panel`).toBeNull()
    }
    expect(container).toHaveTextContent(/Tennis 1\s*[:—–·-]?\s*Clay surface\./)
    expect(container).toHaveTextContent(/Tennis 2\s*[:—–·-]?\s*Hard court\./)
  })

  it('a shared description is a quiet line under the sport buttons, above the dates; the old notes block is gone', async () => {
    const { container } = renderPage([mk('A', 'Tennis 1', 'tennis', 'Clay surface.'), mk('C', 'Badminton 1', 'badminton', 'Wooden floor.')])
    await grid()
    const notes = screen.getByText('Clay surface.')
    expect(notes.tagName).toBe('P')
    expect(notes).toHaveClass('court-notes')
    expectBetween(screen.getByRole('group', { name: 'Sport' }), notes)
    expect(container.querySelector('.book-notes')).toBeNull()
    expect(screen.queryByText(/Tap a time to select it/)).not.toBeInTheDocument()
  })

  it('different descriptions are a list, one line per court, under the sport buttons', async () => {
    const { container } = renderPage([
      mk('A', 'Tennis 1', 'tennis', 'Clay surface.'), mk('B', 'Tennis 2', 'tennis', 'Hard court.'),
      mk('C', 'Badminton 1', 'badminton', 'Wooden floor.'),
    ])
    await grid()
    const notes = container.querySelector<HTMLElement>('ul.court-notes')!
    expect(notes).not.toBeNull()
    expect(notes.querySelectorAll('li')).toHaveLength(2)
    expectBetween(screen.getByRole('group', { name: 'Sport' }), notes)
  })

  it('one sport: the description is under the payment sentence, above the dates', async () => {
    const { container } = renderPage([mk('A', 'Tennis 1', 'tennis', 'Clay surface.')])
    await grid()
    expect(screen.queryByRole('group', { name: 'Sport' })).not.toBeInTheDocument()
    const notes = screen.getByText('Clay surface.')
    expect(notes).toHaveClass('court-notes')
    expectBetween(container.querySelector('.venue-lead')!, notes)
  })

  it('BookPage has no h1 of its own: the venue page names the page', async () => {
    renderPage([mk('A', 'Tennis 1', 'tennis', '')])
    await grid()
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })
})
