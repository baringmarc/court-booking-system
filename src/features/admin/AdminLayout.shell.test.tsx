// T42.8: the owner manual link in the Account panel, the bell without a number at 0, the compact QR card.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authState } from '../../test/authState'
import { AuthContext } from '../auth/AuthContext'
import { VenueContext } from '../venue/VenueContext'
import { subscribeToBookingChanges } from './api'
import type { BookingChange } from './bookingAlerts'
import { AdminLayout } from './AdminLayout'

vi.mock('../auth/api', () => ({ fetchMemberVenues: vi.fn().mockResolvedValue([]) }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), subscribeToBookingChanges: vi.fn() }))
vi.mock('../catalog/hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useVenueSettings: () => ({ data: { name: 'Claudex Courts', logo_path: null } }),
}))

const MANUAL = 'Download owner manual (PDF)'
let onChange: (c: BookingChange) => void
const proof = (id: string): BookingChange => ({ booking_id: id, status: 'payment_submitted', old_status: 'pending_payment', source: 'online' })

function mount(path = '/admin') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VenueContext.Provider value={{ id: 'venue-a', slug: 'a-venue', status: 'active' }}><AuthContext.Provider value={authState('admin')}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<h1>Dashboard page</h1>} />
              <Route path="bookings" element={<h1>Bookings page</h1>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider></VenueContext.Provider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.mocked(subscribeToBookingChanges).mockReset().mockImplementation((handlers: { onChange: (c: BookingChange) => void }) => { onChange = handlers.onChange; return () => {} })
})

describe('owner manual in Account (T42.8)', () => {
  it.each([['/admin'], ['/admin/bookings']])('on %s: absent until Account is opened, then a download link in the panel', async (path) => {
    mount(path)
    expect(screen.queryByRole('link', { name: MANUAL })).not.toBeInTheDocument()
    const account = screen.getByRole('button', { name: 'Account' })
    expect(account).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(account)
    const panel = document.getElementById('admin-account-actions') as HTMLElement
    const link = within(panel).getByRole('link', { name: MANUAL })
    expect(link).toHaveAttribute('href', '/guides/venue-owner-manual.pdf')
    expect(link).toHaveAttribute('download')
    expect(within(panel).getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })

  it('closes with Account again and the link goes away', async () => {
    mount()
    const account = screen.getByRole('button', { name: 'Account' })
    await userEvent.click(account)
    await userEvent.click(account)
    expect(screen.queryByRole('link', { name: MANUAL })).not.toBeInTheDocument()
  })
})

describe('booking alerts bell (T42.8)', () => {
  it('at 0 it is only the icon: no number, the name is exactly "Booking alerts"', () => {
    mount()
    const bell = screen.getByRole('link', { name: 'Booking alerts' })
    expect(bell).toHaveAttribute('href', '/admin/bookings')
    expect(bell.textContent?.trim()).toBe('')
    expect(screen.queryByRole('link', { name: /Booking alerts, \d+ new/ })).not.toBeInTheDocument()
  })

  it('at 3 it shows the number and is named "Booking alerts, 3 new"', () => {
    mount()
    act(() => { onChange(proof('b1')); onChange(proof('b2')); onChange(proof('b3')) })
    const bell = screen.getByRole('link', { name: 'Booking alerts, 3 new' })
    expect(bell).toHaveTextContent('3')
    expect(screen.queryByRole('link', { name: 'Booking alerts' })).not.toBeInTheDocument()
  })

  it('at 1 it shows 1; opening Bookings clears it back to the plain bell', async () => {
    mount()
    act(() => onChange(proof('b1')))
    const bell = screen.getByRole('link', { name: 'Booking alerts, 1 new' })
    expect(bell).toHaveTextContent('1')
    await userEvent.click(bell)
    expect(await screen.findByRole('heading', { name: 'Bookings page' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Booking alerts' }).textContent?.trim()).toBe('')
  })
})

describe('QR card button (T42.8)', () => {
  it('the sidebar card reads "Download QR code" (not Save) beside the note, with a small code', async () => {
    mount()
    const aside = document.querySelector('aside.admin-sidebar') as HTMLElement
    expect(within(aside).getByRole('button', { name: 'Download QR code' })).toBeInTheDocument()
    expect(within(aside).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(within(aside).getByText('Share your booking site')).toBeInTheDocument()
    const code = aside.querySelector('.booking-qr img, .booking-qr-placeholder') as HTMLElement | null
    const size = Number(code?.getAttribute('width') ?? code?.style.width.replace('px', ''))
    expect(size).toBeGreaterThan(0)
    expect(size).toBeLessThan(160)
  })

  it('the collapsed dialog and the phone drawer use the same label', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Share your booking site' }))
    const dialog = screen.getByRole('dialog', { name: 'Share your booking site' })
    expect(within(dialog).getByRole('button', { name: 'Download QR code' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('the drawer card reads "Download QR code"', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    const drawer = screen.getByRole('dialog')
    expect(drawer).toHaveClass('admin-drawer')
    expect(within(drawer).getByRole('button', { name: 'Download QR code' })).toBeInTheDocument()
    expect(within(drawer).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })
})
