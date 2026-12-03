// T10.7: the dashboard's earnings section. A cash walk-in payment recorded today shows up in today's collected total;
// the period switch, the hours table and the daily chart read well, with no serious axe violations in light and dark.
// T11.14: with Plotline's booking fee at ₱10, a confirmed online booking paid today raises Total revenue by the court
// price plus the fee, Your earnings by the court price and Plotline fees by the fee.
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

const SPLIT_LABELS = ['Total revenue', 'Plotline fees', 'Your earnings'] as const

/** The amount on a row of the revenue split (the element whose whole text is a peso amount, not the change line). */
function splitAmount(page: Page, label: (typeof SPLIT_LABELS)[number]) {
  return page.getByRole('region', { name: 'Earnings' }).getByRole('list', { name: 'Revenue split' })
    .getByRole('listitem').filter({ hasText: label }).getByText(/^-?₱[\d,.]+$/)
}

async function splitAmounts(page: Page) {
  const amounts: Record<string, number> = {}
  for (const label of SPLIT_LABELS) amounts[label] = pesos(await splitAmount(page, label).textContent())
  return amounts
}

test('a walk-in paid today shows up in the collected total, and the earnings section reads well', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, '/admin')
  await openInsights(page)
  const earnings = page.getByRole('region', { name: 'Earnings' })
  // T40.9: it opens on This month, with the chart; on a desktop viewport the side column is no taller than the main one.
  await expect(earnings.getByRole('button', { name: 'This month', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(earnings.getByRole('group', { name: 'Collected per day chart' })).toBeVisible()
  await expect(earnings.getByRole('heading', { name: 'After Plotline fees', exact: true })).toBeVisible()
  const viewport = page.viewportSize()
  if (viewport && viewport.width >= 960) {
    const main = await earnings.locator('.revenue-main').boundingBox()
    const side = await earnings.locator('.revenue-side').boundingBox()
    expect(side!.height, 'the side column is no taller than the main one').toBeLessThanOrEqual(main!.height)
  }
  const openOverflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(openOverflow, 'the dashboard scrolls sideways on open').toBeLessThanOrEqual(0)
  await pressToday(page)
  const total = earnings.locator('.big-number').first()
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
  const total = earnings.locator('.big-number').first()

  await page.reload()
  // A reload opens on This month again: press Today (the first figure is then today's Collected).
  await pressToday(page)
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

  // This week: Monday to Sunday, with a labelled bar per day.
  await earnings.getByRole('button', { name: 'This week' }).click()
  await expect(earnings.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true')
  // T40.5: the revenue chart, and the same days in a table behind "Show as table" (closed until opened).
  await expect(earnings.getByRole('group', { name: 'Collected per day chart' })).toBeVisible()
  const table = earnings.getByRole('table', { name: 'Collected per day' })
  await expect(table).not.toBeVisible()
  await earnings.getByText('Show as table').click()
  await expect(table).toBeVisible()
  const bars = table.getByRole('row')
  await expect(bars).toHaveCount(8) // the header and 7 days
  await expect(bars.nth(1)).toContainText('Mon')
  expect(await axeViolations(page), 'earnings, this week').toEqual([])
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow, 'the dashboard scrolls sideways').toBeLessThanOrEqual(0)

  // T40.9: the month's data is cached, so the chart stays mounted and keeps its open state; close the table first.
  await earnings.getByText('Show as table').click()
  await expect(table).not.toBeVisible()
  // T40.5: this month shows the chart and the closed disclosure; axe clean (desktop and the 360px phone project).
  await earnings.getByRole('button', { name: 'This month' }).click()
  await expect(earnings.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true')
  await expect(earnings.getByRole('group', { name: 'Collected per day chart' })).toBeVisible()
  await expect(earnings.getByText('Show as table')).toBeVisible()
  await expect(earnings.getByRole('table', { name: 'Collected per day' })).not.toBeVisible()
  await expect(earnings.getByRole('heading', { name: 'Average per day' })).toBeVisible()
  await expect(earnings.getByRole('heading', { name: 'Your earnings after fees' })).toBeVisible()
  expect(await axeViolations(page), 'earnings, this month').toEqual([])
  const monthOverflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(monthOverflow, 'the dashboard scrolls sideways on the month view').toBeLessThanOrEqual(0)

  // T40.6: Insights > This month shows the booked hours heatmap (a table of day by hour) and courts ranked with an
  // All courts footer row, axe clean, and nothing makes the page scroll sideways (the heatmap scrolls inside its region).
  const heatmap = earnings.getByRole('table', { name: 'Booked hours by day and time' })
  await expect(earnings.getByRole('heading', { name: 'Booked hours by day and time' })).toBeVisible()
  await expect(heatmap).toBeVisible()
  await expect(heatmap.getByRole('rowheader')).toHaveCount(7)
  await expect(earnings.getByText(/^Unsold hours: /)).toBeVisible()
  const monthRanking = earnings.getByRole('table', { name: 'Courts ranked by occupancy' })
  await expect(monthRanking).toBeVisible()
  await expect(monthRanking.locator('tfoot').getByRole('row')).toContainText('All courts')
  await expect(earnings.getByText("Court revenue is the court price of the period's confirmed bookings by play date, not money collected.")).toBeVisible()
  expect(await axeViolations(page), 'earnings, heatmap and ranking').toEqual([])
  const insightsOverflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(insightsOverflow, 'the heatmap and ranking scroll the page sideways').toBeLessThanOrEqual(0)

  // A custom range that ends before it starts is caught before loading.
  await earnings.getByRole('button', { name: 'Custom range' }).click()
  await expect(earnings.getByRole('group', { name: 'From' })).toBeVisible()
}

test('a confirmed online booking paid today raises total revenue, your earnings and Plotline fees (T11.14)', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, '/admin')
  await openInsights(page)
  const earnings = page.getByRole('region', { name: 'Earnings' })
  await pressToday(page)
  const split = earnings.getByRole('list', { name: 'Revenue split' })
  await expect(split.getByRole('listitem')).toHaveCount(3)
  for (const label of SPLIT_LABELS) await expect(splitAmount(page, label)).toBeVisible()
  const before = await splitAmounts(page)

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
    await expect(split.getByRole('listitem')).toHaveCount(3)
    await expect.poll(async () => pesos(await splitAmount(page, 'Total revenue').textContent())).toBe(before['Total revenue'] + price + FEE)
    expect(pesos(await splitAmount(page, 'Your earnings').textContent())).toBe(before['Your earnings'] + price)
    expect(pesos(await splitAmount(page, 'Plotline fees').textContent())).toBe(before['Plotline fees'] + FEE)
    // T17.34: fees shown negative, rows in receipt order, Your earnings emphasized.
    await expect(splitAmount(page, 'Plotline fees')).toHaveText(/^-₱/)
    await expect(split.getByRole('listitem')).toHaveText([/Total revenue/, /Plotline fees/, /Your earnings/])
    await expect(split.getByRole('listitem').last()).toHaveClass(/split-total/)
    // Each row says how it compares with yesterday (T40.8: "N% vs yesterday", "the same as yesterday", or "nothing to
    // compare with yesterday").
    for (const label of SPLIT_LABELS) {
      await expect(split.getByRole('listitem').filter({ hasText: label })).toContainText(/(vs|as|with) yesterday/)
    }
    // The note explains the fee with the current fee.
    await expect(earnings.getByText(/₱10 per confirmed online booking, paid by the player/)).toBeVisible()
    // T40.9: Today has four figures and no chart, average or earnings-after-fees section.
    for (const name of ['Collected', 'Refunded', 'Net', 'Coming up']) await expect(earnings.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(earnings.getByRole('heading', { name: 'Average per day', exact: true })).toHaveCount(0)
    await expect(earnings.getByRole('heading', { name: 'Your earnings after fees', exact: true })).toHaveCount(0)

    expect(await axeViolations(page), 'earnings with the revenue split').toEqual([])
    const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    expect(overflow, 'the dashboard scrolls sideways').toBeLessThanOrEqual(0)
    // Every split row fits inside its After Plotline fees section (nothing clipped at 360px; T40.9).
    const card = await earnings.getByRole('heading', { name: 'After Plotline fees', exact: true }).locator('..').boundingBox()
    for (const label of SPLIT_LABELS) {
      const row = await split.getByRole('listitem').filter({ hasText: label }).boundingBox()
      expect(row!.x + row!.width, `${label} fits the card`).toBeLessThanOrEqual(card!.x + card!.width + 1)
    }
  } finally {
    await service.from('bookings').delete().eq('id', booking!.id).throwOnError()
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
