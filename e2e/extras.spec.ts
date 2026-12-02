// T37.2: an admin manages Rentals & Extras (add, reload, edit, turn off, delete).
// T37.3: a player adds extras at checkout (the total shows them, the booking keeps them), and an extra with a limit of 1
// can't be taken twice at the same time. Demo venue; the extras are service-inserted and tagged E2E, the guest bookings
// are tagged E2E too, and each test removes both in foreign-key order (booking_extras cascade with their bookings; the
// restrict from booking_extras to venue_extras means the bookings go first). Desktop and 360px.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, E2E_PREFIX, logInAdmin, pickFirstFreeSlot, serviceClient, uniqueEmail, venueDate, venueId } from './support/helpers.ts'

const GUEST = `${E2E_PREFIX} Extras Guest`

// Bookings first (their booking_extras cascade), then the extras; both are checked gone.
test.afterEach(async () => {
  const service = serviceClient()
  const { error: bookingsError } = await service.from('bookings').delete().like('guest_name', `${GUEST}%`)
  if (bookingsError) throw bookingsError
  const { error } = await service.from('venue_extras').delete().like('name', `${E2E_PREFIX}%`)
  if (error) throw error
  const { count: extras } = await service.from('venue_extras').select('id', { count: 'exact', head: true }).like('name', `${E2E_PREFIX}%`)
  const { count: bookings } = await service.from('bookings').select('id', { count: 'exact', head: true }).like('guest_name', `${GUEST}%`)
  expect({ extras, bookings }, 'the test data is removed').toEqual({ extras: 0, bookings: 0 })
})

const peso = (amount: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount)

/** Inserts E2E-tagged pickleball extras for the demo venue and returns their rows. */
async function createExtras(rows: { name: string; price: number; price_unit: 'per_hour' | 'per_booking'; stock: number | null }[]) {
  const venue_id = await venueId()
  const { data, error } = await serviceClient().from('venue_extras')
    .insert(rows.map((r, i) => ({ ...r, venue_id, sports: ['pickleball' as const], sort_order: i })))
    .select('id, name')
  if (error) throw error
  return data
}

/** The value next to a fact label on the checkout card. */
const fact = (page: Page, label: string) => page.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]')

const step = (page: Page, verb: 'Increase' | 'Decrease', name: string) => page.getByRole('button', { name: `${verb} ${name}`, exact: true })

async function reserveAsGuest(page: Page) {
  await page.getByLabel('Name').fill(GUEST)
  await page.getByLabel('Email').fill(uniqueEmail('extras'))
  await page.getByLabel('Mobile number', { exact: true }).fill('0917 000 3838')
  await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()
}

test('an admin adds, edits, turns off and deletes an extra, and it survives a reload', async ({ page }) => {
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password)
  const nav = page.getByRole('navigation', { name: 'Admin', exact: true })
  const trigger = page.getByRole('button', { name: 'Open navigation' })
  if (await trigger.isVisible()) await trigger.click()
  await nav.getByRole('link', { name: 'Rentals & Extras', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/extras$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Rentals & Extras' })).toBeVisible()

  const name = `${E2E_PREFIX} Paddle ${Date.now()}`
  const add = page.getByRole('form', { name: 'New extra' })
  await expect(add).toBeVisible()
  await add.getByLabel('Name').fill(name)
  await add.getByLabel('Price').fill('150')
  await add.getByLabel('Charged').selectOption({ label: 'Per hour' })
  await add.getByLabel('How many do you have?').fill('4')

  expect(await axeBothSchemes(page), 'the page with the add form open').toEqual([])
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)

  await add.getByRole('button', { name: 'Add extra' }).click()
  const row = page.getByRole('listitem').filter({ hasText: name })
  await expect(row).toBeVisible()
  await expect(row).toContainText('₱150 per hour')
  await expect(row).toContainText('Limit 4')

  await page.reload()
  await expect(row).toBeVisible()

  await row.getByRole('button', { name: `Edit ${name}` }).click()
  const edit = page.getByRole('form', { name: `Edit ${name}` })
  await edit.getByLabel('Charged').selectOption({ label: 'Per booking' })
  await edit.getByRole('button', { name: 'Save extra' }).click()
  await expect(row).toContainText('₱150 per booking')

  await row.getByRole('button', { name: `Edit ${name}` }).click()
  await page.getByRole('form', { name: `Edit ${name}` }).getByRole('switch', { name: 'Offered to players' }).click()
  await page.getByRole('form', { name: `Edit ${name}` }).getByRole('button', { name: 'Save extra' }).click()
  await expect(row).toContainText('Off')

  page.once('dialog', (d) => d.accept())
  await row.getByRole('button', { name: `Delete ${name}` }).click()
  await expect(row).toHaveCount(0)
})

test('a player adds 2 paddles (per hour) and a can of balls (per booking), sees the total, and the booking keeps them', async ({ page }) => {
  const stamp = Date.now()
  const paddle = `${E2E_PREFIX} Paddle ${stamp}`
  const balls = `${E2E_PREFIX} Balls ${stamp}`
  await createExtras([
    { name: paddle, price: 50, price_unit: 'per_hour', stock: 5 },
    { name: balls, price: 80, price_unit: 'per_booking', stock: null },
  ])
  const { data: pricing, error } = await serviceClient().from('platform_pricing').select('booking_fee').single()
  if (error) throw error
  const fee = Number(pricing.booking_fee)

  const slotName = await pickFirstFreeSlot(page, { date: venueDate(14), sport: 'pickleball', court: 'Pickleball 1' })
  const courtPrice = Number(slotName.match(/₱([\d,]+(?:\.\d+)?)$/)![1].replaceAll(',', ''))
  const section = page.getByRole('heading', { level: 2, name: 'Add extras (optional)' })
  await expect(section).toBeVisible()
  const paddleItem = page.getByRole('listitem').filter({ hasText: paddle })
  const ballsItem = page.getByRole('listitem').filter({ hasText: balls })
  await expect(paddleItem).toContainText('₱50 / hour')
  await expect(ballsItem).toContainText('₱80 each')
  await expect(page.locator('dt', { hasText: /^Extras$/ })).toHaveCount(0)

  await step(page, 'Increase', paddle).click()
  await step(page, 'Increase', paddle).click()
  await step(page, 'Increase', balls).click()
  await expect(page.getByLabel(`${paddle} quantity`, { exact: true })).toHaveText('2')
  await expect(page.getByLabel(`${balls} quantity`, { exact: true })).toHaveText('1')
  // One hour played: 2 paddles x ₱50 x 1 hour, plus one can of balls at ₱80.
  const extrasTotal = 2 * 50 * 1 + 80
  await expect(fact(page, 'Extras')).toHaveText(peso(extrasTotal))
  await expect(fact(page, 'Court price')).toHaveText(peso(courtPrice))
  await expect(fact(page, 'Total')).toHaveText(peso(courtPrice + extrasTotal + fee))

  expect(await axeBothSchemes(page), 'checkout with the extras section').toEqual([])
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 'no horizontal overflow').toBeLessThanOrEqual(0)

  await reserveAsGuest(page)
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
  await expect(page).toHaveURL(/\/booking\/CB-[A-Z0-9]{6}/)
  const reference = new URL(page.url()).pathname.split('/').pop()!

  // T37.5: the booking page shows the extras: the Extras fact, one list item per extra, and the Total from the data.
  await expect(page.getByRole('heading', { level: 2, name: 'Pickleball 1' })).toBeVisible()
  await expect(fact(page, 'Extras')).toHaveText(peso(extrasTotal))
  await expect(fact(page, 'Court price')).toHaveText(peso(courtPrice))
  await expect(fact(page, 'Total')).toHaveText(peso(courtPrice + extrasTotal + fee))
  const extrasList = page.getByRole('list', { name: 'Extras', exact: true })
  await expect(extrasList).toBeVisible()
  await expect(extrasList.getByRole('listitem')).toHaveCount(2)
  await expect(extrasList.getByRole('listitem').filter({ hasText: paddle })).toHaveText(`${paddle} × 2 · ${peso(100)}`)
  await expect(extrasList.getByRole('listitem').filter({ hasText: balls })).toHaveText(`${balls} × 1 · ${peso(80)}`)
  expect(await axeBothSchemes(page), 'the booking page with extras').toEqual([])
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 'the booking page has no horizontal overflow').toBeLessThanOrEqual(0)

  const service = serviceClient()
  const { data: booking, error: bookingError } = await service.from('bookings').select('id').eq('reference_code', reference).single()
  if (bookingError) throw bookingError
  const { data: kept, error: keptError } = await service.from('booking_extras').select('name, quantity, price_unit, amount').eq('booking_id', booking.id)
  if (keptError) throw keptError
  expect(kept?.map((k) => ({ name: k.name, quantity: Number(k.quantity), price_unit: k.price_unit, amount: Number(k.amount) })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: balls, quantity: 1, price_unit: 'per_booking', amount: 80 },
    { name: paddle, quantity: 2, price_unit: 'per_hour', amount: 100 },
  ])

  // T37.5: staff see the same extras in the booking's panel. The unpaid booking isn't in the review queue, so the
  // search (which looks through every booking and opens a single match in the panel) finds it by its reference.
  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, '/admin/bookings')
  const search = page.getByRole('searchbox', { name: 'Search' })
  await search.fill(reference)
  await search.press('Enter')
  const panel = page.getByRole('region', { name: `Booking ${reference}` })
  await expect(panel).toBeVisible()
  await expect(panel.locator('dt', { hasText: /^Extras$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText(peso(extrasTotal))
  const staffList = panel.getByRole('list', { name: 'Extras', exact: true })
  await expect(staffList.getByRole('listitem')).toHaveCount(2)
  await expect(staffList.getByRole('listitem').filter({ hasText: paddle })).toHaveText(`${paddle} × 2 · ${peso(100)}`)
  await expect(staffList.getByRole('listitem').filter({ hasText: balls })).toHaveText(`${balls} × 1 · ${peso(80)}`)
})

test('a second booking at the same time cannot take a trainer with a limit of 1', async ({ page }) => {
  const trainer = `${E2E_PREFIX} Trainer ${Date.now()}`
  await createExtras([{ name: trainer, price: 200, price_unit: 'per_booking', stock: 1 }])
  const date = venueDate(15)

  // First booking: Pickleball 1 with the trainer.
  const first = await pickFirstFreeSlot(page, { date, sport: 'pickleball', court: 'Pickleball 1' })
  await step(page, 'Increase', trainer).click()
  await reserveAsGuest(page)
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()

  // Second booking: Pickleball 2 at the same time, asking for the same trainer.
  const time = first.split(', ')[1]
  await page.goto(`/book?date=${date}&sport=pickleball`)
  const slot = page.getByRole('button', { name: new RegExp(`^Pickleball 2, ${time}, .*₱`) })
  await expect(slot).toBeVisible()
  await slot.click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible()
  await step(page, 'Increase', trainer).click()
  await reserveAsGuest(page)

  const message = `Sorry, ${trainer} is fully booked at that time. Remove it or pick another time.`
  await expect(page.getByRole('alert')).toContainText(message)
  // The choices stay; removing the trainer lets the booking through.
  await expect(page.getByLabel(`${trainer} quantity`, { exact: true })).toHaveText('1')
  expect(await axeBothSchemes(page), 'checkout with the error').toEqual([])
  await step(page, 'Decrease', trainer).click()
  await reserveAsGuest(page)
  await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
