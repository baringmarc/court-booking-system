// An admin records a walk-in from the dashboard; staff see the full name, players the first name only.
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, openFullDayTimeline, serviceClient, venueDate, venueId } from './support/helpers.ts'

// T18.3: walk-ins are off by default and the database refuses them; turn them on for this file and put it back (workers: 1).
test.describe.serial('walk-ins on', () => {
  test.beforeAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', await venueId()).throwOnError()
  })
  test.afterAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
  })

test('an admin records a walk-in and the slot shows as booked on /book', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  // Today's collected total before the walk-in (T10.7), read on the Insights tab (T40.1).
  await page.getByRole('tab', { name: 'Insights' }).click()
  // T42.6: the first row of the earnings receipt is Collected (This month to date includes today).
  const collected = page.getByRole('region', { name: 'Earnings' }).getByRole('list', { name: 'Earnings receipt' })
    .getByRole('listitem').first().getByText(/^₱[\d,.]+$/).first()
  await expect(collected).toHaveText(/₱/)
  const pesos = (text: string | null) => Number((text ?? '').replace(/[^\d.]/g, ''))
  const before = pesos(await collected.textContent())
  await page.getByRole('tab', { name: 'Today' }).click()
  await page.getByRole('button', { name: '+ Walk-in' }).click()

  const form = page.getByRole('form', { name: 'Walk-in booking' })
  const closed = page.getByText('The venue is closed today.')
  await expect(form.or(closed)).toBeVisible() // wait for today's availability to load
  test.skip(await closed.isVisible(), 'The venue is closed today, so no walk-in can be recorded.')

  await form.getByLabel('Court').selectOption({ label: 'Badminton 4' })
  const start = form.getByLabel('Start')
  const options = start.locator('option:not([value=""])')
  test.skip((await options.count()) === 0, 'No free start times left today on Badminton 4.')
  const hourLabel = ((await options.last().textContent()) ?? '').replace(' (now)', '').trim()
  await start.selectOption({ index: await options.count() })
  await form.getByLabel('Customer name').fill(`${E2E_PREFIX} Walk-in`)
  const amount = Number(await form.getByLabel('Amount received').inputValue())
  await form.getByRole('button', { name: 'Record walk-in' }).click()
  await expect(page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed/ })).toBeVisible()

  const reference = (await page.getByRole('status').filter({ hasText: /Walk-in CB-/ }).textContent())!.match(/CB-[A-Z0-9]{6}/)![0]

  // Its cash payment is in today's earnings (T10.7): the total rises by exactly the amount received (Insights tab).
  await page.getByRole('tab', { name: 'Insights' }).click()
  await expect.poll(async () => pesos(await collected.textContent())).toBe(before + amount)
  await expect(page.getByRole('region', { name: 'Earnings' }).getByRole('list', { name: 'Collected by method' })).toContainText('Cash')

  // Staff see the full name in today's courts grid (T9.8), and its block (named with its reference, T40.4b) opens that booking.
  await page.getByRole('tab', { name: 'Today' }).click()
  const dayView = page.getByRole('region', { name: "Today's courts" })
  // (T40.2: a timeline block, not a table cell.) On a phone only the selected court shows: switch to Badminton 4.
  await openFullDayTimeline(dayView) // T42.5: the phone opens on Now & next; isVisible() below doesn't wait
  const switcher = dayView.getByRole('group', { name: 'Court', exact: true })
  if (await switcher.isVisible()) await switcher.getByRole('button', { name: 'Badminton 4', exact: true }).click()
  await expect(dayView.locator('.tl-block').filter({ hasText: `${E2E_PREFIX} Walk-in` }).first()).toBeVisible()
  await dayView.getByRole('link', { name: reference }).first().click()
  await expect(page.getByRole('button', { name: new RegExp(reference) })).toHaveAttribute('aria-pressed', 'true')

  // The public grid shows the slot as booked, with the first name only (the same for every caller).
  await page.goto(`/book?date=${venueDate(0)}&sport=badminton`)
  // The grid labels the row by its range ("9 PM – 10 PM"); the walk-in form shows only the start.
  const startHour = hourLabel.replace(' (next day)', '')
  await expect(page.getByRole('button', { name: new RegExp(`^Badminton 4, ${startHour} – \\d+ [AP]M( \\(next day\\))?, Booked by ${E2E_PREFIX}`) })).toBeDisabled()
  await expect(page.getByText('Walk-in', { exact: false })).toHaveCount(0)
})
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
