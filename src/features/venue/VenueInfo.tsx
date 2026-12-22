import { MapPin } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { SocialIcon } from '../../components/BrandIcons'
import { SimpleMarkdown } from '../../components/SimpleMarkdown'
import { useArrival } from '../../components/useArrival'
import { shownAmenities } from './amenities'
import type { Amenity, InfoSection, SocialLink } from './api'
import { useAmenities, useInfoSections, useSocialLinks } from './hooks'
import { mapsUrlProblem } from './map'
import { infoSectionAnchor } from './sections'
import { SOCIAL_PLATFORMS } from './social'

// Player-side venue info (T9.11i). Each part renders nothing while loading, on error or when empty: it's
// extra information around the booking flow, never something that blocks it.

export function AmenityChips() {
  const amenities = useAmenities()
  return amenities.data && amenities.data.length > 0 ? <AmenityList rows={amenities.data} /> : null
}

export function AmenityList({ rows }: { rows: Amenity[] }) {
  return (
    <section className="amenities" aria-labelledby="amenities-title">
      <h2 id="amenities-title" className="sr-only">Amenities</h2>
      <ul className="amenity-tiles">
        {shownAmenities(rows).map(({ id, label, icon: Icon }) => (
          <li key={id} className="amenity-tile"><span className="amenity-mark"><Icon className="amenity-icon" aria-hidden="true" /></span>{label}</li>
        ))}
      </ul>
    </section>
  )
}

/** The address with a pin, as a link to the venue's Google Maps page when it has one (new tab). Nothing without an
    address: it's what players read. Shown under the venue's name (T57.3) and on the booking page's Location card. */
export function VenueAddress({ address, mapsUrl }: { address: string; mapsUrl: string }) {
  const text = address.trim()
  if (!text) return null
  const href = mapsUrl && mapsUrlProblem(mapsUrl) === null ? mapsUrl : null
  const content = <><MapPin className="amenity-icon" aria-hidden="true" /><span className="pre-line">{text}</span></>
  return href ? (
    <a className="venue-address" href={href} target="_blank" rel="noopener noreferrer">
      {content}{' '}<span className="sr-only">(opens Google Maps in a new tab)</span>
    </a>
  ) : (
    <p className="venue-address">{content}</p>
  )
}

/** The Location card on /booking/:ref. The social links are in the footer's "Stay connected" band (T11.4). */
export function VenueLocation({ address, mapsUrl }: { address: string; mapsUrl: string }) {
  if (!address.trim()) return null
  return (
    <section className="card stack venue-block" aria-labelledby="location-title">
      <h2 id="location-title" className="card-head">Location</h2>
      <VenueAddress address={address} mapsUrl={mapsUrl} />
    </section>
  )
}

/** A card per link in the platforms' fixed order: the platform's logo in a round chip, then its name. */
export function SocialLinkList({ links }: { links: SocialLink[] }) {
  const shown = SOCIAL_PLATFORMS.filter(({ platform }) => links.some((l) => l.platform === platform))
  return (
    <ul className="social-cards" aria-label="Social links">
      {shown.map(({ platform, label }) => (
        <li key={platform}>
          <a className="social-card" href={links.find((l) => l.platform === platform)!.url} target="_blank" rel="noopener noreferrer">
            <span className="social-chip"><SocialIcon platform={platform} className="social-icon" /></span>
            {label}{' '}<span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  )
}

/** The "Stay connected" band at the top of the footer, on every public page (T11.4). Nothing without links. */
export function StayConnected() {
  const socials = useSocialLinks()
  if (!socials.data || socials.data.length === 0) return null
  return (
    <section className="connect" aria-labelledby="connect-title">
      <p className="connect-eyebrow">Stay connected</p>
      <h2 id="connect-title">Connect with us</h2>
      <p className="connect-lead">Follow us on social media for schedules, events, announcements and community updates.</p>
      <SocialLinkList links={socials.data} />
    </section>
  )
}

/** "Good to know": the venue's opening hours, when given, then its own sections. Nothing when there's neither. */
export function InfoSections({ hours }: { hours?: ReactNode }) {
  const sections = useInfoSections().data ?? []
  return sections.length > 0 || hours ? <InfoSectionList sections={sections} hours={hours} /> : null
}

/** Expandable panels at the bottom of the venue page. A link to "#info-<id>" opens that panel and scrolls to it. */
function InfoSectionList({ sections, hours }: { sections: InfoSection[]; hours?: ReactNode }) {
  const { hash, key } = useLocation()
  const target = hash.slice(1)
  useArrival(target.startsWith('info-') ? target : null, key)

  return (
    <section className="venue-block stack info-list" aria-labelledby="info-title">
      <h2 id="info-title">Good to know</h2>
      {hours && (
        <details className="card info-panel">
          <summary>Opening hours</summary>
          <div className="info-body">{hours}</div>
        </details>
      )}
      {sections.map((s) => {
        const anchor = infoSectionAnchor(s.id)
        return (
          <details key={s.id} id={anchor} className="card info-panel" open={anchor === target || undefined}>
            <summary>{s.title}</summary>
            {s.body.trim() ? <div className="info-body"><SimpleMarkdown text={s.body} /></div> : null}
          </details>
        )
      })}
    </section>
  )
}

/**
 * Checkout's link to the cancellation and refund policy (a new tab keeps the form): the first section whose title
 * mentions "cancel" (the admin page says so). None, no link.
 */
export function CancellationPolicyLink() {
  const sections = useInfoSections()
  const policy = sections.data?.find((s) => /cancel/i.test(s.title))
  if (!policy) return null
  return (
    <p className="small">
      <a href={`/#${infoSectionAnchor(policy.id)}`} target="_blank" rel="noopener noreferrer">
        {policy.title}{' '}<span className="sr-only">(opens in a new tab)</span>
      </a>
    </p>
  )
}
