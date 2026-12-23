// T57.5: the band for the next open play session. Times are Asia/Manila; 2026-12-26 is a Saturday.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { OpenPlaySession } from './api'
import { OpenPlayBand } from './OpenPlayBand'

const at = (date: string, clock: string) => new Date(`${date}T${clock}:00+08:00`).toISOString()
const session = (over: Partial<OpenPlaySession> = {}): OpenPlaySession => ({
  id: 'S1', title: 'Saturday open play', details: '', links: [],
  starts_at: at('2026-12-26', '18:00'), ends_at: at('2026-12-26', '21:00'), court_ids: ['A', 'B'], ...over,
})
const names: Record<string, string> = { A: 'Pickleball 1', B: 'Pickleball 2', C: 'Badminton 1' }
const NOW = new Date(at('2026-12-22', '10:00'))

function renderBand(sessions: OpenPlaySession[] | undefined, now = NOW, onDetails = vi.fn()) {
  const view = render(
    <OpenPlayBand sessions={sessions} courtName={(id) => names[id]} timeZone="Asia/Manila" now={now} onDetails={onDetails} />,
  )
  return { ...view, onDetails }
}
const band = (title = 'Saturday open play') => screen.getByRole('region', { name: title })

describe('OpenPlayBand (T57.5)', () => {
  it('shows the title as an h2, the day, time and courts, and "See details"', () => {
    renderBand([session()])
    expect(within(band()).getByRole('heading', { level: 2, name: 'Saturday open play' })).toBeInTheDocument()
    expect(band()).toHaveTextContent('Sat, Dec 26 · 6 PM – 9 PM · Pickleball 1 and Pickleball 2')
    expect(within(band()).getByRole('button', { name: 'See details' })).toHaveAttribute('type', 'button')
  })

  it('three courts are joined as "A, B and C"', () => {
    renderBand([session({ court_ids: ['A', 'B', 'C'] })])
    expect(band()).toHaveTextContent('· Pickleball 1, Pickleball 2 and Badminton 1')
  })

  it('courts players can’t see are left out', () => {
    renderBand([session({ court_ids: ['gone', 'B'] })])
    expect(band()).toHaveTextContent('Sat, Dec 26 · 6 PM – 9 PM · Pickleball 2')
    expect(band()).not.toHaveTextContent('and')
  })

  it('no court to name: the day and time alone, with no trailing dot', () => {
    renderBand([session({ court_ids: ['gone'] })])
    expect(within(band()).getByText('Sat, Dec 26 · 6 PM – 9 PM')).toBeInTheDocument()
  })

  it('past midnight it says "(next day)", as the dialog does', () => {
    renderBand([session({ starts_at: at('2026-12-26', '22:00'), ends_at: at('2026-12-27', '01:00') })])
    expect(band()).toHaveTextContent('Sat, Dec 26 · 10 PM – 1 AM (next day)')
  })

  it.each([['loading or failed', undefined], ['no sessions', []]])('%s: renders nothing', (_, sessions) => {
    const { container } = renderBand(sessions as OpenPlaySession[] | undefined)
    expect(container).toBeEmptyDOMElement()
  })

  it('a session that has ended, or ends right now, is not shown', () => {
    const { container } = renderBand([session()], new Date(at('2026-12-26', '21:00')))
    expect(container).toBeEmptyDOMElement()
  })

  it('a session under way is shown', () => {
    renderBand([session()], new Date(at('2026-12-26', '20:59')))
    expect(band()).toBeInTheDocument()
  })

  it('several: only the soonest that has not ended', () => {
    const ended = session({ id: 'S0', title: 'Morning open play', starts_at: at('2026-12-22', '07:00'), ends_at: at('2026-12-22', '09:00') })
    const later = session({ id: 'S2', title: 'Sunday open play', starts_at: at('2026-12-27', '18:00'), ends_at: at('2026-12-27', '21:00') })
    renderBand([ended, session(), later])
    expect(band()).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'See details' })).toHaveLength(1)
    expect(screen.queryByText('Morning open play')).not.toBeInTheDocument()
    expect(screen.queryByText('Sunday open play')).not.toBeInTheDocument()
  })

  it('"See details" hands back the shown session’s id', async () => {
    const { onDetails } = renderBand([session({ id: 'S7' })])
    await userEvent.click(screen.getByRole('button', { name: 'See details' }))
    expect(onDetails).toHaveBeenCalledTimes(1)
    expect(onDetails).toHaveBeenCalledWith('S7')
  })
})
