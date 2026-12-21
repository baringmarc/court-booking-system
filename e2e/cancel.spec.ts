// Cancelling (SPEC §4): a guest cancels from their private link and the slot is free again;
// an admin cancels with a reason that the guest then sees. T55.2: players cancel only unpaid bookings; once payment
// is sent the booking page shows "Need to change your time?" instead of Cancel.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, createPlayer, E2E_PREFIX, logInAdmin, pickFirstFreeSlot, serviceClient, venueDate } from './support/helpers.ts'

async function bookAsGuest(page: Page, { date, court }: { date: string; court: string }) {
  const slot = await pickFirstFreeSlot(page, { date, sport: 'badminton', court })
  await page.getByLabel('Name').fill(`${E2E_PREFIX} Canceller`)
  await page.getByLabel('Email').fill(`e2e-cancel-${Date.now()}@example.com`)
  await page.getByLabel('Mobile number', { exact: true }).fill('0917 000 5678')
  await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
  const url = page.url()
  return { slot, url, reference: new URL(url).pathname.split('/').pop()! }
}

test('a guest cancels their booking and the slot can be booked again', async ({ page }) => {
  const date = venueDate(11)
  const { slot } = await bookAsGuest(page, { date, court: 'Badminton 2' })

  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await page.getByLabel('Reason (optional)').fill('Plans changed')
  await page.getByRole('button', { name: 'Yes, cancel booking' }).click()

  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(page.getByText('This booking was cancelled (Plans changed).')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0)

  // The same slot is offered again on the grid.
  await page.goto(`/book?date=${date}&sport=badminton`)
  await expect(page.getByRole('button', { name: slot })).toBeEnabled()
})

test('an admin cancels a booking with a reason the guest sees', async ({ page, browser }) => {
  const date = venueDate(12)
  const { url, reference } = await bookAsGuest(page, { date, court: 'Badminton 3' })

  const admin = await createAdmin()
  const adminContext = await browser.newContext()
  const adminPage = await adminContext.newPage()
  await logInAdmin(adminPage, admin.email, admin.password, `/admin/bookings?status=all&date=${date}`)
  await adminPage.getByRole('button', { name: new RegExp(reference) }).click()

  const form = adminPage.getByRole('form', { name: 'Cancel booking' })
  await form.getByRole('button', { name: 'Cancel booking' }).click()
  await expect(form.getByText('Give a reason so the player knows why.')).toBeVisible()
  await form.getByLabel('Reason for cancelling').fill('Court maintenance')
  await form.getByRole('button', { name: 'Cancel booking' }).click()
  await expect(adminPage.getByRole('status').filter({ hasText: `${reference} is cancelled` })).toBeVisible()
  await adminContext.close()

  await page.goto('about:blank')
  await page.goto(url)
  await expect(page.getByText('The venue cancelled this booking: Court maintenance')).toBeVisible()
})

test('a signed-in player cancels their own unpaid booking (T55.2)', async ({ page }) => {
  const player = await createPlayer('cancel')
  await page.goto('/login')
  await page.getByLabel('Email').fill(player.email)
  await page.getByLabel('Password').fill(player.password)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible()

  await pickFirstFreeSlot(page, { date: venueDate(21), sport: 'badminton', court: 'Badminton 2' })
  await page.getByLabel('Name').fill(`${E2E_PREFIX} Player Canceller`)
  await page.getByLabel('Mobile number', { exact: true }).fill('0917 000 5679')
  await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()

  await expect(page.getByText('You can cancel online until you send payment.')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel booking', exact: true }).click()
  await page.getByLabel('Reason (optional)').fill('Plans changed')
  await page.getByRole('button', { name: 'Yes, cancel booking' }).click()
  await expect(page.getByText('This booking was cancelled (Plans changed).')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel booking', exact: true })).toHaveCount(0)
})

test('a confirmed booking shows "Need to change your time?" and no Cancel booking button (T55.2)', async ({ page }) => {
  const { reference } = await bookAsGuest(page, { date: venueDate(25), court: 'Badminton 3' })
  // Cancel is offered while the booking is unpaid.
  await expect(page.getByRole('heading', { name: 'Need to cancel?' })).toBeVisible()

  // Confirm it the way an approved payment leaves it; a guest link keeps its #token through the reload.
  const confirmed = await serviceClient().from('bookings').update({ status: 'confirmed', expires_at: null }).eq('reference_code', reference)
  if (confirmed.error) throw confirmed.error
  await page.reload()

  await expect(page.getByRole('heading', { name: 'Need to change your time?' })).toBeVisible()
  await expect(page.getByText(/^Online cancellation isn.t available once payment is sent\. Contact .+ to move your booking to another time\.$/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel booking', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Need to cancel?' })).toHaveCount(0)
  expect(await axeBothSchemes(page)).toEqual([])
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
