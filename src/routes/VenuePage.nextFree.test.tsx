// T57.5: where the open play band sits on the venue page: between the booking part and Good to know. Nothing of "Next free
// today" stands above "Book a court" any more. The clock is pinned: Tuesday 2026-12-22, 10 AM in Asia/Manila.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fetchAvailability, fetchPlatformFee } from '../features/booking/api'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type VenueSettings,
} from '../features/catalog/api'
import { fetchUpcomingOpenPlay } from '../features/openPlay/api'
import { VenuePage } from './VenuePage'

vi.mock('../features/catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchVenueSettings: vi.fn(), fetchCourts: vi.fn(), fetchPublicSchedule: vi.fn(),
}))
vi.mock('../features/booking/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchPlatformFee: vi.fn(), fetchFreeSlotCounts: vi.fn(async () => []),
}))
vi.mock('../features/openPlay/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchUpcomingOpenPlay: vi.fn(),
}))
vi.mock('../features/venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSocialLinks: vi.fn().mockResolvedValue([]),
  fetchInfoSections: vi.fn().mockResolvedValue([]),
  fetchAmenities: vi.fn().mockResolvedValue([]),
}))

const at = (date: string, hour: number) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+08:00`).toISOString()
const court = { id: 'A', name: 'Badminton 1', sport: 'badminton', description: '', default_hourly_rate: 350, is_active: true, court_photos: [] }
const isBefore = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const originalScrollIntoView = Element.prototype.scrollIntoView

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-22', 10)))
  Element.prototype.scrollIntoView = () => {}
  vi.mocked(fetchVenueSettings).mockResolvedValue({
    venue_id: 'v1', name: 'Claudex Courts', currency: 'PHP', timezone: 'Asia/Manila', booking_window_days: 30, address: '', maps_url: '',
  } as VenueSettings)
  vi.mocked(fetchCourts).mockResolvedValue([court as unknown as CourtWithPhotos])
  vi.mocked(fetchPublicSchedule).mockResolvedValue([{
    court_id: 'A', operating_date: '2026-12-22', period_start: at('2026-12-22', 6), period_end: at('2026-12-22', 22),
    booking_start: '2026-12-22', booking_end: '2027-01-21',
  }])
  vi.mocked(fetchPlatformFee).mockResolvedValue(0)
  vi.mocked(fetchAvailability).mockResolvedValue([{
    court_id: 'A', slot_start: at('2026-12-22', 11), slot_end: at('2026-12-22', 12), price: 350, status: 'free',
    booker_first_name: null, open_play_session_id: null, block_key: null,
  }])
  vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([{
    id: 'S1', title: 'Saturday open play', details: '', links: [],
    starts_at: at('2026-12-26', 18), ends_at: at('2026-12-26', 21), court_ids: ['A'],
  }])
})
afterEach(() => {
  vi.useRealTimers()
  Element.prototype.scrollIntoView = originalScrollIntoView
})

it.each(['/', '/book'])('%s: "Book a court", then the open play band, then Good to know; no "Next free today" section', async (path) => {
  const { container } = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><VenuePage /></MemoryRouter>
    </QueryClientProvider>,
  )
  const band = await screen.findByRole('region', { name: 'Saturday open play' })
  const good = await screen.findByRole('heading', { level: 2, name: 'Good to know' })
  const book = container.querySelector('section#book') as HTMLElement
  expect(book).toContainElement(screen.getByRole('heading', { level: 2, name: 'Book a court' }))
  expect(book).not.toContainElement(band)
  expect(isBefore(book, band), 'the band after the booking part').toBe(true)
  expect(isBefore(band, good), 'the band before Good to know').toBe(true)
  await screen.findByRole('region', { name: 'Court times' })
  expect(screen.queryByRole('region', { name: 'Next free today' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Next free today' })).not.toBeInTheDocument()
})

it('the band and its dialog name the courts in the venue’s order, whatever order the session has them in', async () => {
  const named = (id: string, name: string) => ({ ...court, id, name }) as unknown as CourtWithPhotos
  vi.mocked(fetchCourts).mockResolvedValue([named('A', 'Badminton 1'), named('B', 'Badminton 2'), named('C', 'Badminton 3')])
  vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([{
    id: 'S1', title: 'Saturday open play', details: '', links: [],
    starts_at: at('2026-12-26', 18), ends_at: at('2026-12-26', 21), court_ids: ['C', 'gone', 'A'],
  }])
  const showModal = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  try {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/']}><VenuePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    const band = await screen.findByRole('region', { name: 'Saturday open play' })
    expect(band).toHaveTextContent('· Badminton 1 and Badminton 3')
    fireEvent.click(within(band).getByRole('button', { name: 'See details' }))
    expect(await screen.findByRole('dialog', { name: 'Saturday open play' })).toHaveTextContent('Badminton 1, Badminton 3')
  } finally {
    HTMLDialogElement.prototype.showModal = showModal
  }
})
