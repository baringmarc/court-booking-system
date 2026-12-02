// T11.21: a new-booking alert in the admin tab. With the admin on the dashboard, a guest in another browser
// context books and uploads a payment proof. Without a reload, the Bookings nav link reads "Bookings, 1 new";
// opening /admin/bookings shows the booking and clears the count.
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, pickFirstFreeSlot, serviceClient, uploadProof, venueDate } from './support/helpers.ts'

// H23: the guest's booking (and its proof file) goes after each run, so repeated runs and the phone run after the desktop
// one don't use up the day's Pickleball 1 hours. Global teardown still sweeps anything a killed run leaves.
let reference: string | undefined
test.afterEach(async () => {
  if (!reference) return
  const service = serviceClient()
  const { data: booking } = await service.from('bookings').select('id').eq('reference_code', reference).maybeSingle().throwOnError()
  reference = undefined
  if (!booking) return
  const { data: files } = await service.storage.from('payment-proofs').list(booking.id)
  if (files?.length) await service.storage.from('payment-proofs').remove(files.map((f) => `${booking.id}/${f.name}`))
  await service.from('bookings').delete().eq('id', booking.id).throwOnError()
})

test('the admin sees a new booking arrive without reloading', async ({ page, browser }) => {
  const admin = await createAdmin()
  // H18: the guest must not book before the admin's realtime channel has joined, or the broadcast is missed.
  // Watch the admin page's websocket for the join reply (`phx_reply`, status ok) on the bookings topic.
  let joined!: () => void
  const channelJoined = new Promise<void>((resolve) => (joined = resolve))
  page.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.includes('realtime:admin:bookings:')) return
      try {
        // realtime-js speaks protocol 2.0.0: text frames are `[join_ref, ref, topic, event, payload]`.
        const frame: unknown = JSON.parse(payload)
        const [event, reply] = Array.isArray(frame)
          ? [frame[3], frame[4]]
          : [(frame as { event?: unknown }).event, (frame as { payload?: unknown }).payload]
        if (event === 'phx_reply' && (reply as { status?: unknown } | null)?.status === 'ok') joined()
      } catch {
        // Not a JSON frame: ignore.
      }
    }),
  )
  await logInAdmin(page, admin.email, admin.password, '/admin')
  const openNavigation = page.getByRole('button', { name: 'Open navigation' })
  if (await openNavigation.isVisible()) await openNavigation.click()
  const nav = page.getByRole('navigation', { name: 'Admin' })
  await expect(nav.getByRole('link', { name: 'Bookings', exact: true })).toBeVisible()

  await channelJoined

  // A guest, in their own browser context, books and uploads a proof.
  const guestContext = await browser.newContext()
  const guest = await guestContext.newPage()
  await pickFirstFreeSlot(guest, { date: venueDate(12), sport: 'pickleball', court: 'Pickleball 1' })
  const guestName = `${E2E_PREFIX} Alert Guest`
  await guest.getByLabel('Name').fill(guestName)
  await guest.getByLabel('Email').fill(`e2e-alert-${Date.now()}@example.com`)
  await guest.getByLabel('Mobile number', { exact: true }).fill('0917 000 3838')
  await guest.getByRole('button', { name: 'Reserve and continue to payment' }).click()
  await expect(guest.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
  reference = new URL(guest.url()).pathname.split('/').pop()!
  await uploadProof(guest)

  // No reload on the admin page: the nav link gains the count.
  await expect(nav.getByRole('link', { name: 'Bookings, 1 new' })).toBeVisible()
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

  await nav.getByRole('link', { name: 'Bookings, 1 new' }).click()
  await expect(page).toHaveURL(/\/admin\/bookings/)
  await expect(page.getByRole('button', { name: new RegExp(reference) })).toBeVisible()
  if (await openNavigation.isVisible()) await openNavigation.click()
  await expect(nav.getByRole('link', { name: 'Bookings', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: /new$/ })).toHaveCount(0)
  await guestContext.close()
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
