import { joinNames } from '../booking/blocks'
import type { OpenPlaySession } from './api'
import { sessionTimeLabel } from './session'

type Props = {
  /** The upcoming sessions, soonest first; undefined while they load or after an error. */
  sessions: OpenPlaySession[] | undefined
  courtName: (id: string) => string | undefined
  timeZone: string
  now: Date
  onDetails: (sessionId: string) => void
}

/** The next open play session on the venue page (T57.5), one under way included. Nothing without one. */
export function OpenPlayBand({ sessions, courtName, timeZone, now, onDetails }: Props) {
  const next = sessions?.find((s) => Date.parse(s.ends_at) > now.getTime())
  if (!next) return null
  const courts = next.court_ids.map(courtName).filter((name): name is string => !!name)
  const facts = [sessionTimeLabel(next.starts_at, next.ends_at, timeZone), joinNames(courts)].filter(Boolean)
  return (
    <section className="open-play-band" aria-labelledby="open-play-band-title">
      <div className="open-play-band-text">
        <h2 id="open-play-band-title">{next.title}</h2>
        <p>{facts.join(' · ')}</p>
      </div>
      <button type="button" className="btn open-play-band-btn" onClick={() => onDetails(next.id)}>See details</button>
    </section>
  )
}
