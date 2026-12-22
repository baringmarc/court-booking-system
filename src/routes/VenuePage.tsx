import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { useArrival } from '../components/useArrival'
import { BookPage } from '../features/booking/BookPage'
import { paymentMethodsPhrase } from '../features/booking/paymentMethods'
import { useNow } from '../features/booking/useNow'
import { useCourts, usePublicSchedule, useVenueSettings } from '../features/catalog/hooks'
import { openLine } from '../features/catalog/hours'
import { OpeningHours } from '../features/catalog/OpeningHours'
import { venuePhotos } from '../features/catalog/photoOrder'
import { VenuePhotos } from '../features/catalog/VenuePhotos'
import { AmenityChips, InfoSections, VenueAddress } from '../features/venue/VenueInfo'

/**
 * The venue's one public page (T57.3), at / and /book: its photos, name and facts, then the booking, then Good to know.
 * /book opens at the booking part, so links in emails, QR codes and shared links land on the times.
 */
export function VenuePage() {
  const { data: settings, isError: settingsFailed } = useVenueSettings()
  const courts = useCourts()
  const { pathname, search, hash, key } = useLocation()
  const navigation = useNavigationType()

  // Every link to this page is a new visit, also one to the URL already open (the router replaces it with itself).
  // Choosing a day or a sport replaces the URL with another one, and isn't, so where to scroll is settled per visit.
  const url = pathname + search + hash
  const goTo = hash ? null : pathname === '/book' ? 'book' : navigation === 'POP' ? null : 'top'
  const [last, setLast] = useState({ key, url, visit: key, goTo })
  if (key !== last.key) {
    setLast(navigation !== 'REPLACE' || url === last.url ? { key, url, visit: key, goTo } : { ...last, key, url })
  }
  useArrival(last.goTo === 'book' ? 'book' : null, last.visit)
  // The header's link home, pressed further down the page.
  useEffect(() => {
    if (last.goTo === 'top') window.scrollTo(0, 0)
  }, [last.goTo, last.visit])

  const photos = useMemo(
    () => venuePhotos({ bannerPath: settings?.banner_path ?? null, bannerAlt: settings?.banner_alt ?? null, courts: courts.data ?? [] }),
    [settings, courts.data],
  )

  return (
    <div className="page venue-page">
      <div className="venue-top">
        {/* All the photos at once: the banner alone first would jump when the courts' photos join it. */}
        {settings && !courts.isPending && <VenuePhotos photos={photos} venueName={settings.name} />}
        <div className="venue-head">
          {settings && (
            <>
              <h1>{settings.name}</h1>
              <div className="venue-facts">
                <VenueAddress address={settings.address} mapsUrl={settings.maps_url} />
                <OpenLine timeZone={settings.timezone} />
              </div>
            </>
          )}
          {settingsFailed && !settings && <h1 className="sr-only">Book a court</h1>}
          <AmenityChips />
        </div>
      </div>

      <section id="book" className="venue-book" aria-labelledby="book-title">
        <h2 id="book-title">Book a court</h2>
        {settings && (
          <p className="venue-lead">
            {`Pick a court and a time, then pay ${paymentMethodsPhrase(settings.online_payments_enabled === true)}.`}
          </p>
        )}
        <BookPage />
      </section>

      <InfoSections hours={<OpeningHours />} />
    </div>
  )
}

/** "Open now until 10 PM" or when it opens next; nothing until the schedule is known. */
function OpenLine({ timeZone }: { timeZone: string }) {
  const hours = usePublicSchedule()
  const now = useNow(60_000)
  const line = hours.data ? openLine(hours.data, timeZone, now) : null
  if (!line) return null
  return <p className={line.startsWith('Open') ? 'venue-open is-open' : 'venue-open'}>{line}</p>
}
