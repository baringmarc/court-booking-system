// T57.3: which photos head the venue page, and in what order.
import { describe, expect, it } from 'vitest'
import type { CourtPhotoRow, CourtWithPhotos } from './api'
import { venuePhotos } from './photoOrder'

const photo = (path: string, sort_order = 0): CourtPhotoRow => ({ id: path, path, sort_order })
const court = (name: string, paths: string[]) =>
  ({ id: name, name, sport: 'badminton', court_photos: paths.map((p, i) => photo(p, i)) }) as unknown as CourtWithPhotos

const courts = [court('Badminton 1', ['a1', 'a2', 'a3']), court('Badminton 2', []), court('Tennis Court', ['t1', 't2'])]
const BANNER = { bannerPath: 'banner/x.webp', bannerAlt: 'Claudex Courts banner' }

describe('venuePhotos (T57.3)', () => {
  it('the banner first, then every court cover in court order, then the remaining photos in court order', () => {
    expect(venuePhotos({ ...BANNER, courts }).map((p) => p.path)).toEqual(['banner/x.webp', 'a1', 't1', 'a2', 'a3', 't2'])
  })

  it('captions are the court names (none on the banner) and alts number each court’s own photos', () => {
    expect(venuePhotos({ ...BANNER, courts })).toEqual([
      { path: 'banner/x.webp', alt: 'Claudex Courts banner', caption: null },
      { path: 'a1', alt: 'Photo 1 of 3 of Badminton 1', caption: 'Badminton 1' },
      { path: 't1', alt: 'Photo 1 of 2 of Tennis Court', caption: 'Tennis Court' },
      { path: 'a2', alt: 'Photo 2 of 3 of Badminton 1', caption: 'Badminton 1' },
      { path: 'a3', alt: 'Photo 3 of 3 of Badminton 1', caption: 'Badminton 1' },
      { path: 't2', alt: 'Photo 2 of 2 of Tennis Court', caption: 'Tennis Court' },
    ])
  })

  it('a court with one photo reads "Photo of <court>"', () => {
    expect(venuePhotos({ bannerPath: null, bannerAlt: null, courts: [court('Court A', ['one'])] })).toEqual([
      { path: 'one', alt: 'Photo of Court A', caption: 'Court A' },
    ])
  })

  it('no banner: a court cover leads', () => {
    expect(venuePhotos({ bannerPath: null, bannerAlt: null, courts }).map((p) => p.path)).toEqual(['a1', 't1', 'a2', 'a3', 't2'])
  })

  it('the banner needs both its path and its alt text', () => {
    expect(venuePhotos({ bannerPath: 'banner/x.webp', bannerAlt: null, courts: [] })).toEqual([])
    expect(venuePhotos({ bannerPath: null, bannerAlt: 'Banner', courts: [] })).toEqual([])
  })

  it('no banner and no court photos: empty', () => {
    expect(venuePhotos({ bannerPath: null, bannerAlt: null, courts: [court('Court A', [])] })).toEqual([])
  })
})
