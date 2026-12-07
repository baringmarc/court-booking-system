// T10.7: the dashboard's earnings section. A cash walk-in payment recorded today shows up in today's collected total;
// the period switch, the hours table and the daily chart read well, with no serious axe violations in light and dark.
// T11.14, T42.6: with Plotline's booking fee at ₱10, a confirmed online booking paid today raises Collected by the court
// price plus the fee, Your earnings by the court price and Plotline fees by the fee (one receipt: Collected - Refunded -
// Plotline fees = Your earnings). T42.6: This week and This month run to today, Last month is the whole month before,
// and the chosen preset is in the URL (?view=insights&period=...).
import { AxeBuilder } from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, serviceClient, venueDate, venueId, setColorScheme } from './support/helpers.ts'

/** Serious or critical WCAG A/AA violations, in light and dark mode (the a11y spec's rule). */
async function axeViolations(page: Page) {
  const found: string[] = []
  for (const colorScheme of ['light', 'dark'] as const) {
    await setColorScheme(page, colorScheme)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    found.push(...results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${colorScheme} ${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`))
  }
  await page.emulateMedia({ colorScheme: null })
  return found
}

/** T40.1: Earnings sits on the dashboard's Insights tab (URL `?view=insights`, so a reload keeps it). */
async function openInsights(page: Page) {
  await page.getByRole('tab', { name: 'Insights' }).click()
  await expect(page.getByRole('tab', { name: 'Insights' })).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(/view=insights/)
}

/** T40.9: Earnings opens on This month; the figures of one day (and "yesterday") are on its Today button. */
async function pressToday(page: Page) {
  const earnings = page.getByRole('region', { name: 'Earnings' })
  await earnings.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(earnings.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(earnings.getByRole('group', { name: 'Collected per day chart' })).toHaveCount(0)
}

const pesos = (text: string | null) => Number((text ?? '').replace(/[^\d.]/g, ''))

// The venue's today (Asia/Manila), as the dashboard sees it. Month and week run from their first day to today, so on
// the 1st (or a Monday) This month (or This week) is one day long and has no chart; Last month always has one.
const TODAY = venueDate(0)
const [YEAR, MONTH, DAY] = TODAY.split('-').map(Number)
const WEEKDAY = new Date(`${TODAY}T00:00:00Z`).getUTCDay() // 0 = Sunday
const DAYS_IN_WEEK_SO_FAR = ((WEEKDAY + 6) % 7) + 1
const LAST_DAY_OF_MONTH = new Date(Date.UTC(YEAR, MONTH, 0)).getUTCDate()
const DAYS_IN_LAST_MONTH = new Date(Date.UTC(YEAR, MONTH - 1, 0)).getUTCDate()

const FEE = 10

// The fee is platform-wide: set it for this file only, and put it back (workers: 1, so nothing else runs meanwhile).
// Walk-ins carry no fee, so the walk-in test below is unaffected.
test.beforeAll(async () => {
  await serviceClient().from('platform_pricing').update({ booking_fee: FEE }).eq('id', true).throwOnError()
  // T18.3: the database refuses walk-ins while a venue's walk-ins are off (the default).
  await serviceClient().from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', await venueId()).throwOnError()
})
test.afterAll(async () => {
  await serviceClient().from('platform_pricing').update({ booking_fee: 0 }).eq('id', true).throwOnError()
  await serviceClient().from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
})

const RECEIPT_LABELS = ['Collected', 'Refunded', 'Plotline fees', 'Your earnings'] as const

function receipt(page: Page) {
  return page.getByRole('region', { name: 'Earnings' }).getByRole('list', { name: 'Earnings receipt' })
}

/** The amount on a row of the receipt (the element whose whole text is a peso amount, not the change line or the note). */
function receiptAmount(page: Page, label: (typeof RECEIPT_LABELS)[number]) {
  return receipt(page).getByRole('listitem').nth(RECEIPT_LABELS.indexOf(label)).getByText(/^[-\u2212]?₱[\d,.]+$/).first()
}

async function receiptAmounts(page: Page) {
  const amounts: Record<string, number> = {}
  for (const label of RECEIPT_LABELS) amounts[label] = pesos(await receiptAmount(page, label).textContent())
  return amounts
}

test('a walk-in paid today shows up in the collected total, and the earnings section reads well', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, '/admin')
  await openInsights(page)
  const earnings = page.getByRole('region', { name: 'Earnings' })
  // T42.6: it opens on This month, to date, as one receipt; with a chart once the month is more than a day old, and
  // then on a desktop viewport the side column is no taller than the main one.
  await expect(earnings.getByRole('button', { name: 'This month', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(earnings).toContainText('month to date')
  await expect(receipt(page).getByRole('listitem')).toHaveCount(4)
  await expect(receipt(page).getByRole('listitem')).toHaveText([/Collected/, /Refunded/, /Plotline fees/, /Your earnings/])
  await expect(earnings.getByRole('heading', { name: 'After Plotline fees', exact: true })).toHaveCount(0)
  if (DAY > 1) {
    await expect(earnings.getByRole('group', { name: 'Collected per day chart' })).toBeVisible()
    const viewport = page.viewportSize()
    if (viewport && viewport.width >= 960) {
      const main = await earnings.locator('.revenue-main').boundingBox()
      const side = await earnings.locator('.revenue-side').boundingBox()
      expect(side!.height, 'the side column is no taller than the main one').toBeLessThanOrEqual(main!.height)
    }
  }
  const openOverflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(openOverflow, 'the dashboard scrolls sideways on open').toBeLessThanOrEqual(0)
  await pressToday(page)
  const total = receiptAmount(page, 'Collected')
  await expect(total).toHaveText(/₱/)
  const before = pesos(await total.textContent())

  // A walk-in, recorded the way create_walk_in does: confirmed, with an approved cash payment received now. It's today
  // at 2 AM, outside opening hours, so it blocks nothing; it's removed at the end (and by teardown: tagged name).
  const service = serviceClient()
  const { data: court } = await service.from('courts').select('id').eq('name', 'Tennis Court').single().throwOnError()
  const day = venueDate(0)
  const reference = `CB-ERN${String(Date.now() % 1000).padStart(3, '0').replace(/[01]/g, '2')}`
  const { data: booking } = await service.from('bookings').insert({
    reference_code: reference, court_id: court!.id,
    guest_name: `${E2E_PREFIX} Walk-in cash`, source: 'walk_in', status: 'confirmed', total_amount: 1234,
    during: `[${day}T02:00:00+08:00,${day}T03:00:00+08:00)`,
  }).select('id').single().throwOnError()
  try {
    await service.from('payments').insert({
      booking_id: booking!.id, method: 'cash', amount: 1234, review_status: 'approved', reviewed_at: new Date().toISOString(),
    }).throwOnError()
    await checkEarnings(page, before, reference)
  } finally {
    // Removed here too (payments cascade), so the phone run can use the same slot.
    await service.from('bookings').delete().eq('id', booking!.id).throwOnError()
  }
})

/** Clicks an export button and returns the downloaded file's name and text. */
async function download(page: Page, button: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()])
  return { name: file.suggestedFilename(), text: await readFile((await file.path())!, 'utf8') }
}

async function checkEarnings(page: Page, before: number, reference: string) {
  const earnings = page.getByRole('region', { name: 'Earnings' })
  const total = receiptAmount(page, 'Collected')

  await page.reload()
  // The URL has no period yet, so a reload opens on This month again: press Today (the receipt is then today's).
  await pressToday(page)
  await expect(page).toHaveURL(/period=today/)
  await expect(total).toHaveText(/₱/)
  await expect.poll(async () => pesos(await total.textContent())).toBe(before + 1234)
  await expect(earnings.getByRole('list', { name: 'Collected by method' })).toContainText('Cash')
  // T40.6: courts ranked replaces the booked-hours split bars, for every period including Today.
  const ranking = earnings.getByRole('table', { name: 'Courts ranked by occupancy' })
  await expect(ranking).toBeVisible()
  await expect(ranking.locator('tfoot').getByRole('row')).toContainText('All courts')
  expect(await axeViolations(page), 'earnings, today').toEqual([])

  // CSV export (T10.8): today's bookings by play date, and today's payments; UTF-8 with a BOM, CRLF lines.
  // The dashboard's "Today" is the operating day; with the seeded 06:00–22:00 hours it's the calendar date.
  const today = venueDate(0)
  const bookings = await download(page, 'Export bookings (CSV)')
  expect(bookings.name).toBe(`bookings_${today}_to_${today}.csv`)
  expect(bookings.text.startsWith('\uFEFF"reference","court","sport","start (Asia/Manila)"')).toBe(true)
  expect(bookings.text).not.toContain('"phone"') // contact details are off by default
  // Confirmed until it has been played (2–3 AM today), then completed.
  expect(bookings.text).toMatch(new RegExp(`"${reference}","Tennis Court","Tennis","${today} 02:00","${today} 03:00","(Confirmed|Completed)","Walk-in","${E2E_PREFIX} Walk-in cash","1234","0"\r\n`))
  const payments = await download(page, 'Export payments (CSV)')
  expect(payments.name).toBe(`payments_${today}_to_${today}.csv`)
  expect(payments.text.split('\r\n')[0]).toBe('\uFEFF"booking reference","method","amount_php","reference number","received (Asia/Manila)","status","refund status","refund_amount_php","refund method","refunded on","refund reason"')
  expect(payments.text).toMatch(new RegExp(`"${reference}","Cash","1234","","${today} \\d{2}:\\d{2}","Accepted","","","","",""\r\n`))

  // T42.6: This week runs from Monday to today, compared with the same days of the week before. With a day or two
  // so far it is still a chart; on a Monday it is one day, laid out like Today (no chart), so the chart is checked from Tuesday.
  const pressed = (name: string) => earnings.getByRole('button', { name, exact: true })
  await pressed('This week').click()
  await expect(pressed('This week')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/view=insights/)
  await expect(page).toHaveURL(/period=week/)
  await expect(earnings).toContainText('week to date')
  await expect(receipt(page).getByRole('listitem')).toHaveCount(4)
  if (DAYS_IN_WEEK_SO_FAR > 1) await checkChart(page, { rows: DAYS_IN_WEEK_SO_FAR, toCome: WEEKDAY !== 0, firstDay: 'Mon' })

  // This month: the 1st to today.
  await pressed('This month').click()
  await expect(pressed('This month')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/period=month/)
  await expect(earnings).toContainText('month to date')
  if (DAY > 1) {
    await checkChart(page, { rows: DAY, toCome: DAY < LAST_DAY_OF_MONTH })
    await expect(earnings.getByRole('heading', { name: 'Average per day', exact: true })).toBeVisible()
    await expect(earnings.getByRole('heading', { name: 'Coming up', exact: true })).toBeVisible()
  }

  // Last month: the whole month before, never "to date" and never "To come".
  await pressed('Last month').click()
  await expect(pressed('Last month')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/period=last-month/)
  await expect(earnings).not.toContainText('to date')
  await expect(earnings.getByText('compared with', { exact: false })).toBeVisible()
  await checkChart(page, { rows: DAYS_IN_LAST_MONTH, toCome: false })
  await expect(earnings.getByRole('heading', { name: 'Average per day', exact: true })).toBeVisible()
  await expect(earnings.getByRole('heading', { name: 'Coming up', exact: true })).toBeVisible()

  // Rebooked weekly is a labelled figure with a toggletip: closed, then opened by a click and closed by Escape.
  const rebooked = earnings.getByRole('heading', { name: 'Rebooked weekly', exact: true }).locator('xpath=ancestor::section[1]')
  await expect(rebooked).toBeVisible()
  const rebookedTip = rebooked.getByRole('button', { name: 'About Rebooked weekly' })
  await expect(rebookedTip).toHaveAttribute('aria-expanded', 'false')
  await rebookedTip.click()
  await expect(rebookedTip).toHaveAttribute('aria-expanded', 'true')
  await expect(rebooked.getByText(/Same time next week/)).toBeVisible()
  const tipOverflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(tipOverflow, 'an open toggletip scrolls the dashboard sideways').toBeLessThanOrEqual(0)
  await page.keyboard.press('Escape')
  await expect(rebookedTip).toHaveAttribute('aria-expanded', 'false')

  // T40.6: the booked hours heatmap (a table of day by hour) and courts ranked with an All courts footer row, axe
  // clean, and nothing makes the page scroll sideways (the heatmap scrolls inside its region).
  const heatmap = earnings.getByRole('table', { name: 'Booked hours by day and time' })
  await expect(earnings.getByRole('heading', { name: 'Booked hours by day and time' })).toBeVisible()
  await expect(heatmap).toBeVisible()
  await expect(heatmap.getByRole('rowheader')).toHaveCount(7)
  await expect(earnings.getByText(/^Unsold hours: /)).toBeVisible()
  const monthRanking = earnings.getByRole('table', { name: 'Courts ranked by occupancy' })
  await expect(monthRanking).toBeVisible()
  await expect(monthRanking.locator('tfoot').getByRole('row')).toContainText('All courts')
  // T42.7: the two notes are toggletips in the column headers (no Sport column); the revenue note opens on click.
  await expect(monthRanking.getByRole('columnheader', { name: 'Sport' })).toHaveCount(0)
  // T44.1: on a phone the thead is hidden, so the note's button is the copy next to the "Courts ranked" heading.
  const isPhone = test.info().project.name === 'phone'
  const rankHead = earnings.getByRole('heading', { name: 'Courts ranked', exact: true }).locator('xpath=..')
  const revenueTip = (isPhone ? rankHead : monthRanking).getByRole('button', { name: 'About court revenue' })
  await revenueTip.click()
  await expect(revenueTip).toHaveAttribute('aria-expanded', 'true')
  await expect((isPhone ? rankHead : monthRanking).getByText("Court revenue is the court price of the period's confirmed bookings by play date, not money collected.")).toBeVisible()
  // T44.4 (F9): the revenue column says it counts by play date, and a caption says how it differs from Your earnings.
  await expect(earnings.getByText('Court revenue counts bookings by the day they are played; Your earnings above counts money received in the period.', { exact: true })).toBeVisible()
  if (isPhone) await expect(monthRanking.locator('tbody tr').first().locator('[data-label="Court revenue by play date"]')).toHaveCount(1)
  else await expect(monthRanking.getByRole('columnheader', { name: /^Court revenue by play date/ })).toBeVisible()
  await expect(earnings.getByText('Sorted by occupancy, then court revenue')).toBeVisible()
  await expect(earnings.getByText('Empty squares had no bookings.')).toBeVisible()
  // T42.7: at 360px the table stacks, so its region does not scroll sideways and the name and revenue show.
  if (test.info().project.name === 'phone') {
    const region = earnings.getByRole('region', { name: 'Courts ranked table' })
    const overflow = await region.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow, 'courts ranked scrolls sideways at 360px').toBeLessThanOrEqual(0)
    const firstRow = monthRanking.locator('tbody tr').first()
    await expect(firstRow.getByRole('rowheader')).toBeVisible()
    await expect(firstRow.getByText(/₱/).last()).toBeVisible()
    // T44.1 (F1): no scroll box on a phone: no inner vertical scroll, no border, every court row and All courts visible.
    const innerScroll = await region.evaluate((el) => el.scrollHeight - el.clientHeight)
    expect(innerScroll, 'courts ranked scrolls inside a box at 360px').toBeLessThanOrEqual(1)
    expect(await region.evaluate((el) => (globalThis as unknown as { getComputedStyle(e: unknown): { borderTopWidth: string } }).getComputedStyle(el).borderTopWidth)).toBe('0px')
    const bodyRows = monthRanking.locator('tbody tr')
    const rowCount = await bodyRows.count()
    expect(rowCount).toBeGreaterThan(0)
    for (let i = 0; i < rowCount; i++) {
      await bodyRows.nth(i).scrollIntoViewIfNeeded()
      await expect(bodyRows.nth(i)).toBeVisible()
    }
    const allCourts = monthRanking.locator('tfoot tr')
    await allCourts.scrollIntoViewIfNeeded()
    await expect(allCourts).toBeVisible()
    await expect(allCourts).toContainText('All courts')
  }
  expect(await axeViolations(page), 'earnings, heatmap and ranking').toEqual([])
  const insightsOverflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(insightsOverflow, 'the heatmap and ranking scroll the page sideways').toBeLessThanOrEqual(0)

  // The preset is in the URL, so a reload keeps it.
  await page.reload()
  await expect(pressed('Last month')).toHaveAttribute('aria-pressed', 'true')

  // A custom range is not put in the URL (view stays).
  await pressed('Custom range').click()
  await expect(pressed('Custom range')).toHaveAttribute('aria-pressed', 'true')
  await expect(earnings.getByRole('group', { name: 'From' })).toBeVisible()
  await expect(page).not.toHaveURL(/period=/)
  await expect(page).toHaveURL(/view=insights/)
}

/**
 * T40.5, T42.6: the revenue chart for a range of more than a day, and the same days in a table behind "Show as table"
 * (closed until opened) that lists the days up to today only. "To come" shades the days after today when `toCome`.
 */
async function checkChart(page: Page, { rows, toCome, firstDay }: { rows: number; toCome: boolean; firstDay?: string }) {
  const earnings = page.getByRole('region', { name: 'Earnings' })
  const chart = earnings.getByRole('group', { name: 'Collected per day chart' })
  await expect(chart).toBeVisible()
  await expect(chart.getByText('To come')).toHaveCount(toCome ? 1 : 0)
  if (toCome) await expect(chart.getByText('To come')).toBeVisible()
  const table = earnings.getByRole('table', { name: 'Collected per day' })
  await expect(table).not.toBeVisible()
  await earnings.getByText('Show as table').click()
  await expect(table).toBeVisible()
  await expect(table.getByRole('row')).toHaveCount(rows + 1) // the header and the days up to today
  if (firstDay) await expect(table.getByRole('row').nth(1)).toContainText(firstDay)
  expect(await axeViolations(page), 'earnings chart').toEqual([])
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow, 'the dashboard scrolls sideways').toBeLessThanOrEqual(0)
  // Close it again, so the next period starts from a closed disclosure.
  await earnings.getByText('Show as table').click()
  await expect(table).not.toBeVisible()
}

test('a confirmed online booking paid today raises Collected, your earnings and Plotline fees, and the receipt adds up (T11.14, T42.6)', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, '/admin')
  await openInsights(page)
  const earnings = page.getByRole('region', { name: 'Earnings' })
  await pressToday(page)
  await expect(receipt(page).getByRole('listitem')).toHaveCount(4)
  for (const label of RECEIPT_LABELS) await expect(receiptAmount(page, label)).toBeVisible()
  const before = await receiptAmounts(page)

  // An online booking, as create_booking and the PayMongo webhook leave it: the fee snapshotted on insert (the
  // trigger), confirmed, with an approved PayMongo payment of the amount due received now. Today at 3 AM, outside
  // opening hours, so it blocks nothing; removed at the end (and by teardown: tagged name).
  const service = serviceClient()
  const { data: court } = await service.from('courts').select('id').eq('name', 'Tennis Court').single().throwOnError()
  const day = venueDate(0)
  const price = 777
  const reference = `CB-FEE${String(Date.now() % 1000).padStart(3, '0').replace(/[01]/g, '2')}`
  const { data: booking } = await service.from('bookings').insert({
    reference_code: reference, court_id: court!.id,
    guest_name: `${E2E_PREFIX} Online fee`, guest_email: 'e2e-online-fee@example.com', source: 'online', status: 'confirmed',
    total_amount: price, during: `[${day}T03:00:00+08:00,${day}T04:00:00+08:00)`,
  }).select('id, booking_fee, amount_due').single().throwOnError()
  try {
    expect(Number(booking!.booking_fee)).toBe(FEE)
    expect(Number(booking!.amount_due)).toBe(price + FEE)
    const stamp = Date.now()
    await service.from('payments').insert({
      booking_id: booking!.id, method: 'paymongo', amount: price + FEE, review_status: 'approved',
      reviewed_at: new Date().toISOString(), provider_payment_id: `pay_e2e_fee_${stamp}`, provider_source: 'gcash',
    }).throwOnError()

    await page.reload()
    await pressToday(page)
    await expect(receipt(page).getByRole('listitem')).toHaveCount(4)
    await expect.poll(async () => pesos(await receiptAmount(page, 'Collected').textContent())).toBe(before.Collected + price + FEE)
    const after = await receiptAmounts(page)
    expect(after['Your earnings']).toBe(before['Your earnings'] + price)
    expect(after['Plotline fees']).toBe(before['Plotline fees'] + FEE)
    // One receipt that adds up: Collected - Refunded - Plotline fees = Your earnings (the amounts are shown unsigned here).
    expect(Math.round((after.Collected - after.Refunded - after['Plotline fees']) * 100) / 100).toBe(after['Your earnings'])
    // Fees (and any refund) are shown negative, rows are in receipt order and Your earnings is emphasized.
    await expect(receiptAmount(page, 'Plotline fees')).toHaveText(/^[-\u2212]₱/)
    await expect(receipt(page).getByRole('listitem')).toHaveText([/Collected/, /Refunded/, /Plotline fees/, /Your earnings/])
    await expect(receipt(page).getByRole('listitem').last()).toHaveClass(/split-total/)
    // One change line for the card (T40.8: "N% vs yesterday", "the same as yesterday" or "nothing to compare with yesterday").
    await expect(earnings.locator('.change-line')).toHaveCount(1)
    await expect(earnings.locator('.change-line')).toContainText(/(vs|as|with) yesterday/)
    // T42.6: Today has the receipt and Coming up, and none of the old headings.
    await expect(earnings.getByRole('heading', { name: 'Coming up', exact: true })).toBeVisible()
    for (const name of ['Average per day', 'Your earnings after fees', 'After Plotline fees', 'Net', 'Collected', 'Refunded']) {
      await expect(earnings.getByRole('heading', { name, exact: true }), name).toHaveCount(0)
    }
    await expect(earnings.getByText('Total revenue', { exact: true })).toHaveCount(0)

    // F25: the fee note is behind an info button: it opens on a click and closes on Escape.
    const feeTip = earnings.getByRole('button', { name: 'About Plotline fees' })
    await expect(feeTip).toHaveAttribute('aria-expanded', 'false')
    await feeTip.click()
    await expect(feeTip).toHaveAttribute('aria-expanded', 'true')
    await expect(earnings.getByText(/₱10 per confirmed online booking, paid by the player/)).toBeVisible()
    expect(await axeViolations(page), 'earnings with the receipt and the fee note open').toEqual([])
    const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    expect(overflow, 'the dashboard scrolls sideways').toBeLessThanOrEqual(0)
    await page.keyboard.press('Escape')
    await expect(feeTip).toHaveAttribute('aria-expanded', 'false')
    // A click outside closes it too.
    await feeTip.click()
    await expect(feeTip).toHaveAttribute('aria-expanded', 'true')
    await earnings.getByRole('heading', { name: 'Earnings', level: 2 }).click()
    await expect(feeTip).toHaveAttribute('aria-expanded', 'false')

    // Every receipt row fits inside the receipt (nothing clipped at 360px).
    const list = await receipt(page).boundingBox()
    for (const row of await receipt(page).getByRole('listitem').all()) {
      const box = await row.boundingBox()
      expect(box!.x + box!.width, 'a receipt row fits the receipt').toBeLessThanOrEqual(list!.x + list!.width + 1)
    }
  } finally {
    await service.from('bookings').delete().eq('id', booking!.id).throwOnError()
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
