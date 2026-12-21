import type { SocialLink } from '../venue/api'
import { useSocialLinks } from '../venue/hooks'

/** The venue's Messenger link, else its Facebook link (SPEC §10 2026-12-21, the user's call), else none. */
function contactLink(links: SocialLink[] | undefined) {
  const messenger = links?.find((l) => l.platform === 'messenger')
  if (messenger) return { url: messenger.url, label: 'Messenger' }
  const facebook = links?.find((l) => l.platform === 'facebook')
  return facebook ? { url: facebook.url, label: 'Facebook' } : null
}

/**
 * In the cancel card's place once payment is sent (T55.2): players can't cancel online any more, so the venue moves the
 * booking (staff reschedule) or cancels it. No link while the links load, when the read fails or when neither is set.
 */
export function ChangeTimeNote({ venueName }: { venueName: string }) {
  const socials = useSocialLinks()
  const link = contactLink(socials.data)
  return (
    <section className="card stack" aria-labelledby="change-time-heading">
      <h2 id="change-time-heading" className="card-head">Need to change your time?</h2>
      <p className="small">
        Online cancellation isn't available once payment is sent. Contact {venueName} to move your booking to another time.
      </p>
      {link && (
        <p className="small">
          <a href={link.url} target="_blank" rel="noopener noreferrer">
            Message {venueName} on {link.label}{' '}<span className="sr-only">(opens in a new tab)</span>
          </a>
        </p>
      )}
    </section>
  )
}
