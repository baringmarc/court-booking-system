import type { CourtWithPhotos } from './api'

/** A photo at the top of the venue page: its stored path, its alt text and the court it shows (none for the banner). */
export type VenuePhoto = { path: string; alt: string; caption: string | null }

type Input = { bannerPath: string | null; bannerAlt: string | null; courts: CourtWithPhotos[] }

/** The venue page's photos in order: the banner, every court's cover, then the other photos court by court (T57.3). */
export function venuePhotos({ bannerPath, bannerAlt, courts }: Input): VenuePhoto[] {
  const byCourt = courts.map(({ name, court_photos: photos }) =>
    photos.map(({ path }, i): VenuePhoto => ({
      path,
      alt: photos.length > 1 ? `Photo ${i + 1} of ${photos.length} of ${name}` : `Photo of ${name}`,
      caption: name,
    })),
  )
  return [
    ...(bannerPath && bannerAlt ? [{ path: bannerPath, alt: bannerAlt, caption: null }] : []),
    ...byCourt.flatMap((photos) => photos.slice(0, 1)),
    ...byCourt.flatMap((photos) => photos.slice(1)),
  ]
}
