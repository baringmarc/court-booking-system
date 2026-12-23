// T57.3, the builder's edge cases: what counts as arriving on the venue page. A link does, also one to the URL already
// open; choosing a day or a sport (which replaces the URL) never does, so it never moves the page.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useSearchParams } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { VenuePage } from './VenuePage'

vi.mock('../features/booking/BookPage', () => ({
  BookPage: function FakeBookPage() {
    const [, setParams] = useSearchParams()
    // T57.5: BookPage renders section#book (it puts its own parts around it), so the stand-in does too.
    return (
      <section id="book">
        <button type="button" onClick={() => setParams({ date: '2026-12-24' }, { replace: true })}>Pick a day</button>
      </section>
    )
  },
}))
vi.mock('../features/catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchVenueSettings: () => new Promise(() => {}),
  fetchCourts: () => new Promise(() => {}),
  fetchPublicSchedule: () => new Promise(() => {}),
}))
vi.mock('../features/venue/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchInfoSections: () => new Promise(() => {}),
  fetchAmenities: () => new Promise(() => {}),
}))

const intoView = vi.fn<(id: string) => void>()
const toTop = vi.fn()
const originalScrollIntoView = Element.prototype.scrollIntoView

beforeEach(() => {
  intoView.mockReset()
  toTop.mockReset()
  Element.prototype.scrollIntoView = function (this: Element) { intoView(this.id) }
  vi.stubGlobal('scrollTo', toTop)
})
afterEach(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView
  vi.unstubAllGlobals()
})

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Link to="/">Venue name</Link>
        <VenuePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}
const pickDay = () => screen.getByRole('button', { name: 'Pick a day' })
/** Longer than the hook's own delayed scroll. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 200))

it('/: choosing a day does not move the page', async () => {
  const user = renderAt('/')
  await user.click(pickDay())
  await settled()
  expect(toTop).not.toHaveBeenCalled()
  expect(intoView).not.toHaveBeenCalled()
})

it('/book#info-…: choosing a day drops the hash, and does not move the page', async () => {
  const user = renderAt('/book#info-s1')
  await settled()
  intoView.mockReset()
  await user.click(pickDay())
  await settled()
  expect(intoView).not.toHaveBeenCalled()
})

it('the link home goes to the top on every press, and choosing a day afterwards does not', async () => {
  const user = renderAt('/book')
  await waitFor(() => expect(intoView).toHaveBeenCalledWith('book'))
  await user.click(screen.getByRole('link', { name: 'Venue name' }))
  await waitFor(() => expect(toTop).toHaveBeenCalledTimes(1))
  await user.click(screen.getByRole('link', { name: 'Venue name' }))
  await waitFor(() => expect(toTop).toHaveBeenCalledTimes(2))
  await user.click(pickDay())
  await settled()
  expect(toTop).toHaveBeenCalledTimes(2)
})
