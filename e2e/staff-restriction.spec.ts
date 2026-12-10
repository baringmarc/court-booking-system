// T43.1: staff don't see Earnings, Reports or Settings; owners still do.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, createStaff, logInAdmin } from './support/helpers.ts'

/** At 360px the admin nav is a drawer behind "Open navigation"; on desktop it is the sidebar. */
async function adminNav(page: Page) {
  const open = page.getByRole('button', { name: 'Open navigation' })
  if (await open.isVisible()) await open.click()
  return page.getByRole('navigation', { name: 'Admin' })
}

test('staff see operations links but not Earnings, Reports or Settings, and the owner pages say "Owners only"', async ({ page }) => {
  const staff = await createStaff()
  await logInAdmin(page, staff.email, staff.password, '/admin')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: "Today's courts" })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Earnings', exact: true })).toHaveCount(0)
  // M42 merge: Earnings is the Insights tab, so staff get no tab list, and ?view=insights shows them Today.
  await expect(page.getByRole('tab', { name: 'Insights' })).toHaveCount(0)
  // 2026-12-07: Today at a glance (payments and earnings) is the owner's too.
  await expect(page.getByRole('heading', { name: 'Today at a glance' })).toHaveCount(0)
  await page.goto('/admin?view=insights')
  await expect(page.getByRole('heading', { name: "Today's courts" })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Earnings', exact: true })).toHaveCount(0)

  const nav = await adminNav(page)
  for (const name of ['Bookings', 'Schedule', 'Courts']) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible()
  }
  await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)

  for (const path of ['/admin/settings', '/admin/settings/payments', '/admin/reports', '/admin/statement']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Owners only', level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Venue settings' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toHaveCount(0)
  }

  await page.goto('/admin/settings')
  await expect(page.getByRole('heading', { name: 'Owners only', level: 1 })).toBeVisible()
  expect(await axeBothSchemes(page)).toEqual([])
  await page.getByRole('link', { name: 'Back to dashboard' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
})

test('staff see no Settings link on the Courts page', async ({ page }) => {
  const staff = await createStaff()
  await logInAdmin(page, staff.email, staff.password, '/admin/courts')
  await expect(page.getByRole('heading', { name: 'Courts', level: 1 })).toBeVisible()
  await expect(page.getByText(/Courts are listed in the order players see them\./)).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
})

test('an owner still sees Earnings, Reports, Settings and the Settings page', async ({ page }) => {
  const owner = await createAdmin()
  await logInAdmin(page, owner.email, owner.password, '/admin')
  await page.getByRole('tab', { name: 'Insights' }).click()
  await expect(page.getByRole('heading', { name: 'Earnings', exact: true })).toBeVisible()

  const nav = await adminNav(page)
  await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()

  await page.goto('/admin/settings')
  await expect(page.getByRole('heading', { name: 'Venue settings' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Owners only' })).toHaveCount(0)
  await page.goto('/admin/reports')
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible()
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
