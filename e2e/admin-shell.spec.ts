// The admin area is its own shell with its own login (SPEC §7); the public site has no way in.
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, createPlayer, logInAdmin, submitAdminLogin } from './support/helpers.ts'

test('an admin deep link goes through /admin/login and back; logging out returns to the login', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, '/admin/schedule')

  // The admin shell replaces the public header.
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
  // T42.5: on a phone the link is in the navigation drawer (the top bar keeps one row).
  if ((page.viewportSize()?.width ?? 1280) <= 640) await page.getByRole('button', { name: 'Open navigation' }).click()
  await expect(page.getByRole('link', { name: 'View public site' })).toBeVisible()

  // Signed in as an admin, the public header still doesn't advertise the admin area.
  await page.getByRole('link', { name: 'View public site' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0)

  await page.goto('/admin')
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await expect(page.getByRole('heading', { name: 'Admin log in' })).toBeVisible()
  await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /sign up/i })).toHaveCount(0)
})

test('a player who signs in at /admin/login is refused', async ({ page }) => {
  const player = await createPlayer()
  await page.goto('/admin/bookings')
  await submitAdminLogin(page, player.email, player.password)

  await expect(page.getByRole('heading', { name: 'Admins only' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(0)
  await page.goto('/admin/bookings')
  await expect(page.getByRole('heading', { name: 'Admins only' })).toBeVisible()
})

// T42.8: the owner manual is in Account on every admin page; the sidebar (with the compact QR card) fits 800px tall.
test('T42.8 the owner manual link is in the Account panel on Dashboard and Bookings, accessibly', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  const manual = page.getByRole('link', { name: 'Download owner manual (PDF)', exact: true })
  for (const path of ['/admin', '/admin/bookings']) {
    await page.goto(path)
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
    await expect(manual).toHaveCount(0)
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await expect(manual).toBeVisible()
    await expect(manual).toHaveAttribute('href', '/guides/venue-owner-manual.pdf')
    const axe = await new AxeBuilder({ page }).include('header.admin-topbar').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
  }
})

test('T42.8 at 1280x800 the expanded sidebar does not scroll and the QR card is visible', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the sidebar is the desktop layout')
  await page.setViewportSize({ width: 1280, height: 800 })
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  const sidebar = page.locator('aside.admin-sidebar')
  await expect(sidebar.getByRole('img', { name: /^QR code for / })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: 'Download QR code', exact: true })).toBeVisible()
  const { scrollHeight, clientHeight } = await sidebar.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }))
  expect(scrollHeight).toBeLessThanOrEqual(clientHeight)
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
