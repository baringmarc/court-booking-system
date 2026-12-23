// T57.5: "Next free today" in the sport buttons and the open play band on the booking page. The api and catalog functions are mocked; hooks,
// React Query and the router are real. The clock is faked: Tuesday 2026-12-22 in Manila, 2:30 PM unless a test moves it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../lib/time'
import {
  fetchCourts, fetchPublicSchedule, fetchVenueSettings, type CourtWithPhotos, type PublicSchedulePeriod, type VenueSettings,
} from '../catalog/api'
import { fetchUpcomingOpenPlay, type OpenPlaySession } from '../openPlay/api'
import { fetchAvailability, fetchPlatformFee, type Slot } from './api'
import { BookPage } from './BookPage'

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchCourts: vi.fn(), fetchPublicSchedule: vi.fn(), fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchAvailability: vi.fn(), fetchPlatformFee: vi.fn(), fetchFreeSlotCounts: vi.fn(async () => []),
}))
vi.mock('../openPlay/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchUpcomingOpenPlay: vi.fn(),
}))

const TODAY = '2026-12-22'
const TOMORROW = '2026-12-23'
const mk = (id: string, name: string, sport: string, rate: number) =>
  ({ id, name, sport, description: '', default_hourly_rate: rate, is_active: true, court_photos: [] }) as unknown as CourtWithPhotos
const COURTS = [mk('A', 'Badminton 1', 'badminton', 350), mk('B', 'Badminton 2', 'badminton', 350), mk('C', 'Pickleball 1', 'pickleball', 400)]

const HOUR = 3_600_000
const at = (date: string, hour: number) => new Date(Date.parse(`${date}T00:00:00+08:00`) + hour * HOUR).toISOString()

/** Each court is open from `open` to `close`; an hour past 24 is after midnight. */
let open = 6
let close = 22
/** Today's free hours per court; every other hour today is booked. Other days are all free. */
let free: Record<string, number[]> = {}
let prices: Record<string, number> = {}

function schedule(): PublicSchedulePeriod[] {
  return COURTS.flatMap((c) => Array.from({ length: 31 }, (_, i) => addDays(TODAY, i)).map((date) => ({
    court_id: c.id, operating_date: date, period_start: at(date, open), period_end: at(date, close),
    booking_start: TODAY, booking_end: addDays(TODAY, 30),
  })))
}

function slotsOn(date: string): Slot[] {
  return COURTS.flatMap((c) => Array.from({ length: close - open }, (_, i): Slot => {
    const hour = open + i
    return {
      court_id: c.id, slot_start: at(date, hour), slot_end: at(date, hour + 1),
      price: prices[`${c.id}@${hour}`] ?? (c.sport === 'pickleball' ? 400 : 350),
      status: date !== TODAY || free[c.id]?.includes(hour) ? 'free' : 'booked',
      booker_first_name: null, open_play_session_id: null, block_key: null,
    }
  }))
}

const session = (over: Partial<OpenPlaySession> = {}): OpenPlaySession => ({
  id: 'S1', title: 'Saturday open play', details: 'Bring your own paddle.', links: [],
  starts_at: at('2026-12-26', 18), ends_at: at('2026-12-26', 21), court_ids: ['A', 'B'], ...over,
})

function Probe() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p data-testid="where">{location.pathname + location.search}</p>
      <button type="button" onClick={() => navigate(-1)}>Browser back</button>
    </>
  )
}

function renderPage(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/start', `/book${search}`]} initialIndex={1}>
        <Probe />
        <Routes>
          <Route path="/book" element={<BookPage />} />
          <Route path="/start" element={<p>Start page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...view, client, user: userEvent.setup() }
}

const grid = () => screen.findByRole('region', { name: 'Court times' })
const sportButton = (name: RegExp) => within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name })
/** A sport button's "Next free today" span, or null when it has none. */
const line = (sport: string) => sportButton(new RegExp(`^${sport}`)).querySelector<HTMLElement>('.sport-option-next')
const findLine = async (sport: string) => {
  await screen.findByRole('group', { name: 'Sport' })
  await waitFor(() => expect(line(sport)?.textContent).toContain('Next free today'))
}
const isBefore = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
/** Lets settled queries reach the page. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at(TODAY, 14.5)))
  open = 6
  close = 22
  free = { A: [14, 16, 18, 20], B: [15, 16], C: [15, 17] }
  prices = {}
  vi.mocked(fetchVenueSettings).mockReset()
    .mockResolvedValue({ timezone: 'Asia/Manila', currency: 'PHP', booking_window_days: 30 } as VenueSettings)
  vi.mocked(fetchCourts).mockReset().mockResolvedValue(COURTS)
  vi.mocked(fetchPublicSchedule).mockReset().mockImplementation(async () => schedule())
  vi.mocked(fetchPlatformFee).mockReset().mockResolvedValue(0)
  vi.mocked(fetchAvailability).mockReset().mockImplementation(async (date: string) => slotsOn(date))
  vi.mocked(fetchUpcomingOpenPlay).mockReset().mockResolvedValue([])
})
afterEach(() => {
  vi.useRealTimers()
})

describe('BookPage "Next free today" in the sport buttons (T57.5)', () => {
  beforeEach(() => {
    free = { A: [14, 16, 18, 20], B: [15, 16], C: [17, 19] }
  })

  it('each sport says its own soonest time, as a third line of its button; nothing else is added', async () => {
    renderPage()
    await grid()
    await findLine('Badminton')
    expect(line('Badminton')).toHaveTextContent(/^Next free today: 3 PM$/) // Badminton 2, past the started 2 PM
    expect(line('Pickleball')).toHaveTextContent(/^Next free today: 5 PM$/)
    expect(sportButton(/^Badminton/)).toHaveAccessibleName('Badminton 2 courts, from ₱350 Next free today: 3 PM')
    expect(sportButton(/^Pickleball/)).toHaveAccessibleName('Pickleball 1 court, from ₱400 Next free today: 5 PM')
    expect(line('Badminton')).not.toHaveAttribute('aria-hidden')
    expect(screen.queryByRole('region', { name: 'Next free today' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Next free today' })).not.toBeInTheDocument()
    expect(screen.getAllByText(/Next free today/)).toHaveLength(2)
  })

  it('goes by today while another day and sport are on screen', async () => {
    renderPage(`?date=${TOMORROW}&sport=pickleball`)
    await grid()
    await findLine('Pickleball')
    expect(line('Badminton')).toHaveTextContent('Next free today: 3 PM')
    expect(line('Pickleball')).toHaveTextContent('Next free today: 5 PM')
    expect(fetchAvailability).toHaveBeenCalledWith(TODAY)
  })

  it('a sport with nothing free today has no line, the others keep theirs', async () => {
    free = { A: [16] }
    renderPage()
    await findLine('Badminton')
    expect(line('Badminton')).toHaveTextContent('Next free today: 4 PM')
    expect(line('Pickleball')).toBeNull()
    expect(sportButton(/^Pickleball/)).toHaveAccessibleName('Pickleball 1 court, from ₱400')
  })

  /** Today's read waits until the test settles it; other days answer at once. */
  function holdToday() {
    let resolve: () => void = () => {}
    let reject: () => void = () => {}
    const held = new Promise<Slot[]>((ok, fail) => {
      resolve = () => ok(slotsOn(TODAY))
      reject = () => fail(new Error('boom'))
    })
    vi.mocked(fetchAvailability).mockImplementation((date: string) => (date === TODAY ? held : Promise.resolve(slotsOn(date))))
    return { resolve: () => act(async () => resolve()), reject: () => act(async () => reject()) }
  }

  const expectSpaceKept = () => {
    for (const [sport, label] of [['Badminton', 'Badminton 2 courts, from ₱350'], ['Pickleball', 'Pickleball 1 court, from ₱400']]) {
      expect(line(sport), sport).not.toBeNull()
      expect(line(sport), sport).toBeEmptyDOMElement()
      expect(line(sport), sport).toHaveAttribute('aria-hidden', 'true')
      expect(sportButton(new RegExp(`^${sport}`))).toHaveAccessibleName(label)
    }
  }

  it('while today is loading the line’s space is kept with no text, then it fills in', async () => {
    const today = holdToday()
    renderPage(`?date=${TOMORROW}`)
    await grid()
    expectSpaceKept()
    expect(screen.queryByText(/Next free today/)).not.toBeInTheDocument()
    await today.resolve()
    await flush()
    expect(line('Badminton')).toHaveTextContent('Next free today: 3 PM')
    expect(line('Badminton')).not.toHaveAttribute('aria-hidden')
    expect(line('Pickleball')).toHaveTextContent('Next free today: 5 PM')
  })

  it('nothing free in any sport: no line and no space', async () => {
    free = {}
    const today = holdToday()
    renderPage(`?date=${TOMORROW}`)
    await grid()
    expectSpaceKept()
    await today.resolve()
    await flush()
    expect(line('Badminton')).toBeNull()
    expect(line('Pickleball')).toBeNull()
    expect(screen.queryByText(/Next free today/)).not.toBeInTheDocument()
  })

  it('today’s first read fails: no line, no space and no message', async () => {
    const today = holdToday()
    renderPage(`?date=${TOMORROW}`)
    await grid()
    expectSpaceKept()
    await today.reject()
    await flush()
    expect(line('Badminton')).toBeNull()
    expect(line('Pickleball')).toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('after a failed first read, the next read keeps no space while it loads, and the lines show when it succeeds', async () => {
    const first = holdToday()
    const { client } = renderPage(`?date=${TOMORROW}`)
    await grid()
    await first.reject()
    await flush()
    expect(line('Badminton')).toBeNull()

    const second = holdToday()
    vi.mocked(fetchAvailability).mockClear()
    await act(async () => {
      void client.refetchQueries()
    })
    await flush()
    expect(fetchAvailability).toHaveBeenCalledWith(TODAY) // under way, held
    expect(line('Badminton')).toBeNull()
    expect(line('Pickleball')).toBeNull()

    await second.resolve()
    await flush()
    expect(line('Badminton')).toHaveTextContent('Next free today: 3 PM')
    expect(line('Pickleball')).toHaveTextContent('Next free today: 5 PM')
  })

  it('a start that passes while the page is open drops off without new data', async () => {
    free = { A: [], B: [15, 16], C: [15] }
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date(Date.parse(at(TODAY, 15)) - 20_000))
    renderPage()
    await findLine('Badminton')
    expect(line('Badminton')).toHaveTextContent('Next free today: 3 PM')
    expect(line('Pickleball')).toHaveTextContent('Next free today: 3 PM')
    vi.mocked(fetchAvailability).mockImplementation(() => new Promise(() => {}))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(line('Badminton')).toHaveTextContent('Next free today: 4 PM')
    expect(line('Pickleball')).toBeNull()
  })

  // 6 AM to 2 AM: 1 AM on the 23rd still belongs to the 22nd.
  it('a start after midnight reads "(next day)"', async () => {
    close = 26
    free = { A: [25] }
    vi.setSystemTime(new Date(at(TODAY, 23.5)))
    renderPage()
    await findLine('Badminton')
    expect(line('Badminton')).toHaveTextContent(/^Next free today: 1 AM \(next day\)$/)
  })

  it('early morning, before the day turns over: still the previous operating day’s slots', async () => {
    close = 26
    free = { C: [25] }
    vi.setSystemTime(new Date(at(TODAY, 24.5))) // 12:30 AM on the 23rd
    renderPage()
    await findLine('Pickleball')
    expect(line('Pickleball')).toHaveTextContent('Next free today: 1 AM (next day)')
    expect(line('Badminton')).toBeNull()
    expect(fetchAvailability).toHaveBeenCalledWith(TODAY)
  })

  it('a tap on a sport button only chooses the sport: nothing is picked and the day stays', async () => {
    const { user } = renderPage(`?date=${TOMORROW}`)
    await grid()
    await findLine('Pickleball')
    await user.click(sportButton(/^Pickleball/))
    expect(sportButton(/^Pickleball/)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('where')).toHaveTextContent(`date=${TOMORROW}`)
    expect(screen.getByTestId('where')).toHaveTextContent('sport=pickleball')
    expect(screen.queryByRole('region', { name: 'Your selection' })).not.toBeInTheDocument()
  })

  it('one sport: no sport buttons, so no line anywhere', async () => {
    vi.mocked(fetchCourts).mockResolvedValue(COURTS.slice(0, 2))
    renderPage()
    await grid()
    await flush()
    expect(screen.queryByRole('group', { name: 'Sport' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Next free today/)).not.toBeInTheDocument()
    expect(document.querySelector('.sport-option-next')).toBeNull()
  })
})

describe('BookPage after a failed refresh (T57.5)', () => {
  // The read that succeeded keeps its data in the cache: neither part may go on showing it.
  const refresh = async (client: QueryClient) => {
    await act(() => client.refetchQueries())
    await flush()
  }
  const failToday = () => vi.mocked(fetchAvailability).mockImplementation(async (date: string) => {
    if (date === TODAY) throw new Error('boom')
    return slotsOn(date)
  })
  const restore = () => vi.mocked(fetchAvailability).mockImplementation(async (date: string) => slotsOn(date))

  it.each([
    ['today', ''],
    ['another day', `?date=${TOMORROW}`],
  ])('the "Next free today" lines go away with %s on screen, and come back on the next good read', async (_, search) => {
    const { client } = renderPage(search)
    await grid()
    await findLine('Badminton')
    expect(screen.getAllByText(/Next free today/)).toHaveLength(2)

    failToday()
    await refresh(client)
    expect(line('Badminton')).toBeNull()
    expect(line('Pickleball')).toBeNull()

    restore()
    await refresh(client)
    expect(screen.getAllByText(/Next free today/)).toHaveLength(2)
  })

  it('the open play band goes away, and comes back on the next good read', async () => {
    vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([session()])
    const { client } = renderPage()
    await grid()
    expect(await screen.findByRole('region', { name: 'Saturday open play' })).toBeInTheDocument()

    vi.mocked(fetchUpcomingOpenPlay).mockRejectedValue(new Error('boom'))
    await refresh(client)
    expect(screen.queryByRole('region', { name: 'Saturday open play' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'See details' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([session()])
    await refresh(client)
    expect(screen.getByRole('region', { name: 'Saturday open play' })).toBeInTheDocument()
  })
})

describe('BookPage open play band (T57.5)', () => {
  const band = () => screen.findByRole('region', { name: 'Saturday open play' })

  it('shows the next session after the booking part, whatever day and sport are on screen', async () => {
    vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([session()])
    renderPage(`?date=${TOMORROW}&sport=pickleball`)
    const times = await grid()
    const region = await band()
    expect(region).toHaveTextContent('Sat, Dec 26 · 6 PM – 9 PM · Badminton 1 and Badminton 2')
    expect(isBefore(times, region)).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('"See details" opens that session’s dialog, and Close returns focus to the button', async () => {
    vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([session()])
    const { user } = renderPage()
    const button = within(await band()).getByRole('button', { name: 'See details' })
    await user.click(button)
    const dialog = await screen.findByRole('dialog', { name: 'Saturday open play' })
    expect(within(dialog).getByText('Bring your own paddle.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  it('several sessions: only the soonest', async () => {
    vi.mocked(fetchUpcomingOpenPlay).mockResolvedValue([
      session(), session({ id: 'S2', title: 'Sunday open play', starts_at: at('2026-12-27', 18), ends_at: at('2026-12-27', 21) }),
    ])
    renderPage()
    await band()
    expect(screen.getAllByRole('button', { name: 'See details' })).toHaveLength(1)
    expect(screen.queryByText('Sunday open play')).not.toBeInTheDocument()
  })

  it.each([
    ['no sessions', () => Promise.resolve<OpenPlaySession[]>([])],
    ['loading', () => new Promise<OpenPlaySession[]>(() => {})],
    ['a failed read', () => Promise.reject<OpenPlaySession[]>(new Error('boom'))],
  ])('%s: no band and no message', async (_, answer) => {
    vi.mocked(fetchUpcomingOpenPlay).mockImplementation(answer)
    renderPage()
    await grid()
    // The band needs the sessions even when the day on screen has no open play slot.
    await waitFor(() => expect(fetchUpcomingOpenPlay).toHaveBeenCalled())
    await flush()
    expect(screen.queryByRole('button', { name: 'See details' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})
