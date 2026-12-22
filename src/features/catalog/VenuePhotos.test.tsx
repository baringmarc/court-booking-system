// T57.3: the photo header. It shows at most five photos, every one opens the viewer on itself, and no photo is broken.
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { VenuePhotos } from './VenuePhotos'

vi.mock('./media', () => ({ mediaUrl: (path: string) => `https://cdn.test/${path}` }))

const banner = { path: 'banner/x.webp', alt: 'Claudex Courts banner', caption: null }
const courtPhoto = (n: number) => ({ path: `c${n}.webp`, alt: `Photo of Court ${n}`, caption: `Court ${n}` })
const seven = [banner, ...[1, 2, 3, 4, 5, 6].map(courtPhoto)]

const show = (photos: typeof seven | (typeof banner | ReturnType<typeof courtPhoto>)[]) =>
  render(<VenuePhotos photos={photos} venueName="Claudex Courts" />)
const openers = () => screen.queryAllByRole('button', { name: /^View full screen: / })
const viewer = () => screen.getByRole('dialog', { name: 'Photos of Claudex Courts' })

describe('VenuePhotos (T57.3)', () => {
  it('no photos: renders nothing', () => {
    expect(show([]).container).toBeEmptyDOMElement()
  })

  it('one photo: one button named by its alt, and no "See all" button', () => {
    show([courtPhoto(1)])
    expect(openers()).toHaveLength(1)
    const button = screen.getByRole('button', { name: 'View full screen: Photo of Court 1' })
    expect(within(button).getByRole('img', { name: 'Photo of Court 1' })).toHaveAttribute('src', 'https://cdn.test/c1.webp')
    expect(screen.queryByRole('button', { name: /^See all/ })).not.toBeInTheDocument()
  })

  it('many photos: the first five in order, and "See all 7 photos"', () => {
    show(seven)
    expect(openers().map((b) => within(b).getByRole('img').getAttribute('src'))).toEqual(
      ['banner/x.webp', 'c1.webp', 'c2.webp', 'c3.webp', 'c4.webp'].map((p) => `https://cdn.test/${p}`),
    )
    expect(screen.getByRole('button', { name: 'See all 7 photos' })).toBeInTheDocument()
  })

  it('two photos also offer "See all 2 photos"', () => {
    show([banner, courtPhoto(1)])
    expect(screen.getByRole('button', { name: 'See all 2 photos' })).toBeInTheDocument()
  })

  it('the first photo is above the fold: not lazy-loaded', () => {
    show(seven)
    expect(screen.getByRole('img', { name: 'Claudex Courts banner' })).not.toHaveAttribute('loading', 'lazy')
  })

  it('tapping a photo opens the viewer on it, with the court name as caption, and every photo is reachable', async () => {
    const user = userEvent.setup()
    show(seven)
    await user.click(screen.getByRole('button', { name: 'View full screen: Photo of Court 2' }))
    expect(within(viewer()).getByRole('img', { name: 'Photo of Court 2' })).toHaveAttribute('src', 'https://cdn.test/c2.webp')
    expect(within(viewer()).getByText('3 of 7')).toBeInTheDocument()
    expect(within(viewer()).getByText('Court 2')).toBeInTheDocument()
    await user.click(within(viewer()).getByRole('button', { name: 'Next photo' }))
    expect(within(viewer()).getByText('Court 3')).toBeInTheDocument()
    expect(within(viewer()).queryByText('Court 2')).not.toBeInTheDocument()
    await user.click(within(viewer()).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('"See all" opens on the first photo', async () => {
    const user = userEvent.setup()
    show(seven)
    await user.click(screen.getByRole('button', { name: 'See all 7 photos' }))
    expect(within(viewer()).getByRole('img', { name: 'Claudex Courts banner' })).toBeInTheDocument()
    expect(within(viewer()).getByText('1 of 7')).toBeInTheDocument()
  })

  it('Escape closes the viewer and focus returns to the tapped photo', async () => {
    const user = userEvent.setup()
    show(seven)
    const opener = screen.getByRole('button', { name: 'View full screen: Photo of Court 2' })
    await user.click(opener)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('a photo whose image fails to load drops out, of the header and of the viewer', async () => {
    const user = userEvent.setup()
    show([banner, courtPhoto(1), courtPhoto(2)])
    fireEvent.error(screen.getByRole('img', { name: 'Photo of Court 1' }))
    expect(screen.queryByRole('button', { name: 'View full screen: Photo of Court 1' })).not.toBeInTheDocument()
    expect(openers()).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'View full screen: Photo of Court 2' }))
    expect(within(viewer()).getByRole('img', { name: 'Photo of Court 2' })).toBeInTheDocument()
    expect(within(viewer()).getByText('2 of 2')).toBeInTheDocument()
  })

  it('when the only photo fails, nothing is left', () => {
    const { container } = show([courtPhoto(1)])
    fireEvent.error(screen.getByRole('img', { name: 'Photo of Court 1' }))
    expect(container).toBeEmptyDOMElement()
  })
})
