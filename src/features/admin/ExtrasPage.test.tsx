import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import baseUserEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tables } from '../../lib/database.types'
import { ApiError } from '../../lib/queryClient'
import { menuMove } from '../../test/reorder'
import { fetchCourts, fetchVenueSettings, type CourtWithPhotos, type VenueSettings } from '../catalog/api'
import { deleteVenueExtra, fetchVenueExtras, reorderVenueExtras, saveVenueExtra } from './api'
import { ExtrasPage } from './ExtrasPage'

// No per-action macrotask delay (H12).
const userEvent = baseUserEvent.setup({ delay: null })

vi.mock('../catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchCourts: vi.fn(),
  fetchVenueSettings: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchVenueExtras: vi.fn(),
  saveVenueExtra: vi.fn(),
  deleteVenueExtra: vi.fn(),
  reorderVenueExtras: vi.fn(),
}))

const court = (id: string, sport: string) => ({ id, name: `Court ${id}`, sport, is_active: true, court_photos: [] }) as unknown as CourtWithPhotos
const extra = (over: Partial<Tables<'venue_extras'>> & Pick<Tables<'venue_extras'>, 'id' | 'name'>): Tables<'venue_extras'> => ({
  venue_id: 'V1', price: 150, price_unit: 'per_hour', stock: null, sports: null, active: true, sort_order: 0,
  created_at: '2030-01-01T00:00:00.000Z', ...over,
})
const paddle = extra({ id: 'X1', name: 'Paddle', price: 150, price_unit: 'per_hour', stock: 4, sort_order: 0 })
const trainer = extra({ id: 'X2', name: 'Trainer', price: 500.5, price_unit: 'per_booking', stock: 1, sort_order: 1, active: false })
const balls = extra({ id: 'X3', name: 'Balls', price: 20, price_unit: 'per_booking', sort_order: 2 })

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><ExtrasPage /></QueryClientProvider>)
}

describe('ExtrasPage', () => {
  beforeEach(() => {
    vi.mocked(fetchCourts).mockReset().mockResolvedValue([court('A', 'badminton'), court('B', 'tennis'), court('C', 'tennis')])
    vi.mocked(fetchVenueSettings).mockReset().mockResolvedValue({
      currency: 'PHP', timezone: 'Asia/Manila', sport_order: ['tennis', 'badminton', 'pickleball', 'basketball'],
    } as unknown as VenueSettings)
    vi.mocked(fetchVenueExtras).mockReset().mockResolvedValue([paddle, trainer, balls])
    vi.mocked(saveVenueExtra).mockReset().mockResolvedValue(undefined as never)
    vi.mocked(deleteVenueExtra).mockReset().mockResolvedValue(undefined as never)
    vi.mocked(reorderVenueExtras).mockReset().mockResolvedValue(undefined as never)
  })

  it('shows the heading, intro and each extra with price, unit, limit and Off', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Rentals & Extras' })).toBeInTheDocument()
    expect(screen.getByText('Paddles, balls, trainers and other extras players can add to a booking at checkout.')).toBeInTheDocument()
    const list = within(await screen.findByRole('list', { name: 'Extras in order' }))
    const rows = list.getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('Paddle')
    expect(rows[0]).toHaveTextContent('₱150 per hour')
    expect(rows[0]).toHaveTextContent('Limit 4')
    expect(rows[0]).not.toHaveTextContent('Off')
    expect(rows[1]).toHaveTextContent('Trainer')
    expect(rows[1]).toHaveTextContent('₱500.50 per booking')
    expect(rows[1]).toHaveTextContent('Limit 1')
    expect(rows[1]).toHaveTextContent('Off')
    expect(rows[2]).toHaveTextContent('₱20 per booking')
    expect(rows[2]).not.toHaveTextContent('Limit')
  })

  it('shows a loading status, then the empty text when there are no extras', async () => {
    vi.mocked(fetchVenueExtras).mockResolvedValue([])
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    expect(await screen.findByText("No extras yet. Players don't see this section until you add one.")).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'New extra' })).toBeInTheDocument()
  })

  it('shows an error with a retry that fetches again', async () => {
    vi.mocked(fetchVenueExtras).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderPage()
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Paddle')).toBeInTheDocument()
    expect(fetchVenueExtras).toHaveBeenCalledTimes(2)
  })

  it('offers only the sports of the venue courts, in the venue order, all ticked, and defaults Per hour and On', async () => {
    vi.mocked(fetchVenueExtras).mockResolvedValue([])
    renderPage()
    const form = await screen.findByRole('form', { name: 'New extra' })
    const sports = within(await within(form).findByRole('group', { name: 'Sports' }))
    const boxes = await sports.findAllByRole('checkbox')
    expect(boxes.map((b) => b.closest('label')?.textContent)).toEqual(['Tennis', 'Badminton'])
    for (const b of boxes) expect(b).toBeChecked()
    expect(within(form).getByLabelText('Charged')).toHaveValue('per_hour')
    expect(within(form).getByRole('switch', { name: 'Offered to players' })).toBeChecked()
    expect(within(form).getByRole('switch', { name: 'Offered to players' })).toHaveTextContent('On')
    expect(within(form).getByLabelText('How many do you have?')).toHaveValue(null)
    expect(within(form).getByLabelText('How many do you have?')).toHaveAccessibleDescription('A trainer is usually 1.')
  })

  it('adds an extra with parsed numbers, a trimmed name, no limit and all sports as null, then empties the form', async () => {
    vi.mocked(fetchVenueExtras).mockResolvedValue([])
    renderPage()
    const form = await screen.findByRole('form', { name: 'New extra' })
    await within(form).findAllByRole('checkbox')
    await userEvent.type(within(form).getByLabelText('Name'), '  Racket ')
    await userEvent.type(within(form).getByLabelText('Price'), '75.5')
    await userEvent.click(within(form).getByRole('button', { name: 'Add extra' }))
    expect(saveVenueExtra).toHaveBeenCalledWith(null, {
      name: 'Racket', price: 75.5, price_unit: 'per_hour', stock: null, sports: null, active: true,
    })
    expect(await within(await screen.findByRole('form', { name: 'New extra' })).findByLabelText('Name')).toHaveValue('')
  })

  it('adds a per-booking extra with a limit for some sports only, and keeps it off', async () => {
    vi.mocked(fetchVenueExtras).mockResolvedValue([])
    renderPage()
    const form = await screen.findByRole('form', { name: 'New extra' })
    await within(form).findAllByRole('checkbox')
    await userEvent.type(within(form).getByLabelText('Name'), 'Trainer')
    await userEvent.type(within(form).getByLabelText('Price'), '500')
    await userEvent.selectOptions(within(form).getByLabelText('Charged'), 'Per booking')
    await userEvent.type(within(form).getByLabelText('How many do you have?'), '2')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Tennis' }))
    await userEvent.click(within(form).getByRole('switch', { name: 'Offered to players' }))
    expect(within(form).getByRole('switch', { name: 'Offered to players' })).toHaveTextContent('Off')
    await userEvent.click(within(form).getByRole('button', { name: 'Add extra' }))
    expect(saveVenueExtra).toHaveBeenCalledWith(null, {
      name: 'Trainer', price: 500, price_unit: 'per_booking', stock: 2, sports: ['badminton'], active: false,
    })
  })

  it('blocks a save with no sport ticked', async () => {
    vi.mocked(fetchVenueExtras).mockResolvedValue([])
    renderPage()
    const form = await screen.findByRole('form', { name: 'New extra' })
    await within(form).findAllByRole('checkbox')
    await userEvent.type(within(form).getByLabelText('Name'), 'Racket')
    await userEvent.type(within(form).getByLabelText('Price'), '10')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Tennis' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Badminton' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Add extra' }))
    expect(await within(form).findByRole('alert')).toBeInTheDocument()
    expect(saveVenueExtra).not.toHaveBeenCalled()
  })

  it('shows the error of a failed save and keeps what was typed', async () => {
    vi.mocked(fetchVenueExtras).mockResolvedValue([])
    vi.mocked(saveVenueExtra).mockRejectedValue(new ApiError('You can have at most 20 extras.', 'P0001'))
    renderPage()
    const form = await screen.findByRole('form', { name: 'New extra' })
    await within(form).findAllByRole('checkbox')
    await userEvent.type(within(form).getByLabelText('Name'), 'Racket')
    await userEvent.type(within(form).getByLabelText('Price'), '10')
    await userEvent.click(within(form).getByRole('button', { name: 'Add extra' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('You can have at most 20 extras.')
    expect(within(form).getByLabelText('Name')).toHaveValue('Racket')
  })

  it('edits an extra in place and saves its id with the changed values', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Paddle' }))
    const form = screen.getByRole('form', { name: 'Edit Paddle' })
    expect(within(form).getByLabelText('Name')).toHaveValue('Paddle')
    expect(within(form).getByLabelText('Price')).toHaveValue(150)
    expect(within(form).getByLabelText('Charged')).toHaveValue('per_hour')
    expect(within(form).getByLabelText('How many do you have?')).toHaveValue(4)
    await userEvent.selectOptions(within(form).getByLabelText('Charged'), 'Per booking')
    await userEvent.clear(within(form).getByLabelText('How many do you have?'))
    await userEvent.click(within(form).getByRole('button', { name: 'Save extra' }))
    expect(saveVenueExtra).toHaveBeenCalledWith('X1', {
      name: 'Paddle', price: 150, price_unit: 'per_booking', stock: null, sports: null, active: true,
    })
  })

  it('cancels an edit without saving', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Paddle' }))
    await userEvent.click(within(screen.getByRole('form', { name: 'Edit Paddle' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Edit Paddle' })).toBeNull()
    expect(saveVenueExtra).not.toHaveBeenCalled()
  })

  it('turns an extra off by flipping the switch in its edit form', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Paddle' }))
    const form = screen.getByRole('form', { name: 'Edit Paddle' })
    await userEvent.click(within(form).getByRole('switch', { name: 'Offered to players' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Save extra' }))
    expect(saveVenueExtra).toHaveBeenCalledWith('X1', expect.objectContaining({ active: false }))
  })

  it('reorders: sends the new id order', async () => {
    renderPage()
    await menuMove('Paddle', 'Move down')
    expect(reorderVenueExtras).toHaveBeenCalledWith(['X2', 'X1', 'X3'])
  })

  it('deletes after confirming, and not when cancelled', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Balls' }))
    expect(confirm).toHaveBeenCalledWith('Delete "Balls"? Players will no longer see it.')
    expect(deleteVenueExtra).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Balls' }))
    expect(vi.mocked(deleteVenueExtra).mock.calls[0][0]).toBe('X3')
    confirm.mockRestore()
  })

  it('shows "Turn it off instead." and keeps the row when a used extra cannot be deleted', async () => {
    vi.mocked(deleteVenueExtra).mockRejectedValue(new ApiError('Turn it off instead.', 'P0001'))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Paddle' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Turn it off instead.')
    expect(screen.getByRole('button', { name: 'Edit Paddle' })).toBeInTheDocument()
    confirm.mockRestore()
  })
})
