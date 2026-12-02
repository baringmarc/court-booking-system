// T38.1: the mobile number is required at checkout. A guest who leaves it blank sees the error and stays on checkout
// (no booking is created); with a number the booking goes through.
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { E2E_PREFIX, pickFirstFreeSlot, serviceClient, venueDate } from './support/helpers.ts'

test('a guest cannot reserve without a mobile number, then can with one', async ({ page }) => {
  const email = `e2e-phone-${Date.now()}@example.com`
  await pickFirstFreeSlot(page, { date: venueDate(20), sport: 'badminton', court: 'Badminton 1' })

  await page.getByLabel('Name').fill(`${E2E_PREFIX} Phone`)
  await page.getByLabel('Email').fill(email)
  await expect(page.getByLabel('Mobile number', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()

  await expect(page.getByText('Please enter your mobile number.')).toBeVisible()
  await expect(page.getByLabel('Mobile number', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(page).toHaveURL(/\/book\/checkout/)
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toHaveCount(0)

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])

  const { data: before } = await serviceClient().from('bookings').select('id').eq('guest_email', email).throwOnError()
  expect(before).toEqual([])

  await page.getByLabel('Mobile number', { exact: true }).fill('0917 000 1234')
  await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
  await expect(page).toHaveURL(/\/booking\/CB-[A-Z0-9]{6}/)

  const { data: after } = await serviceClient().from('bookings').select('guest_phone').eq('guest_email', email).throwOnError()
  expect(after).toEqual([{ guest_phone: '09170001234' }])
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
