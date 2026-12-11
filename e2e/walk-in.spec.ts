// An admin records a walk-in from the dashboard; staff see the full name, players the first name only.
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, E2E_PREFIX, logInAdmin, openFullDayTimeline, serviceClient, venueDate, venueId } from './support/helpers.ts'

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

  // T49.2: the grid replaces the Court/Start/Hours selects. Take the last bookable hour on Badminton 4 (a priced button:
  // free or in progress; booked, closed and ended hours have no price in their name).
  const grid = form.getByRole('region', { name: 'Court times' })
  await expect(grid).toBeVisible()
  const free = grid.getByRole('button', { name: /^Badminton 4, .*₱/ })
  test.skip((await free.count()) === 0, 'No free start times left today on Badminton 4.')
  const slotName = (await free.last().getAttribute('aria-label')) ?? ''
  const hourLabel = slotName.match(/^Badminton 4, (\d+ [AP]M) – /)![1]
  await free.last().click()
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
  // The grid labels the row by its range ("9 PM – 10 PM"); the start hour comes from the walk-in grid button's name.
  const startHour = hourLabel
  await expect(page.getByRole('button', { name: new RegExp(`^Badminton 4, ${startHour} – \\d+ [AP]M( \\(next day\\))?, Booked by ${E2E_PREFIX}`) })).toBeDisabled()
  await expect(page.getByText('Walk-in', { exact: false })).toHaveCount(0)
})

// T49.2: one walk-in on two courts (create_walk_in_group). Both projects run this file against the same database, so each
// takes its own two courts (the grid's first priced button on each: free or in progress) and records under its own name.
const GROUP_COURTS: Record<string, [string, string]> = { desktop: ['Badminton 3', 'Badminton 4'], phone: ['Badminton 1', 'Badminton 2'] }

test('staff record one walk-in on two courts and see both bookings grouped', async ({ page }, testInfo) => {
  const [first, second] = GROUP_COURTS[testInfo.project.name]
  const guest = `${E2E_PREFIX} Walk-in Group ${testInfo.project.name}`
  const service = serviceClient()
  try {
    const admin = await createAdmin()
    await logInAdmin(page, admin.email, admin.password)
    await page.getByRole('button', { name: '+ Walk-in' }).click()
    const form = page.getByRole('form', { name: 'Walk-in booking' })
    const closed = page.getByText('The venue is closed today.')
    await expect(form.or(closed)).toBeVisible()
    test.skip(await closed.isVisible(), 'The venue is closed today, so no walk-in can be recorded.')

    const grid = form.getByRole('region', { name: 'Court times' })
    await expect(grid).toBeVisible()
    const firstFree = grid.getByRole('button', { name: new RegExp(`^${first}, .*₱`) }).first()
    const secondFree = grid.getByRole('button', { name: new RegExp(`^${second}, .*₱`) }).first()
    test.skip((await firstFree.count()) === 0 || (await secondFree.count()) === 0, `No free hour left today on ${first} and ${second}.`)
    const price = async (slot: typeof firstFree) => Number((((await slot.getAttribute('aria-label')) ?? '').match(/₱([\d,.]+)/)![1]).replace(/,/g, ''))
    const total = (await price(firstFree)) + (await price(secondFree))
    await firstFree.click()
    await secondFree.click()
    await expect(firstFree).toHaveAttribute('aria-pressed', 'true')
    await expect(secondFree).toHaveAttribute('aria-pressed', 'true')

    // One line per run under the grid, and the total (T49.2).
    const times = form.getByRole('list', { name: 'Walk-in times' }).getByRole('listitem')
    await expect(times).toHaveCount(2)
    await expect(times.filter({ hasText: first })).toHaveCount(1)
    await expect(times.filter({ hasText: second })).toHaveCount(1)
    await expect(form.getByText(`Total: ₱${total.toLocaleString('en-US')}`, { exact: true })).toBeVisible()
    await expect(form.getByLabel('Amount received')).toHaveValue(String(total))

    await form.getByLabel('Customer name').fill(guest)
    expect(await axeBothSchemes(page, 'form[aria-label="Walk-in booking"]'), 'open walk-in card').toEqual([])
    await form.getByRole('button', { name: 'Record walk-in' }).click()

    const status = page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed: 2 courts\./ })
    await expect(status).toBeVisible()
    const reference = (await status.textContent())!.match(/CB-[A-Z0-9]{6}/)![0]

    // Two confirmed walk-in bookings sharing one group, the lead being the confirmation's reference.
    const { data: rows } = await service.from('bookings').select('id, reference_code, court_id, status, source, booking_group_id').eq('guest_name', guest).throwOnError()
    expect(rows).toHaveLength(2)
    expect(new Set(rows!.map((r) => r.booking_group_id)).size).toBe(1)
    expect(rows!.every((r) => r.booking_group_id && r.status === 'confirmed' && r.source === 'walk_in')).toBe(true)
    expect(rows!.map((r) => r.reference_code)).toContain(reference)

    // Today's courts: a timeline block with the name on each court (DayView; on a phone one court shows at a time).
    const dayView = page.getByRole('region', { name: "Today's courts" })
    await openFullDayTimeline(dayView)
    const switcher = dayView.getByRole('group', { name: 'Court', exact: true })
    for (const court of [first, second]) {
      if (await switcher.isVisible()) await switcher.getByRole('button', { name: court, exact: true }).click()
      // Scoped to this court's column: on a phone every column stays in the DOM and the unselected ones are hidden by CSS.
      const column = dayView.getByRole('region', { name: 'Courts by hour' }).getByRole('group', { name: court, exact: true })
      await expect(column.locator('.tl-block').filter({ hasText: guest })).toBeVisible()
    }

    // Bookings: searching the reference finds the walk-in, and opening it shows the whole checkout with both bookings
    // (AdminBookingsPage opens a grouped booking in CheckoutContainer; multi-court-admin.spec.ts asserts the same panel).
    await page.goto(`/admin/bookings?q=${reference.toLowerCase().replace('cb-', '')}`)
    const row = page.getByRole('list', { name: 'Bookings' }).getByRole('button', { name: new RegExp(reference) })
    await expect(row.first()).toBeVisible()
    await row.first().click()
    const panel = page.getByRole('region', { name: `Checkout ${reference}` })
    await expect(panel.getByRole('list', { name: 'Bookings in this checkout' }).getByRole('listitem')).toHaveCount(2)
  } finally {
    // Foreign-key order: bookings first, then the group rows they pointed to.
    const { data: leftover } = await service.from('bookings').select('booking_group_id').eq('guest_name', guest)
    await service.from('bookings').delete().eq('guest_name', guest)
    const groupIds = [...new Set((leftover ?? []).map((b) => b.booking_group_id).filter((g): g is string => !!g))]
    if (groupIds.length) await service.from('booking_groups').delete().in('id', groupIds)
    const left = await service.from('bookings').select('id', { count: 'exact', head: true }).eq('guest_name', guest)
    expect(left.count, `${guest} bookings left behind`).toBe(0)
  }
})
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
