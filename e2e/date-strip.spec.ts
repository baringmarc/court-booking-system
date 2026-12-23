// /book's date strip (T11.4a): a guest picks a day from the strip, steps with the arrows, and jumps far ahead
// through the calendar; the URL follows and the strip slides to show the chosen day. Reads the venue's own closed
// days and booking window, so it holds on a local stack with edited hours.
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { pickDate, serviceClient, venueDate } from './support/helpers.ts'

const dow = (date: string) => new Date(`${date}T12:00Z`).getUTCDay()

test('a guest picks days from the strip, steps with the arrows and jumps to a date', async ({ page }) => {
  const service = serviceClient()
  const { data: settings } = await service.from('venue_settings').select('booking_window_days').single().throwOnError()
  const { data: hours } = await service.from('operating_hours').select('day_of_week, is_closed').throwOnError()
  const closed = new Set(hours!.filter((h) => h.is_closed).map((h) => h.day_of_week))
  const window = settings!.booking_window_days
  test.skip(window < 12, 'needs a booking window of at least 12 days to jump past the strip')
  const open = (days: number) => !closed.has(dow(venueDate(days)))
  const firstOpen = (from: number) => { let d = from; while (!open(d)) d++; return d }

  await page.goto('/book')
  const strip = page.getByRole('group', { name: 'Date' })
  await expect(strip.getByRole('button', { name: /, today(, closed|, \d+ slots?|, full)?$/ })).toHaveAttribute('aria-pressed', 'true')
  const tiles = strip.locator('.date-tile')
  await expect(tiles).toHaveCount(10)

  // A day from the strip.
  const pick = firstOpen(1)
  await tiles.nth(pick).click()
  await expect(page).toHaveURL(new RegExp(`date=${venueDate(pick)}`))
  await expect(tiles.nth(pick)).toHaveAttribute('aria-pressed', 'true')

  // The arrows step a day; past the last tile, the strip slides along.
  await page.goto(`/book?date=${venueDate(9)}`)
  await expect(tiles.nth(9)).toHaveAttribute('aria-pressed', 'true')
  await strip.getByRole('button', { name: 'Next day' }).click()
  await expect(page).toHaveURL(new RegExp(`date=${venueDate(10)}`))
  await expect(tiles.nth(9)).toHaveAttribute('aria-pressed', 'true') // the strip moved one day
  await strip.getByRole('button', { name: 'Previous day' }).click()
  await expect(page).toHaveURL(new RegExp(`date=${venueDate(9)}`))

  // Jump to date: an open day beyond the strip.
  const far = firstOpen(11)
  test.skip(far > window, 'no open day inside the booking window beyond the strip')
  await page.goto('/book')
  await pickDate(page, page, 'Date', venueDate(far))
  await expect(page).toHaveURL(new RegExp(`date=${venueDate(far)}`))
  await expect(tiles.nth(9)).toHaveAttribute('aria-pressed', 'true')

  // The strip scrolls inside itself on a phone; the page never scrolls sideways.
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow, '/book scrolls sideways').toBeLessThanOrEqual(0)
})

test('a chosen day stays filled and readable under the pointer; an unchosen day keeps its hover (T57.1)', async ({ page, isMobile }) => {
  const service = serviceClient()
  const { data: hours } = await service.from('operating_hours').select('day_of_week, is_closed').throwOnError()
  const closed = new Set(hours!.filter((h) => h.is_closed).map((h) => h.day_of_week))
  const firstOpen = (from: number) => {
    let d = from
    while (d < 10 && closed.has(dow(venueDate(d)))) d++
    return d
  }
  const pick = firstOpen(1) // not today
  const other = firstOpen(pick + 1)
  test.skip(other >= 10, 'needs two open days after today on the strip')

  await page.goto('/book')
  const tiles = page.getByRole('group', { name: 'Date', exact: true }).locator('.date-tile')
  await expect(tiles).toHaveCount(10)

  // The tile's colours once its transitions have finished, as sRGB [r, g, b, alpha 0-255]. A string, because the
  // e2e project has no DOM types.
  type Rgba = number[]
  const look = (index: number) =>
    page.evaluate<{ hovered: boolean; background: Rgba; texts: Rgba[] }>(`(async () => {
      const el = document.querySelectorAll('[role="group"] .date-tile')[${index}]
      await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished))
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const rgba = (color) => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data)
      }
      return {
        hovered: el.matches(':hover'),
        background: rgba(getComputedStyle(el).backgroundColor),
        texts: [...el.querySelectorAll('.date-tile-weekday, .date-tile-day, .date-tile-count')].map((t) => rgba(getComputedStyle(t).color)),
      }
    })()`)
  const luminance = ([r, g, b]: number[]) => {
    const [lr, lg, lb] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
  }
  const contrast = (a: number[], b: number[]) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  // The day's count is there before its colour is read (T57.4).
  await expect(tiles.nth(pick).locator('.date-tile-count')).toHaveText(/^(\d+ slots?|Full)$/)

  // Tap the day; the pointer stays on it, as a finger's hover does on a phone.
  await tiles.nth(pick).click()
  await expect(tiles.nth(pick)).toHaveAttribute('aria-pressed', 'true')
  const hovered = await look(pick)
  expect(hovered.hovered, 'the pointer is still over the chosen day').toBe(true)

  await page.mouse.move(0, 0)
  const resting = await look(pick)
  expect(resting.hovered).toBe(false)
  expect(resting.background[3], 'the chosen day is filled').toBe(255)

  expect(hovered.background, 'hover must not repaint the chosen day').toEqual(resting.background)
  expect(hovered.texts).toHaveLength(3)
  for (const text of hovered.texts) {
    expect(contrast(text, hovered.background), 'chosen day text contrast under the pointer').toBeGreaterThanOrEqual(4.5)
  }

  // An unchosen day still answers the pointer (desktop).
  if (!isMobile) {
    const before = await look(other)
    await tiles.nth(other).hover()
    const over = await look(other)
    expect(over.hovered).toBe(true)
    expect(over.background, 'an unchosen day keeps its hover').not.toEqual(before.background)
  }

  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow, '/book scrolls sideways').toBeLessThanOrEqual(0)
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
