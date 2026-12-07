import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, logInAdmin } from './support/helpers.ts'

// T42.4: the Today at a glance card (last on the Today tab) for the demo venue, on desktop and the 360px phone
// project. Creates no data (it reads the demo venue as it is), so figures are checked by shape, not value.
const FIGURES = ['Payments received today', 'Bookings today', 'Occupancy today']

test('T42.4 Today at a glance renders three figures and its links, axe clean', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()

  // While the staff schedule loads, a placeholder with the same h2 renders and is then replaced by the loaded card,
  // so wait for elements that exist only in the loaded card before locating and scrolling to the heading.
  await expect(page.getByRole('link', { name: 'See earnings in Insights', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Open bookings: \d+ today$/ })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0)

  const glanceHeading = page.getByRole('heading', { level: 2, name: 'Today at a glance', exact: true })
  await glanceHeading.scrollIntoViewIfNeeded()
  await expect(glanceHeading).toBeVisible()
  const glance = glanceHeading.locator('xpath=ancestor::section[1]')
  for (const name of FIGURES) await expect(glance.getByRole('heading', { level: 3, name, exact: true })).toBeVisible()
  // The old four cards are gone.
  for (const name of ['Collected so far today', 'Collected this month']) {
    await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0)
  }

  // Every figure finishes loading (each shows its own loader or error until its reads return).
  await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)

  await expect(glance.getByRole('link', { name: 'See earnings in Insights', exact: true })).toHaveAttribute('href', '/admin?view=insights&period=today')
  await expect(glance.getByRole('link', { name: /^Open bookings/ })).toHaveAttribute('href', /\/admin\/bookings\?(?=.*status=all)(?=.*date=\d{4}-\d{2}-\d{2})/)
  await expect(page.getByRole('img', { name: /per day|last 14 days/ })).toHaveCount(0)
  await expect(glance).toContainText(/\d+%|—/)

  // T44.4 (F8): the payments figure may say which bookings the money is for (nothing when none was received today).
  const paymentsFigure = glance.getByRole('heading', { level: 3, name: 'Payments received today', exact: true }).locator('xpath=..')
  for (const text of await paymentsFigure.locator('p').allTextContents()) {
    if (text.startsWith('For ')) expect(text).toMatch(/^For \d+ bookings?( today|, \d+ on other days| on other days)$/)
  }

  const bookingsLine = glance.locator('.change-line')
  await expect(bookingsLine.first()).toBeVisible()
  await expect(glance.locator('.change-line[data-direction]').first()).toHaveAttribute('data-direction', /^(up|down|same|none)$/)
  await expect(glance).not.toContainText(/[▲▼]/)

  expect(await axeBothSchemes(page)).toEqual([])
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow).toBeLessThanOrEqual(0)
})

test('T42.4 See earnings in Insights opens Insights on today, and Insights shows no glance card', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  const link = page.getByRole('link', { name: 'See earnings in Insights', exact: true })
  // The link exists only in the loaded card; wait for it and for loaders to clear before scrolling.
  await expect(link).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0)
  await link.scrollIntoViewIfNeeded()
  await link.click()
  await expect(page).toHaveURL(/\/admin\?view=insights&period=today$/)
  await expect(page.getByRole('tab', { name: 'Insights' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { level: 2, name: 'Today at a glance', exact: true })).toHaveCount(0)
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
