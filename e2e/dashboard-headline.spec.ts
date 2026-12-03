import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, logInAdmin } from './support/helpers.ts'

// T40.4: the four headline numbers on the dashboard's Today view for the demo venue, on desktop and the 360px phone
// project. Creates no data (it reads the demo venue as it is), so figures are checked by shape, not value.
const CARDS = ['Collected so far today', 'Bookings today', 'Occupancy today', 'Collected this month']

test('T40.4 the headline numbers render with trends and links, axe clean', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()

  for (const name of CARDS) await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible()
  // The old summary cards are gone.
  for (const name of ['Proofs to review', "Today's bookings", 'Next booking', 'Refunds owed']) {
    await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0)
  }

  // Every card finishes loading (a card shows its own loader or error until its reads return).
  await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)

  const card = (name: string) => page.getByRole('heading', { level: 2, name, exact: true }).locator('xpath=ancestor::section[1]')
  // Each card has a trend line with a text label and a link.
  for (const name of CARDS) {
    await expect(card(name).getByRole('img', { name: /per day, last 14 days/ })).toBeVisible()
    await expect(card(name).getByRole('link')).toHaveCount(1)
  }
  await expect(card('Collected so far today').getByRole('link', { name: 'See earnings' })).toHaveAttribute('href', '/admin?view=insights')
  await expect(card('Bookings today').getByRole('link', { name: 'Open bookings' })).toHaveAttribute('href', /\/admin\/bookings\?(?=.*status=all)(?=.*date=\d{4}-\d{2}-\d{2})/)
  await expect(card('Occupancy today').getByRole('link', { name: 'See booked hours' })).toHaveAttribute('href', '/admin?view=insights')
  await expect(card('Occupancy today')).toContainText(/\d+%|—/)
  await expect(card('Collected this month')).toContainText(/₱[\d,.]+ a day on average/)

  // The comparison has a text form for a screen reader, not only the arrow.
  await expect(card('Bookings today').locator('.sr-only').filter({ hasText: /^(Up|Down|The same as|Nothing to compare with)/ })).toHaveCount(1)

  // T40.8: the visible change line reads "N% vs yesterday" (or the same / nothing to compare with), with no ▲/▼.
  const bookingsLine = card('Bookings today').locator('.change-line')
  await expect(bookingsLine).toHaveCount(1)
  await expect(bookingsLine).toHaveAttribute('data-direction', /^(up|down|same|none)$/)
  await expect(bookingsLine).toContainText(/vs yesterday|the same as yesterday|nothing to compare with yesterday/)
  await expect(card('Bookings today')).not.toContainText(/[▲▼]/)

  expect(await axeBothSchemes(page)).toEqual([])
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow).toBeLessThanOrEqual(0)
})

test('T40.4 the Collected card opens Insights, and Insights shows no headline cards', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  await page.getByRole('heading', { level: 2, name: 'Collected this month', exact: true }).locator('xpath=ancestor::section[1]').getByRole('link', { name: 'See earnings' }).click()
  await expect(page).toHaveURL(/\/admin\?view=insights$/)
  await expect(page.getByRole('tab', { name: 'Insights' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { level: 2, name: 'Collected so far today', exact: true })).toHaveCount(0)
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
