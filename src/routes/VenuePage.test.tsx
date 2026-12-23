// T57.3: / and /book are one page: photos, the venue's name, address, open line and amenities, then the booking, then
// Good to know. The clock is pinned (only Date is faked): Tuesday 2026-12-22, 10 AM in the venue's zone (Asia/Manila).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchAvailability, fetchPlatformFee } from '../features/booking/api'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../features/catalog/api'
import { fetchAmenities, fetchInfoSections } from '../features/venue/api'
import { router } from './router'
import { VenuePage } from './VenuePage'

vi.mock('../features/catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchVenueSettings: vi.fn(),
  fetchCourts: vi.fn(),
  fetchPublicSchedule: vi.fn(),
}))
vi.mock('../features/booking/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAvailability: vi.fn(),
  fetchPlatformFee: vi.fn(),
  fetchFreeSlotCounts: vi.fn(async () => []),
}))
vi.mock('../features/venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSocialLinks: vi.fn().mockResolvedValue([]),
  fetchInfoSections: vi.fn(),
  fetchAmenities: vi.fn(),
}))
vi.mock('../features/catalog/media', () => ({ mediaUrl: (path: string) => `https://cdn.test/${path}` }))

const NAME = 'Claudex Courts'
const ADDRESS = '123 Rizal Ave, Makati City'
const MAPS = 'https://maps.app.goo.gl/E2eAyalaTriangle'
const ON = 'Pick a court and a time, then pay online with a card, GCash or Maya, or by bank transfer.'
const OFF = 'Pick a court and a time, then pay with GCash, Maya or a bank transfer.'
const BANNER = { banner_path: 'banner/x.webp', banner_alt: 'Claudex Courts banner' }

const court = (id: string, name: string, sport: string, photos = 0) => ({
  id, name, sport, description: 'Wooden floor.', default_hourly_rate: 400, is_active: true,
  court_photos: Array.from({ length: photos }, (_, i) => ({ id: `${id}-${i}`, path: `courts/${id}/${i}.webp`, sort_order: i })),
}) as unknown as CourtWithPhotos
const COURTS = [court('A', 'Badminton 1', 'badminton'), court('B', 'Badminton 2', 'badminton'), court('C', 'Tennis Court', 'tennis')]

const DATES = Array.from({ length: 7 }, (_, i) => `2026-12-${22 + i}`)
const SCHEDULE: PublicSchedulePeriod[] = COURTS.flatMap((c) => DATES.map((d) => ({
  court_id: c.id, operating_date: d,
  period_start: new Date(`${d}T06:00:00+08:00`).toISOString(), period_end: new Date(`${d}T22:00:00+08:00`).toISOString(),
  booking_start: DATES[0], booking_end: '2027-01-21',
})))

const settings = (over: Partial<VenueSettings> = {}) => ({
  venue_id: 'v1', name: NAME, currency: 'PHP', timezone: 'Asia/Manila', slot_minutes: 60, booking_window_days: 30,
  address: ADDRESS, maps_url: MAPS, banner_path: null, banner_alt: null, logo_path: null, online_payments_enabled: true, ...over,
}) as VenueSettings

function renderPage(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><VenuePage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

const h1 = () => screen.findByRole('heading', { level: 1, name: NAME })
const grid = () => screen.findByRole('region', { name: 'Court times' })
const bookSection = (container: HTMLElement) => container.querySelector('section#book') as HTMLElement
const isBefore = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const openers = () => screen.queryAllByRole('button', { name: /^View full screen: / })

/** What was scrolled into view: 'book' for anything inside section#book, else the element's id. */
let scrolled: string[] = []
const originalScrollIntoView = Element.prototype.scrollIntoView

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00+08:00'))
  scrolled = []
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.closest('#book') ? 'book' : this.id) }
  vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue(settings())
  vi.mocked(fetchCourts).mockReset().mockResolvedValue(COURTS)
  vi.mocked(fetchPublicSchedule).mockReset().mockResolvedValue(SCHEDULE)
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(0)
  vi.mocked(fetchAvailability).mockReset().mockResolvedValue(COURTS.map((c) => ({
    court_id: c.id, slot_start: new Date('2026-12-22T11:00:00+08:00').toISOString(), slot_end: new Date('2026-12-22T12:00:00+08:00').toISOString(),
    price: 400, status: 'free', booker_first_name: null, open_play_session_id: null, block_key: null,
  })))
  vi.mocked(fetchAmenities).mockReset().mockResolvedValue([{ id: 'w', builtin_key: 'wifi', custom_name: null, created_at: '2026-01-01' }])
  vi.mocked(fetchInfoSections).mockReset().mockResolvedValue([{ id: 's1', title: 'Parking', body: 'Free parking.', sort_order: 0 }])
})
afterEach(() => {
  vi.useRealTimers()
  Element.prototype.scrollIntoView = originalScrollIntoView
})

describe('one venue page (T57.3): routes and order', () => {
  it('the router renders VenuePage for both / and /book', () => {
    const children = router.routes[0].children ?? []
    for (const path of ['/', '/book']) {
      const route = children.find((r) => r.path === path) as { element?: { type?: unknown } } | undefined
      expect(route?.element?.type, path).toBe(VenuePage)
    }
  })

  it('h1 is the venue name alone, then address, open line, amenities, "Book a court" and Good to know', async () => {
    const { container } = renderPage()
    const name = await h1()
    expect(name).toHaveTextContent(/^Claudex Courts$/)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const address = await screen.findByRole('link', { name: /123 Rizal Ave, Makati City/ })
    expect(address).toHaveAttribute('href', MAPS)
    const open = await screen.findByText('Open now until 10 PM')
    const amenities = await screen.findByRole('region', { name: 'Amenities' })
    expect(within(amenities).getByRole('listitem')).toHaveTextContent('Wi-Fi')
    const book = screen.getByRole('heading', { level: 2, name: 'Book a court' })
    expect(bookSection(container)).toContainElement(book)
    const good = await screen.findByRole('heading', { level: 2, name: 'Good to know' })
    for (const [a, b] of [[name, address], [address, open], [open, amenities], [amenities, book], [book, good]]) {
      expect(isBefore(a, b), `${a.textContent} before ${b.textContent}`).toBe(true)
    }
  })

  it('the booking part is inside section#book: date strip, sport picker and slot grid', async () => {
    const { container } = renderPage()
    const region = await grid()
    const book = bookSection(container)
    expect(book).toContainElement(region)
    expect(book).toContainElement(screen.getByRole('group', { name: 'Date' }))
    expect(book).toContainElement(screen.getByRole('group', { name: 'Sport' }))
  })

  it('gone: "Book now", the sport cards, the hero shapes, the quick facts and "About the … courts"', async () => {
    const { container } = renderPage()
    await grid()
    await h1()
    expect(screen.queryByRole('link', { name: 'Book now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Our courts' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Book .+ courts$/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Quick facts' })).not.toBeInTheDocument()
    expect(screen.queryByText(/About the .* courts/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Location' })).not.toBeInTheDocument()
    expect(container.querySelector('.hero-shapes, .sport-card, details.court-info')).toBeNull()
  })

  it('/book opens scrolled to the booking part', async () => {
    renderPage('/book')
    await grid()
    await waitFor(() => expect(scrolled).toContain('book'))
  })

  it('/ opens at the top', async () => {
    renderPage('/')
    await grid()
    await screen.findByRole('heading', { level: 2, name: 'Good to know' })
    expect(scrolled).not.toContain('book')
  })

  it('in-app navigation: following a link to /book scrolls to the booking part, and again on a second press', async () => {
    const user = userEvent.setup()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Link to="/book">Header book link</Link>
          {/* As in the router: both paths render the same page, which stays mounted between them. */}
          <Routes>
            {['/', '/book'].map((path) => <Route key={path} path={path} element={<VenuePage />} />)}
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await grid()
    expect(scrolled).not.toContain('book')
    await user.click(screen.getByRole('link', { name: 'Header book link' }))
    await waitFor(() => expect(scrolled).toContain('book'))
    scrolled = []
    await user.click(screen.getByRole('link', { name: 'Header book link' }))
    await waitFor(() => expect(scrolled).toContain('book'))
  })

  it('choosing a sport or a day on /book does not scroll back to the booking part', async () => {
    const user = userEvent.setup()
    renderPage('/book')
    await grid()
    await waitFor(() => expect(scrolled).toContain('book'))
    scrolled = []
    const tennis = within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name: /^Tennis/ })
    await user.click(tennis)
    await waitFor(() => expect(tennis).toHaveAttribute('aria-pressed', 'true'))
    await grid()
    await user.click(screen.getByRole('button', { name: 'Next day' }))
    await grid()
    expect(scrolled).not.toContain('book')
  })

  it('/#info-<id> opens that section and scrolls to it, not to the booking part', async () => {
    renderPage('/#info-s1')
    await grid()
    const panel = (await screen.findByText('Parking')).closest('details') as HTMLDetailsElement
    expect(panel).toHaveAttribute('id', 'info-s1')
    expect(panel).toHaveAttribute('open')
    await waitFor(() => expect(scrolled).toContain('info-s1'))
    expect(scrolled).not.toContain('book')
  })

  it('/book?sport=tennis opens with Tennis pressed', async () => {
    renderPage('/book?sport=tennis')
    const group = await screen.findByRole('group', { name: 'Sport' })
    expect(within(group).getByRole('button', { name: /^Tennis/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: /^Badminton/ })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('one venue page (T57.3): the header parts', () => {
  it('no address and no amenities: the name and the booking still show, with nothing in their place', async () => {
    vi.mocked(fetchVenueSettings).mockResolvedValue(settings({ address: '', maps_url: '' }))
    vi.mocked(fetchAmenities).mockResolvedValue([])
    renderPage()
    await h1()
    await grid()
    await screen.findByText('Open now until 10 PM')
    expect(screen.queryByText(/Rizal/)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Amenities' })).not.toBeInTheDocument()
  })

  it('outside opening hours the line says when it opens', async () => {
    vi.setSystemTime(new Date('2026-12-22T23:00:00+08:00'))
    renderPage()
    expect(await screen.findByText('Closed now. Opens tomorrow at 6 AM')).toBeInTheDocument()
    expect(screen.queryByText(/^Open now/)).not.toBeInTheDocument()
  })

  it('no photos: the page starts with the name', async () => {
    const { container } = renderPage()
    await h1()
    await grid()
    expect(openers()).toHaveLength(0)
    expect(screen.queryByRole('button', { name: /^See all/ })).not.toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('a banner and no court photos: the banner alone, above the name', async () => {
    vi.mocked(fetchVenueSettings).mockResolvedValue(settings(BANNER))
    renderPage()
    const banner = await screen.findByRole('button', { name: 'View full screen: Claudex Courts banner' })
    expect(openers()).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^See all/ })).not.toBeInTheDocument()
    expect(isBefore(banner, await h1())).toBe(true)
  })

  it('no banner and one court photo: that photo, above the name', async () => {
    vi.mocked(fetchCourts).mockResolvedValue([court('A', 'Badminton 1', 'badminton', 1)])
    renderPage()
    const photo = await screen.findByRole('button', { name: 'View full screen: Photo of Badminton 1' })
    expect(openers()).toHaveLength(1)
    expect(isBefore(photo, await h1())).toBe(true)
  })

  it('many photos: the banner then each court cover, five shown, and the viewer names the venue and the court', async () => {
    const user = userEvent.setup()
    vi.mocked(fetchVenueSettings).mockResolvedValue(settings(BANNER))
    vi.mocked(fetchCourts).mockResolvedValue([
      court('A', 'Badminton 1', 'badminton', 3), court('B', 'Badminton 2', 'badminton', 2), court('C', 'Tennis Court', 'tennis', 1),
    ])
    renderPage()
    await screen.findByRole('button', { name: 'See all 7 photos' })
    await waitFor(() => expect(openers()).toHaveLength(5))
    const buttons = openers()
    ;[
      'Claudex Courts banner', 'Photo 1 of 3 of Badminton 1', 'Photo 1 of 2 of Badminton 2', 'Photo of Tennis Court', 'Photo 2 of 3 of Badminton 1',
    ].forEach((alt, i) => expect(buttons[i]).toHaveAccessibleName(`View full screen: ${alt}`))
    await user.click(screen.getByRole('button', { name: 'View full screen: Photo of Tennis Court' }))
    const viewer = screen.getByRole('dialog', { name: 'Photos of Claudex Courts' })
    expect(within(viewer).getByRole('img', { name: 'Photo of Tennis Court' })).toBeInTheDocument()
    expect(within(viewer).getByText('Tennis Court')).toBeInTheDocument()
    expect(within(viewer).getByText('4 of 7')).toBeInTheDocument()
  })
})

describe('one venue page (T57.3): the payment sentence', () => {
  it.each([[true, ON, OFF], [false, OFF, ON]])('online payments %s: the lead of "Book a court"', async (enabled, shown, hidden) => {
    vi.mocked(fetchVenueSettings).mockResolvedValue(settings({ online_payments_enabled: enabled }))
    const { container } = renderPage()
    const lead = await screen.findByText(shown)
    expect(bookSection(container)).toContainElement(lead)
    expect(screen.queryByText(hidden)).not.toBeInTheDocument()
  })
})

describe('one venue page (T57.3): Good to know and the opening hours', () => {
  const panel = async () => (await screen.findByText('Opening hours')).closest('details') as HTMLDetailsElement

  it('"Opening hours" is the first panel, with the weekly summary, before the venue’s own sections', async () => {
    const user = userEvent.setup()
    renderPage()
    const hours = await panel()
    const section = await screen.findByText('Parking')
    expect(isBefore(hours, section.closest('details')!)).toBe(true)
    await user.click(screen.getByText('Opening hours'))
    const list = await within(hours).findByRole('list', { name: 'Upcoming court hours' })
    expect(within(list).getAllByRole('listitem').map((i) => i.textContent?.trim())).toEqual(['Open daily, 6 AM – 10 PM'])
  })

  it('shows Good to know with the hours even when the venue has no sections', async () => {
    vi.mocked(fetchInfoSections).mockResolvedValue([])
    renderPage()
    expect(await screen.findByRole('heading', { level: 2, name: 'Good to know' })).toBeInTheDocument()
    expect(await panel()).not.toBeNull()
  })

  it('shows the hours even when the venue’s sections fail to load', async () => {
    vi.mocked(fetchInfoSections).mockRejectedValue(new Error('boom'))
    renderPage()
    expect(await panel()).not.toBeNull()
  })

  it('pending schedule: "Loading court hours…" inside the panel, and no open line', async () => {
    vi.mocked(fetchPublicSchedule).mockReturnValue(new Promise(() => {}))
    renderPage()
    const hours = await panel()
    expect(await within(hours).findByText('Loading court hours…')).toBeInTheDocument()
    expect(screen.queryByText(/^(Open|Closed) now/)).not.toBeInTheDocument()
  })

  it('empty schedule: "No upcoming court hours." inside the panel', async () => {
    vi.mocked(fetchPublicSchedule).mockResolvedValue([])
    renderPage()
    const hours = await panel()
    expect(await within(hours).findByText('No upcoming court hours.')).toBeInTheDocument()
    expect(within(hours).queryByRole('list', { name: 'Upcoming court hours' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^(Open|Closed) now/)).not.toBeInTheDocument()
  })

  it('failed schedule: the error with a retry inside the panel', async () => {
    const user = userEvent.setup()
    vi.mocked(fetchPublicSchedule).mockRejectedValue(new Error('boom'))
    renderPage()
    const hours = await panel()
    await user.click(screen.getByText('Opening hours'))
    expect(await within(hours).findByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('one venue page (T57.3): the courts states still hold', () => {
  it('no active courts', async () => {
    vi.mocked(fetchCourts).mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No courts are open for booking right now.')).toBeInTheDocument()
    expect(await h1()).toBeInTheDocument()
  })

  it('courts fail to load: the error with a retry, and the name still shows', async () => {
    vi.mocked(fetchCourts).mockRejectedValue(new Error('boom'))
    renderPage()
    const book = await screen.findByRole('heading', { level: 2, name: 'Book a court' })
    expect(await within(book.closest('section#book') as HTMLElement).findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(await h1()).toBeInTheDocument()
  })
})
