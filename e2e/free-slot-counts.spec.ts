// T57.4: the free slots under each day and under each court's name agree with the grid, nothing moves when they arrive or
// on the first tap, and the refined grid fits 360px. Reads only: no bookings, so nothing to clean up.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, serviceClient, venueDate } from './support/helpers.ts'

const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
const COUNT = /^(\d+ slots?|Full)$/
const number = (text: string | null) => (text === 'Full' ? 0 : Number.parseInt(text ?? '', 10))

/** A day on the strip, some way ahead, that the demo venue is open. */
async function openDay() {
  const { data: hours } = await serviceClient().from('operating_hours').select('day_of_week, is_closed').throwOnError()
  const closed = new Set(hours!.filter((h) => h.is_closed).map((h) => h.day_of_week))
  const day = [8, 7, 6, 5, 4, 3, 2, 1].find((d) => !closed.has(new Date(`${venueDate(d)}T12:00Z`).getUTCDay()))
  expect(day, 'an open day on the strip').toBeDefined()
  return venueDate(day!)
}

const grid = (page: Page) => page.getByRole('region', { name: 'Court times', exact: true })
const chosen = (page: Page) => page.getByRole('group', { name: 'Date', exact: true }).locator('.date-tile[aria-pressed="true"]')
/**
 * Where an element sits in the booking part (#book), both read at once: the page may still be scrolling itself on arrival,
 * and what loads above the booking part is not the counts' doing.
 */
async function inBook(locator: Locator) {
  return locator.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return { y: Math.round(box.top - el.closest('#book')!.getBoundingClientRect().top), height: Math.round(box.height) }
  })
}

test('the chosen day’s count is the grid’s free slots and the sum of the courts’ counts', async ({ page }) => {
  await page.goto(`/book?date=${await openDay()}&sport=badminton`)
  await expect(chosen(page).locator('.date-tile-count')).toHaveText(COUNT)

  // Other specs book courts, and the counts are cached for 15 seconds: read everything from one fresh load.
  await expect(async () => {
    await page.reload()
    await expect(chosen(page).locator('.date-tile-count')).toHaveText(COUNT, { timeout: 5_000 })
    const day = number(await chosen(page).locator('.date-tile-count').textContent())
    const free = await grid(page).getByRole('button', { name: /₱/, disabled: false }).count()
    const courts = await grid(page).locator('thead .slot-count').allTextContents()
    expect(day).toBeGreaterThan(0)
    expect(courts.length).toBeGreaterThan(1)
    for (const text of courts) expect(text).toMatch(COUNT)
    expect(free, 'free slots in the grid').toBe(day)
    expect(courts.reduce((sum, text) => sum + number(text), 0), 'sum of the courts').toBe(day)
    await expect(chosen(page)).toHaveAccessibleName(new RegExp(`, ${day} ${day === 1 ? 'slot' : 'slots'}$`), { timeout: 1_000 })
  }).toPass({ timeout: 30_000 })

  await expect(grid(page).getByRole('columnheader', { name: /^Badminton 1 (\d+ slots?|Full)$/ })).toBeVisible()
  expect(await overflow(page), '/book scrolls sideways').toBeLessThanOrEqual(0)
  expect(await axeBothSchemes(page)).toEqual([])
})

test('nothing moves when the counts arrive, or on the first tap', async ({ page }) => {
  let asked = 0
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/rest/v1/rpc/get_free_slot_counts*', async (route) => {
    asked += 1
    await held
    await route.continue()
  })

  await page.goto(`/book?date=${await openDay()}&sport=badminton`)
  await expect(grid(page).getByRole('rowheader').first()).toBeVisible()
  await expect.poll(() => asked, { message: 'the counts are asked for' }).toBeGreaterThan(0)
  await expect(chosen(page).locator('.date-tile-count')).toHaveText('')
  const before = { grid: await inBook(grid(page)), tile: await inBook(chosen(page)) }

  release()
  await expect(chosen(page).locator('.date-tile-count')).toHaveText(COUNT)
  expect({ grid: await inBook(grid(page)), tile: await inBook(chosen(page)) }).toEqual(before)

  const slot = grid(page).getByRole('button', { name: /₱/, disabled: false }).first()
  await slot.scrollIntoViewIfNeeded()
  const unpicked = await inBook(grid(page))
  await slot.click()
  await expect(slot).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('list', { name: 'Slot key', exact: true }).getByRole('listitem').filter({ hasText: 'Selected' })).toBeVisible()
  expect((await inBook(grid(page))).y, 'the first tap moved the grid').toBe(unpicked.y)
})

test('the time column is narrow with the end under the start, and today’s dot is in the top corner', async ({ page }) => {
  await page.goto(`/book?date=${await openDay()}&sport=badminton`)
  const row = grid(page).getByRole('rowheader').first()
  const start = (await row.locator('.slot-time:not(.slot-time-end)').boundingBox())!
  const end = (await row.locator('.slot-time-end').boundingBox())!
  expect(end.y, 'the end time sits under the start').toBeGreaterThanOrEqual(start.y + start.height - 1)
  await expect(row).toHaveAccessibleName(/^\d{1,2}(:\d{2})? [AP]M – \d{1,2}(:\d{2})? [AP]M$/)

  // As wide as its text, plus its padding.
  const spare = await page.evaluate<number>(`(() => {
    const cells = [...document.querySelectorAll('.slot-grid tbody th')]
    const widest = Math.max(...cells.flatMap((th) => [...th.querySelectorAll('span')].map((s) => {
      const range = document.createRange()
      range.selectNodeContents(s)
      return range.getBoundingClientRect().width
    })))
    return cells[0].getBoundingClientRect().width - widest
  })()`)
  expect(spare, 'spare width in the time column').toBeLessThanOrEqual(16)

  const dot = await page.evaluate<{ top: number; right: number; bottom: number; left: number }>(`(() => {
    const style = getComputedStyle(document.querySelector('.date-tile.is-today'), '::after')
    return { top: parseFloat(style.top), right: parseFloat(style.right), bottom: parseFloat(style.bottom), left: parseFloat(style.left) }
  })()`)
  expect(dot.top, 'the dot is near the top').toBeLessThan(dot.bottom)
  expect(dot.right, 'the dot is near the right edge').toBeLessThan(dot.left)
  expect(await overflow(page), '/book scrolls sideways').toBeLessThanOrEqual(0)
})

// H14: keep last.
guardLeaks()
