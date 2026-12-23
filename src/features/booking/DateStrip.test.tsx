import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DateStrip } from './DateStrip'
import { useStripDays } from './useStripDays'

// 2026-10-27 is a Tuesday; Sundays (0) are closed in these tests. A 30-day window.
const TODAY = '2026-10-27'
const LAST = '2026-11-26'

type HarnessProps = { start?: string; last?: string; onChange?: (d: string) => void; freeSlots?: Map<string, number> }

function Harness({ start = TODAY, last = LAST, onChange = () => {}, freeSlots }: HarnessProps) {
  const [value, setValue] = useState(start)
  const days = useStripDays(value, TODAY, last)
  return <DateStrip value={value} today={TODAY} lastDay={last} closedDays={[0]} days={days} freeSlots={freeSlots}
    onChange={(d) => { setValue(d); onChange(d) }} />
}

const tiles = () => within(screen.getByRole('group', { name: 'Date' })).getAllByRole('button', { pressed: undefined })
  .filter((b) => b.classList.contains('date-tile'))
const tileNames = () => tiles().map((t) => t.textContent)

describe('DateStrip', () => {
  // Compile the lazy calendar once, as DatePicker.test does, so findBy doesn't time out on a cold transform.
  beforeAll(async () => {
    await import('../../components/Calendar')
  })

  it('heads with Today, Tomorrow or the weekday, with the full date', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(screen.getByRole('heading', { level: 2, name: 'Today Tuesday, October 27, 2026' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next day' }))
    expect(screen.getByText('Tomorrow')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next day' }))
    expect(screen.getByText('Thursday')).toBeInTheDocument()
    expect(screen.getByText('Thursday, October 29, 2026')).toBeInTheDocument()
  })

  it('shows 10 days from today, the month span, a pressed day and a marked today', () => {
    render(<Harness />)
    expect(tiles()).toHaveLength(10)
    expect(screen.getByText('Oct – Nov 2026')).toBeInTheDocument()
    const today = screen.getByRole('button', { name: 'Tuesday, October 27, today' })
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(today).toHaveClass('is-today')
    expect(screen.getByRole('button', { name: 'Thursday, November 5' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('greys out closed days so they cannot be picked', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const sunday = screen.getByRole('button', { name: 'Sunday, November 1, closed' })
    expect(sunday).toBeDisabled()
    await user.click(sunday)
    expect(onChange).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Friday, October 30' }))
    expect(onChange).toHaveBeenCalledWith('2026-10-30')
    expect(screen.getByRole('button', { name: 'Friday, October 30' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('stops the arrows at today and the last bookable day', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<Harness />)
    expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeEnabled()
    unmount()
    render(<Harness start={LAST} />)
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(screen.getByText('Wednesday, November 25, 2026')).toBeInTheDocument()
  })

  it('draws its arrows as chevron icons, not text characters', () => {
    render(<Harness />)
    for (const name of ['Previous day', 'Next day']) {
      const b = screen.getByRole('button', { name })
      expect(b.querySelector('svg')).not.toBeNull()
      expect(b).not.toHaveTextContent(/[‹›]/)
    }
  })

  it('slides one day when a step passes the last tile', async () => {
    const user = userEvent.setup()
    render(<Harness start="2026-11-05" />) // the 10th tile from today
    expect(tileNames()[0]).toContain('Tuesday, October 27')
    await user.click(screen.getByRole('button', { name: 'Next day' }))
    expect(tileNames()[0]).toContain('Wednesday, October 28')
    expect(tileNames()[9]).toContain('Friday, November 6')
    expect(screen.getByRole('button', { name: 'Friday, November 6' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('has fewer tiles when the booking window is short', () => {
    render(<Harness last="2026-10-30" />)
    expect(tiles()).toHaveLength(4)
    expect(screen.getByText('Oct 2026')).toBeInTheDocument()
  })

  it('jumps to a date through the calendar, and the strip moves to show it', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Jump to date' }))
    const dialog = await screen.findByRole('dialog', { name: 'Choose a date' })
    await within(dialog).findByRole('grid')
    await user.click(within(dialog).getByRole('button', { name: /next month/i }))
    await user.click(within(dialog).getByRole('button', { name: /November 20th, 2026/ }))
    expect(onChange).toHaveBeenCalledWith('2026-11-20')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Friday, November 20, 2026')).toBeInTheDocument()
    expect(tileNames()[9]).toContain('Friday, November 20')
    expect(screen.getByRole('button', { name: 'Friday, November 20' })).toHaveAttribute('aria-pressed', 'true')
  })

  // T57.4: each day's free slots under its date, read out after its name. November 1 is a closed Sunday.
  const counts = new Map([['2026-10-27', 12], ['2026-10-28', 0], ['2026-10-29', 1], ['2026-11-01', 0]])
  const line = (name: string) => screen.getByRole('button', { name }).querySelector('.date-tile-count')

  it('shows many, Full at 0 and 1 slot under the date, and ends each name with it, after today', () => {
    render(<Harness freeSlots={counts} />)
    expect(line('Tuesday, October 27, today, 12 slots')).toHaveTextContent(/^12 slots$/)
    expect(line('Wednesday, October 28, full')).toHaveTextContent(/^Full$/)
    expect(line('Thursday, October 29, 1 slot')).toHaveTextContent(/^1 slot$/)
    expect(line('Thursday, October 29, 1 slot')).toHaveAttribute('aria-hidden', 'true')
  })

  it('keeps an empty count line on a day with no count, and on a closed day even when one is given', () => {
    render(<Harness freeSlots={counts} />)
    for (const name of ['Friday, October 30', 'Sunday, November 1, closed']) {
      const count = line(name)
      expect(count, name).not.toBeNull()
      expect(count, name).toHaveAttribute('aria-hidden', 'true')
      expect(count?.textContent, name).toBe('')
    }
  })

  it('with no counts at all the names are as before and every tile keeps the line', () => {
    render(<Harness />)
    expect(screen.getByRole('button', { name: 'Tuesday, October 27, today' })).toBeInTheDocument()
    expect(tiles().map((t) => t.querySelector('.date-tile-count')?.textContent)).toEqual(Array(10).fill(''))
  })

  it('shows exactly the days it is given', () => {
    render(<DateStrip value="2026-10-29" today={TODAY} lastDay={LAST} closedDays={[]} days={['2026-10-29', '2026-10-30']} onChange={() => {}} />)
    expect(tiles()).toHaveLength(2)
  })
})
