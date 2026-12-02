// T40.3: a court that is booked right now shows In use, with the booker's name, on its live card (SPEC §7 /admin).
// The booking is a walk-in started in the current hour (the only helper path that can book the hour in progress).
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, serviceClient, setColorScheme, venueId } from './support/helpers.ts'

// Walk-ins are off by default (T18.3); turn them on for this file and put it back (workers: 1).
test.describe.serial('live court cards', () => {
  test.beforeAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', await venueId()).throwOnError()
  })
  test.afterAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
  })

  // The walk-in holds the current hour, so remove it after each project's run (bookings first; payments cascade) and
  // check it's gone: the phone project books the same court next. Global teardown is the backstop.
  test.afterEach(async () => {
    const service = serviceClient()
    const { error } = await service.from('bookings').delete().like('guest_name', `${E2E_PREFIX} Live Card%`)
    if (error) throw error
    const left = await service.from('bookings').select('id', { count: 'exact', head: true }).like('guest_name', `${E2E_PREFIX} Live Card%`)
    expect(left.count, 'E2E live-card bookings left behind').toBe(0)
  })

  test('a court booked right now shows In use with the booker name', async ({ page }) => {
    const admin = await createAdmin()
    await logInAdmin(page, admin.email, admin.password)
    await page.getByRole('button', { name: '+ Walk-in' }).click()
    const form = page.getByRole('form', { name: 'Walk-in booking' })
    const closed = page.getByText('The venue is closed today.')
    await expect(form.or(closed)).toBeVisible()
    test.skip(await closed.isVisible(), 'The venue is closed today, so no walk-in can be recorded.')

    await form.getByLabel('Court').selectOption({ label: 'Badminton 4' })
    // The slot in progress is labelled "(now)" (WalkInForm); without it the court has nothing bookable for this hour.
    const nowOption = form.getByLabel('Start').locator('option', { hasText: '(now)' })
    test.skip((await nowOption.count()) === 0, 'The current hour is not bookable on Badminton 4 (closed or already taken).')
    await form.getByLabel('Start').selectOption({ label: ((await nowOption.textContent()) ?? '').trim() })
    await form.getByLabel('Customer name').fill(`${E2E_PREFIX} Live Card`)
    await form.getByRole('button', { name: 'Record walk-in' }).click()
    await expect(page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed/ })).toBeVisible()

    const region = page.getByRole('region', { name: 'Court status' })
    // The cards are <article>s in the region, which scrolls sideways on a phone: bring Badminton 4's into view.
    const card = region.locator('article').filter({ has: page.getByRole('heading', { level: 3, name: 'Badminton 4', exact: true }) })
    await card.scrollIntoViewIfNeeded()
    await expect(card.getByText('In use', { exact: true })).toBeVisible()
    await expect(card.getByText(`${E2E_PREFIX} Live Card`)).toBeVisible()

    for (const colorScheme of ['light', 'dark'] as const) {
      await setColorScheme(page, colorScheme)
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect(
        results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => `${colorScheme} ${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
        'dashboard with live court cards',
      ).toEqual([])
    }
    await page.emulateMedia({ colorScheme: null })
  })
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
