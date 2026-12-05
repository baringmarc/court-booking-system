import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, logInAdmin } from './support/helpers.ts'

// T27.7 (T40.4: now the Bookings today card): it opens the bookings page already filtered to all statuses on the operating date.
// Labels: BookingFiltersBar.tsx ("Status" select #filter-status, "Date" input #filter-date). Creates no data.
test('T27.7 the Bookings today card opens bookings filtered to today', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  await page.goto('/admin')
  // T42.4: the figure sits in the Today at a glance section; its link is named "Open bookings: N today".
  const card = page.getByRole('heading', { level: 2, name: 'Today at a glance', exact: true }).locator('xpath=ancestor::section[1]')
  const link = card.getByRole('link', { name: /^Open bookings/ })
  await link.scrollIntoViewIfNeeded()
  await link.click()
  await expect(page).toHaveURL(/\/admin\/bookings\?(?=.*status=all)(?=.*date=\d{4}-\d{2}-\d{2})/)
  const date = new URL(page.url()).searchParams.get('date')!
  // Within a day of the venue-local (Manila) date: the operating day can still be yesterday just after midnight.
  const manila = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  expect(Math.abs(Date.parse(date) - Date.parse(manila))).toBeLessThanOrEqual(86_400_000)
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(date)
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('all')
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
