// T42.3: Today's courts timeline opens on the hours around now. Desktop and the 360px phone project (they run one after
// the other, so each can use the same court: the walk-in is deleted in the finally and a count check proves it's gone).
// Data: a walk-in started in the current hour on Badminton 2, named "E2E Window Walk-in". The test skips, with a reason,
// when the venue is closed or the current hour isn't bookable on that court (as needs-attention.spec.ts does).
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, E2E_PREFIX, logInAdmin, openFullDayTimeline, serviceClient, venueId } from './support/helpers.ts'

const WALK_IN = `${E2E_PREFIX} Window Walk-in`

async function removeBookings() {
  const service = serviceClient()
  const { error } = await service.from('bookings').delete().eq('guest_name', WALK_IN)
  if (error) throw error
  const left = await service.from('bookings').select('id', { count: 'exact', head: true }).eq('guest_name', WALK_IN)
  expect(left.count, `${WALK_IN} bookings left behind`).toBe(0)
}

test.describe.serial('timeline window around now', () => {
  test.beforeAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', await venueId()).throwOnError()
  })
  test.afterAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
  })

  test('Courts by hour opens windowed, toggles Show full day / Show around now, offers Jump to now, and is axe clean', async ({ page }) => {
    test.setTimeout(120_000)
    try {
      const admin = await createAdmin()
      await logInAdmin(page, admin.email, admin.password)
      await page.getByRole('button', { name: '+ Walk-in' }).click()
      const form = page.getByRole('form', { name: 'Walk-in booking' })
      const closed = page.getByText('The venue is closed today.')
      await expect(form.or(closed)).toBeVisible()
      test.skip(await closed.isVisible(), 'The venue is closed today, so no walk-in can be recorded and the timeline has no now line.')
      await form.getByLabel('Court').selectOption({ label: 'Badminton 2' })
      const nowOption = form.getByLabel('Start').locator('option', { hasText: '(now)' })
      test.skip((await nowOption.count()) === 0, 'The current hour is not bookable on Badminton 2 (closed or already taken).')
      await form.getByLabel('Start').selectOption({ label: ((await nowOption.textContent()) ?? '').trim() })
      await form.getByLabel('Customer name').fill(WALK_IN)
      await form.getByRole('button', { name: 'Record walk-in' }).click()
      await expect(page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed/ })).toBeVisible()

      const dayView = page.getByRole('region', { name: "Today's courts" })
      await openFullDayTimeline(dayView) // T42.5: the phone opens on Now & next
      const timeline = dayView.getByRole('region', { name: 'Courts by hour' })
      await expect(timeline).toBeVisible()
      await expect(timeline).toHaveClass(/timeline-windowed/)

      // The venue is open now (the walk-in started this hour), so the now line and Jump to now are there.
      await expect(timeline.getByRole('separator', { name: /^Now, \d{1,2}:\d{2} [AP]M$/ })).toBeVisible()
      await expect(dayView.getByRole('button', { name: 'Jump to now' })).toBeVisible()

      const toggle = dayView.getByRole('button', { name: 'Show full day', exact: true })
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      expect(await axeBothSchemes(page)).toEqual([])

      await toggle.click()
      const back = dayView.getByRole('button', { name: 'Show around now', exact: true })
      await expect(back).toHaveAttribute('aria-expanded', 'true')
      await expect(timeline).not.toHaveClass(/timeline-windowed/)
      expect(await axeBothSchemes(page)).toEqual([])

      await back.click()
      await expect(dayView.getByRole('button', { name: 'Show full day', exact: true })).toHaveAttribute('aria-expanded', 'false')
      await expect(timeline).toHaveClass(/timeline-windowed/)

      // On a phone only the picked court shows: the group is named exactly "Court".
      const switcher = dayView.getByRole('group', { name: 'Court', exact: true })
      if (await switcher.isVisible()) await switcher.getByRole('button', { name: 'Badminton 2', exact: true }).click()
      await expect(dayView.locator('.tl-block').filter({ hasText: WALK_IN }).first()).toBeVisible()

      const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      expect(overflow).toBeLessThanOrEqual(0)
    } finally {
      await removeBookings()
    }
  })
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
