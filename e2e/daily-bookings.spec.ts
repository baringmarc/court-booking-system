// T48.1: Reports > Daily bookings. An owner sees the confirmed bookings PLAYED on a venue-local day (by when the slot
// starts, never when it was booked), the day's receipt, and can step to a past day. The Statement tab stays the default
// for /admin/statement and the invoice email's ?invoice= link.
// Local stack only. Each project makes its own venue (its own court) and its own hour; the venue's bookings, payments
// and refunds are removed in FK order in `finally`.
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { addVenueStaff, axeBothSchemes, createPlayer, createVenue, deleteVenue, E2E_PREFIX, serviceClient, venueDate } from './support/helpers.ts'

/** "2026-12-11" as the page's heading shows it: "Fri, Dec 11" (en-PH, the calendar date itself). */
const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))

test('an owner reads the bookings played on a day, with the receipt, and steps back a day', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  // Its own venue and court per project, and its own hour (7 AM or 9 AM, two hours long, all before noon).
  const venue = await createVenue(`daily-${testInfo.project.name}`)
  const service = serviceClient()
  const hour = phone ? 9 : 7
  const pad = (n: number) => String(n).padStart(2, '0')
  const range = (date: string, from: number, to: number) => `[${date}T${pad(from)}:00:00+08:00,${date}T${pad(to)}:00:00+08:00)`
  // CB- plus six of A-H J-N P-Z 2-9; the project letter keeps the two runs apart.
  const code = (n: number) => `CB-DLY${phone ? 'P' : 'D'}${n}${n}`
  const today = venueDate(0)
  const tomorrow = venueDate(1)
  const yesterday = venueDate(-1)
  // The booking fee is platform-wide and a trigger sets bookings.booking_fee from it for online bookings (walk-ins get 0),
  // so set it for this test and put back what was there (workers: 1, so nothing else runs meanwhile).
  const { data: pricing } = await service.from('platform_pricing').select('booking_fee').eq('id', true).single().throwOnError()
  const before = Number(pricing!.booking_fee)
  await service.from('platform_pricing').update({ booking_fee: 10 }).eq('id', true).throwOnError()
  const names = { today: `${E2E_PREFIX} Daily Today`, tomorrow: `${E2E_PREFIX} Daily Tomorrow`, past: `${E2E_PREFIX} Daily Past` }
  try {
    const { data: court } = await service.from('courts').select('id').eq('venue_id', venue.id).single().throwOnError()
    async function booking(ref: string, date: string, guest: string, fee: number, amount: number) {
      const { data } = await service.from('bookings').insert({
        venue_id: venue.id, reference_code: ref, court_id: court!.id, guest_name: guest, source: fee > 0 ? 'online' : 'walk_in', status: 'confirmed',
        total_amount: amount - fee, booking_fee: fee, during: range(date, hour, hour + 2),
      }).select('id').single().throwOnError()
      await service.from('payments').insert({
        booking_id: data!.id, method: 'cash', amount, review_status: 'approved', reviewed_at: new Date().toISOString(),
      }).throwOnError()
      return data!.id
    }
    // Played today (fee 10, paid 710), booked today but played tomorrow, and played yesterday (paid 300, no fee).
    await booking(code(2), today, names.today, 10, 710)
    await booking(code(3), tomorrow, names.tomorrow, 10, 710)
    await booking(code(4), yesterday, names.past, 0, 300)

    const owner = await createPlayer('daily-owner')
    await addVenueStaff(venue.id, owner.id, 'owner')
    await page.goto(`${venue.url}/admin/login`)
    await page.getByLabel('Email').fill(owner.email)
    await page.getByLabel('Password').fill(owner.password)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible()

    // Reports opens on Statement; Daily bookings is the second tab.
    await page.goto(`${venue.url}/admin/reports`)
    await expect(page.getByRole('heading', { level: 1, name: 'Reports', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Statement', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: 'Daily bookings', exact: true }).click()
    await expect(page).toHaveURL(/tab=daily/)
    await expect(page.getByRole('tab', { name: 'Daily bookings', exact: true })).toHaveAttribute('aria-selected', 'true')

    // Today: the booking played today is there; the one only booked today for tomorrow is not.
    const dailyList = page.getByRole('list', { name: 'Daily bookings', exact: true })
    await expect(page.getByRole('heading', { level: 2, name: dayLabel(today) })).toBeVisible()
    const row = dailyList.getByRole('listitem').filter({ hasText: names.today })
    await expect(row).toHaveCount(1)
    await expect(row).toContainText(code(2))
    await expect(row).toContainText(`${venue.court} · ${hour}:00–${hour + 2}:00 AM`)
    await expect(row).toContainText('₱710.00')
    await expect(row).not.toContainText('Walk-in')
    await expect(row).toContainText('Cash')
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.tomorrow })).toHaveCount(0)
    await expect(dailyList.getByRole('listitem')).toHaveCount(1)
    await expect(page.getByText('1 booking · 2 court-hours', { exact: true })).toBeVisible()
    // Collected 710 - Refunded 0 - Plotline fees 10 = Your earnings 700.
    const receipt = page.getByRole('list', { name: 'Daily bookings receipt', exact: true })
    await expect(receipt.getByRole('listitem')).toHaveCount(4)
    await expect(receipt.getByRole('listitem').nth(0)).toContainText(/₱710/)
    await expect(receipt.getByRole('listitem').nth(2)).toContainText(/₱10/)
    await expect(receipt.getByRole('listitem').nth(3)).toContainText(/₱700/)
    await expect(page.getByText('Counted by play date, so these can differ from Insights, which counts payments by the day they were made.')).toBeVisible()
    await expect(page.getByRole('button', { name: /next day/i })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveCount(0)

    // Accessible, and no sideways scroll (the phone project is 360px wide).
    expect(await axeBothSchemes(page), 'daily bookings, today').toEqual([])
    const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    expect(overflow, 'daily bookings scrolls sideways').toBeLessThanOrEqual(0)

    // Previous day: yesterday's booking replaces today's; Today comes back.
    await page.getByRole('button', { name: /previous day/i }).click()
    await expect(page).toHaveURL(new RegExp(`date=${yesterday}`))
    await expect(page.getByRole('heading', { level: 2, name: dayLabel(yesterday) })).toBeVisible()
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.past })).toHaveCount(1)
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.today })).toHaveCount(0)
    await expect(receipt.getByRole('listitem').nth(0)).toContainText(/₱300/)
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.past })).toContainText('Walk-in')
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue(yesterday)
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue(today)
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.today })).toHaveCount(1)

    // A link straight to a day; a future day reads as today.
    await page.goto(`${venue.url}/admin/reports?tab=daily&date=${yesterday}`)
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.past })).toHaveCount(1)
    await page.goto(`${venue.url}/admin/reports?tab=daily&date=${tomorrow}`)
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue(today)
    await expect(dailyList.getByRole('listitem').filter({ hasText: names.today })).toHaveCount(1)

    // The Statement still opens by its own links.
    await page.goto(`${venue.url}/admin/statement`)
    await expect(page.getByRole('tab', { name: 'Statement', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('region', { name: /amount due/i })).toBeVisible()
    await page.goto(`${venue.url}/admin/reports?invoice=00000000-0000-4000-8000-000000000000`)
    await expect(page.getByRole('tab', { name: 'Statement', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('region', { name: /amount due/i })).toBeVisible()

    // Arrow keys move between the tabs.
    await page.getByRole('tab', { name: 'Statement', exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name: 'Daily bookings', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tab', { name: 'Daily bookings', exact: true })).toBeFocused()
  } finally {
    await service.from('platform_pricing').update({ booking_fee: before }).eq('id', true)
    // Payments, then bookings, then the venue (the court, hours and settings go in deleteVenue).
    const { data: bookings } = await service.from('bookings').select('id').eq('venue_id', venue.id)
    const ids = (bookings ?? []).map((b) => b.id)
    if (ids.length) {
      await service.from('refunds').delete().in('booking_id', ids)
      await service.from('payments').delete().in('booking_id', ids)
    }
    await service.from('bookings').delete().eq('venue_id', venue.id)
    await deleteVenue(venue.id)
    const left = await service.from('bookings').select('id', { count: 'exact', head: true }).eq('venue_id', venue.id)
    expect(left.count, 'the e2e bookings were removed').toBe(0)
    const { count } = await service.from('venues').select('id', { count: 'exact', head: true }).eq('id', venue.id)
    expect(count, 'the e2e venue was removed').toBe(0)
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
