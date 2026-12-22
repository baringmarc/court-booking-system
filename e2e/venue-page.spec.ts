// T57.3: / and /book are one page. A guest books from / and from /book?sport=, the sport picker carries the choice,
// the page fits and is accessible on both sizes, and a wide screen shows every court without sideways scrolling.
// Demo venue guest data is tagged E2E (global teardown removes it). Desktop and phone take their own courts and days.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createVenue, deleteVenue, E2E_PREFIX, pickDate, serviceClient, uniqueEmail, venueDate, venueId } from './support/helpers.ts'

const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
const free = (page: Page, court: string) => page.getByRole('button', { name: new RegExp(`^${court}, .*₱`) })

const bookHeading = (page: Page) => page.getByRole('heading', { level: 2, name: 'Book a court', exact: true })
const headingTop = async (page: Page) => (await bookHeading(page).boundingBox())?.y ?? Number.POSITIVE_INFINITY
const scrollY = (page: Page) => page.evaluate<number>('window.scrollY')
const toTop = (page: Page) => page.evaluate('window.scrollTo(0, 0)')
const toBottom = (page: Page) => page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')

/** The page scrolled to the booking part: its heading is at the top of the window, not merely somewhere on screen. */
async function expectAtBooking(page: Page) {
  await expect.poll(() => headingTop(page), { message: '"Book a court" is at the top of the window' }).toBeLessThan(100)
  await expect(bookHeading(page)).toBeInViewport()
  expect(await scrollY(page)).toBeGreaterThan(0)
}

/** Picks the court's first free hour on the page as it is, continues to checkout and reserves as a guest. */
async function bookFirstFree(page: Page, court: string) {
  const slot = free(page, court).first()
  await slot.click()
  await expect(slot).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('region', { name: 'Your selection', exact: true }).getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Checkout', exact: true })).toBeVisible()
  await page.getByLabel('Name').fill(`${E2E_PREFIX} One Page`)
  await page.getByLabel('Email').fill(uniqueEmail('onepage'))
  await page.getByLabel('Mobile number', { exact: true }).fill('0917 000 5757')
  await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
}

test('a guest books from the home page', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  const { data: settings } = await serviceClient().from('venue_settings').select('name').single().throwOnError()

  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: settings!.name, exact: true })).toBeVisible()
  // The home page opens at the top, not at the booking part.
  await expect(page.getByRole('heading', { level: 2, name: 'Book a court', exact: true })).toBeVisible()
  expect(await page.evaluate<number>('window.scrollY')).toBe(0)

  await pickDate(page, page, 'Date', venueDate(phone ? 20 : 19))
  await bookFirstFree(page, phone ? 'Badminton 4' : 'Badminton 3')
})

test('a guest books from /book?sport=tennis, which opens at the booking part with Tennis chosen', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  await page.goto(`/book?date=${venueDate(phone ? 22 : 21)}&sport=tennis`)
  await expect(page.getByRole('group', { name: 'Sport', exact: true }).getByRole('button', { name: /^Tennis/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(free(page, 'Tennis Court').first()).toBeVisible()
  await expectAtBooking(page)
  await bookFirstFree(page, 'Tennis Court')
})

test('the header’s Book link brings "Book a court" to the top, from / and again on /book', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Court times', exact: true })).toBeVisible()
  await expect(bookHeading(page)).toBeVisible()
  expect(await scrollY(page)).toBe(0)
  expect(await headingTop(page), 'the home page opens above the booking part').toBeGreaterThan(100)

  const book = page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Book', exact: true })
  await book.click()
  await expect(page).toHaveURL(/\/book$/)
  await expectAtBooking(page)

  await toTop(page)
  await expect.poll(() => scrollY(page)).toBe(0)
  await book.click()
  await expectAtBooking(page)
})

test('choosing a sport or a day on /book does not scroll the page back to the booking part', async ({ page }) => {
  await page.goto('/book')
  await expect(page.getByRole('region', { name: 'Court times', exact: true })).toBeVisible()
  await expectAtBooking(page)
  await toTop(page)
  await expect.poll(() => scrollY(page)).toBe(0)

  // dispatchEvent clicks without Playwright scrolling the control into view, so any scrolling is the page's own.
  const pickleball = page.getByRole('group', { name: 'Sport', exact: true }).getByRole('button', { name: /^Pickleball/ })
  await pickleball.dispatchEvent('click')
  await expect(page).toHaveURL(/sport=pickleball/)
  await expect(page.getByRole('columnheader', { name: /^Pickleball/ })).toHaveCount(2)
  await page.waitForTimeout(500) // a smooth scroll would still be on its way
  expect(await scrollY(page)).toBe(0)

  const day = page.getByRole('group', { name: 'Date', exact: true }).locator('.date-tile[aria-pressed="false"]:enabled').first()
  await day.dispatchEvent('click')
  await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/)
  await expect(page.getByRole('region', { name: 'Court times', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  expect(await scrollY(page)).toBe(0)
})

test('a link to /#info-<id> opens that section and scrolls to it, not to the booking part', async ({ page }, testInfo) => {
  const service = serviceClient()
  const title = `${E2E_PREFIX} Cancellation ${testInfo.project.name} ${Date.now()}`
  // Long enough that the panel can reach the top of the window once it's open.
  const body = Array.from({ length: 40 }, (_, i) => `- Rule number ${i + 1}`).join('\n')
  const { data: section } = await service.from('venue_info_sections')
    .insert({ venue_id: await venueId(), title, body }).select('id').single().throwOnError()
  try {
    const { data: settings } = await service.from('venue_settings').select('name').eq('venue_id', await venueId()).single().throwOnError()
    await page.goto(`/#info-${section!.id}`)
    await expect(page.getByRole('heading', { level: 1, name: settings!.name, exact: true })).toBeAttached()
    // The grid above has loaded: whatever it pushed down, the section is still where the link points.
    await expect(page.getByRole('region', { name: 'Court times', exact: true })).toBeAttached()
    const panel = page.locator(`details#info-${section!.id}`)
    await expect(panel).toHaveAttribute('open', '')
    await expect(panel.locator('summary')).toBeInViewport()
    await expect.poll(async () => (await panel.boundingBox())!.y, { message: 'the section is at the top of the window' }).toBeLessThan(200)
    expect(await scrollY(page)).toBeGreaterThan(0)
    await expect(bookHeading(page)).not.toBeInViewport()
  } finally {
    await service.from('venue_info_sections').delete().eq('id', section!.id).throwOnError()
  }
})

test('the selection bar stays on screen at the top and the bottom of the page, clear of the footer', async ({ page }, testInfo) => {
  // Only a selection, never booked, so nothing to clean up.
  await page.goto(`/book?date=${venueDate(testInfo.project.name === 'phone' ? 24 : 23)}&sport=badminton`)
  const slot = free(page, 'Badminton 1').first()
  await slot.click()
  await expect(slot).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { level: 2, name: 'Good to know', exact: true })).toBeAttached()

  const bar = page.getByRole('region', { name: 'Your selection', exact: true })
  const { width, height } = page.viewportSize()!
  const expectOnScreen = async (where: string) => {
    await expect(bar).toBeInViewport()
    const box = (await bar.boundingBox())!
    expect(box.x, where).toBeGreaterThanOrEqual(0)
    expect(box.y, where).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, where).toBeLessThanOrEqual(width)
    expect(box.y + box.height, where).toBeLessThanOrEqual(height)
    return box
  }

  await toTop(page)
  await expect.poll(() => scrollY(page)).toBe(0)
  await expectOnScreen('at the top of the page')

  await toBottom(page)
  const powered = page.getByRole('contentinfo').getByText(/^Powered by/)
  await expect(powered).toBeInViewport()
  const floating = await expectOnScreen('at the bottom of the page')
  const footer = (await powered.boundingBox())!
  const covered = footer.x < floating.x + floating.width && floating.x < footer.x + footer.width
    && footer.y < floating.y + floating.height && floating.y < footer.y + footer.height
  expect(covered, '"Powered by" is under the selection bar').toBe(false)
})

test('the sport picker on the home page shows each sport’s courts and price and switches the grid', async ({ page }) => {
  const { data: courts } = await serviceClient().from('courts').select('name, default_hourly_rate')
    .eq('venue_id', await venueId()).eq('sport', 'pickleball').eq('is_active', true).throwOnError()
  const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
    .format(Math.min(...courts!.map((c) => Number(c.default_hourly_rate))))

  await page.goto('/')
  const pickleball = page.getByRole('group', { name: 'Sport', exact: true }).getByRole('button', { name: /^Pickleball/ })
  await expect(pickleball).toContainText(`${courts!.length} courts, from ${peso}`)
  await pickleball.click()
  await expect(pickleball).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/sport=pickleball/)
  await expect(page.getByRole('columnheader', { name: /^Pickleball/ })).toHaveText([/^Pickleball 1/, /^Pickleball 2/])
  await expect(page.getByRole('link', { name: /^Book .+ courts$/ })).toHaveCount(0)
})

for (const path of ['/', '/book']) {
  test(`${path} has Good to know with the opening hours, fits the screen and is axe clean`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('button', { name: /^Badminton 1, / }).first()).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Good to know', exact: true })).toBeVisible()
    const panel = page.locator('details').filter({ has: page.locator('summary', { hasText: /^Opening hours$/ }) })
    await panel.locator('summary').click()
    await expect(panel.getByRole('list', { name: 'Upcoming court hours', exact: true })).toBeVisible()
    expect(await overflow(page), `${path} scrolls sideways`).toBeLessThanOrEqual(0)
    expect(await axeBothSchemes(page), path).toEqual([])
  })
}

const gridOverflow = (page: Page) =>
  page.getByRole('region', { name: 'Court times' }).evaluate((el) => el.scrollWidth - el.clientWidth)

test('at 1280px the four badminton courts fit without scrolling sideways', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a wide-screen rule')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/book?sport=badminton')
  await expect(page.getByRole('columnheader', { name: /^Badminton/ })).toHaveCount(4)
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
  await expect(page.getByRole('heading', { level: 2, name: 'Book a court', exact: true })).toBeVisible()
  expect(await gridOverflow(page)).toBeLessThanOrEqual(0)
})

test('at 1280px a sport with six courts fits without scrolling sideways', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a wide-screen rule')
  // Its own venue, so the demo's courts are left alone: one tennis court from createVenue plus five more.
  const venue = await createVenue('six-courts')
  try {
    await serviceClient().from('courts').insert([2, 3, 4, 5, 6].map((n) => ({
      venue_id: venue.id, name: `${E2E_PREFIX} Court Number ${n}`, sport: 'tennis' as const, default_hourly_rate: 700, sort_order: n,
    }))).throwOnError()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`${venue.url}/book`)
    await expect(page.getByRole('columnheader', { name: new RegExp(`^${E2E_PREFIX} `) })).toHaveCount(6)
    await expect(page.getByRole('heading', { level: 2, name: 'Book a court', exact: true })).toBeVisible()
    expect(await gridOverflow(page)).toBeLessThanOrEqual(0)
  } finally {
    await deleteVenue(venue.id)
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
