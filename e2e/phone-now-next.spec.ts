// T42.5: the phone's Today tab shows Now & next, the full-day timeline behind a button, a one-row topbar without the
// "View public site" link (it moves into the navigation drawer) and "Courts now" within the first screen.
// Phone project only (the desktop project checks only that the button doesn't exist). The projects run one after the
// other (workers: 1), so both could use Badminton 2 in the current hour: the phone test records a walk-in there, named
// "E2E NowNext Walk-in", deletes it in the finally and a count check proves it is gone. It skips, with a reason, when
// the venue is closed or the current hour isn't bookable on that court (as timeline-window.spec.ts does).
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, E2E_PREFIX, logInAdmin, serviceClient, venueId } from './support/helpers.ts'

const WALK_IN = `${E2E_PREFIX} NowNext Walk-in`

async function removeBookings() {
  const service = serviceClient()
  const { error } = await service.from('bookings').delete().eq('guest_name', WALK_IN)
  if (error) throw error
  const left = await service.from('bookings').select('id', { count: 'exact', head: true }).eq('guest_name', WALK_IN)
  expect(left.count, `${WALK_IN} bookings left behind`).toBe(0)
}

test.describe.serial('phone Now & next', () => {
  test.beforeAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', await venueId()).throwOnError()
  })
  test.afterAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
  })

  test('desktop has no Open full-day timeline button', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'The desktop project only.')
    const admin = await createAdmin()
    await logInAdmin(page, admin.email, admin.password)
    const card = page.getByRole('region', { name: "Today's courts" })
    await expect(card).toBeVisible()
    await expect(card.getByRole('region', { name: 'Courts by hour' }).or(card.getByText(/No bookings today yet|The venue is closed/)).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open full-day timeline' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Playing now' })).toHaveCount(0)
    await expect(page.getByRole('banner').getByRole('link', { name: 'View public site' })).toBeVisible()
  })

  test('phone: Now & next, full-day timeline on request, drawer link, one-row topbar, Courts now above the fold, axe clean', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    test.skip(testInfo.project.name !== 'phone', 'The phone project only.')
    try {
      const admin = await createAdmin()
      await logInAdmin(page, admin.email, admin.password)
      await page.getByRole('button', { name: '+ Walk-in' }).click()
      const form = page.getByRole('form', { name: 'Walk-in booking' })
      const closed = page.getByText('The venue is closed today.')
      await expect(form.or(closed)).toBeVisible()
      test.skip(await closed.isVisible(), 'The venue is closed today, so no walk-in can be recorded.')
      await form.getByLabel('Court').selectOption({ label: 'Badminton 2' })
      const nowOption = form.getByLabel('Start').locator('option', { hasText: '(now)' })
      test.skip((await nowOption.count()) === 0, 'The current hour is not bookable on Badminton 2 (closed or already taken).')
      await form.getByLabel('Start').selectOption({ label: ((await nowOption.textContent()) ?? '').trim() })
      await form.getByLabel('Customer name').fill(WALK_IN)
      await form.getByRole('button', { name: 'Record walk-in' }).click()
      await expect(page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed/ })).toBeVisible()

      // Fresh load at 390x844: Courts now's heading is inside the first screen (the page is at the top).
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/admin')
      const card = page.getByRole('region', { name: "Today's courts" })
      await expect(card.getByRole('heading', { name: 'Playing now' })).toBeVisible()
      const courtsNow = page.getByRole('heading', { name: 'Courts now', exact: true })
      await expect(courtsNow).toBeVisible()
      const box = await courtsNow.boundingBox()
      const scrollY = await page.evaluate<number>('window.scrollY')
      expect(box).not.toBeNull()
      expect(box!.y + scrollY + box!.height, 'Courts now heading bottom (px from the page top)').toBeLessThanOrEqual(844)

      // The walk-in covers the current hour on Badminton 2: it is in Playing now, as a link to the booking.
      const row = card.getByRole('link', { name: new RegExp(WALK_IN) })
      await expect(row).toBeVisible()
      await expect(row).toContainText('Badminton 2')
      await expect(row).toContainText(/\d+ min left/)
      await expect(row).toHaveAttribute('href', /\/admin\/bookings\?.*booking=/)
      await expect(card.getByRole('region', { name: 'Courts by hour' })).toHaveCount(0)
      expect(await axeBothSchemes(page)).toEqual([])

      // The topbar is one row, and its public-site link is in the drawer instead.
      const banner = page.getByRole('banner')
      const bannerBox = await banner.boundingBox()
      expect(bannerBox!.height, 'topbar height').toBeLessThan(64)
      await expect(banner.getByRole('link', { name: 'View public site' })).not.toBeVisible()
      await page.getByRole('button', { name: 'Open navigation' }).click()
      const drawer = page.getByRole('dialog', { name: 'Admin navigation' })
      await expect(drawer.getByRole('link', { name: 'View public site' })).toBeVisible()
      await drawer.getByRole('button', { name: 'Close navigation' }).click()
      await expect(drawer).not.toBeVisible()

      // The full-day timeline is one tap away, with the Court switcher, and goes back.
      await card.getByRole('button', { name: 'Open full-day timeline' }).click()
      await expect(card.getByRole('group', { name: 'Court', exact: true })).toBeVisible()
      await expect(card.getByRole('region', { name: 'Courts by hour' })).toBeVisible()
      await expect(card.getByRole('heading', { name: 'Playing now' })).toHaveCount(0)
      await card.getByRole('button', { name: 'Show Now & next' }).click()
      await expect(card.getByRole('heading', { name: 'Playing now' })).toBeVisible()
      await expect(card.getByRole('button', { name: 'Open full-day timeline' })).toBeVisible()

      const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      expect(overflow).toBeLessThanOrEqual(0)
    } finally {
      await removeBookings()
    }
  })
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
