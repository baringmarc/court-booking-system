import { useState } from 'react'
import { PhotoViewer } from '../../components/PhotoViewer'
import { mediaUrl } from './media'
import type { VenuePhoto } from './photoOrder'

const MAX_SHOWN = 5

/**
 * The photos at the top of the venue page (T57.3): up to five, the first one largest, and every photo in the full-screen
 * viewer. The styles lay them out by `data-count` (one photo sits beside the venue's name on a wide screen); on a phone
 * they are one row that swipes. A photo that can't load drops out, so nothing here is ever a broken image.
 */
export function VenuePhotos({ photos, venueName }: { photos: VenuePhoto[]; venueName: string }) {
  const [failed, setFailed] = useState<string[]>([])
  const [viewing, setViewing] = useState<number | null>(null)
  const loadable = photos.filter((p) => !failed.includes(p.path))
  if (loadable.length === 0) return null
  const shown = loadable.slice(0, MAX_SHOWN)

  return (
    <div className="venue-photos" data-count={shown.length}>
      <div className="venue-photos-row">
        {shown.map((photo, i) => (
          <button key={photo.path} type="button" className="photo-open venue-photo" aria-label={`View full screen: ${photo.alt}`}
            onClick={() => setViewing(i)}>
            <img src={mediaUrl(photo.path)} alt={photo.alt} decoding="async" fetchPriority={i === 0 ? 'high' : undefined}
              onError={() => setFailed((paths) => [...paths, photo.path])} />
          </button>
        ))}
      </div>
      {loadable.length > 1 && (
        <button type="button" className="venue-photos-all" onClick={() => setViewing(0)}>{`See all ${loadable.length} photos`}</button>
      )}
      {viewing !== null && (
        <PhotoViewer photos={loadable.map((p) => ({ src: mediaUrl(p.path), alt: p.alt, caption: p.caption }))} start={viewing}
          label={`Photos of ${venueName}`} onClose={() => setViewing(null)} />
      )}
    </div>
  )
}
