// T37.2: an admin manages Rentals & Extras (add, reload, edit, turn off, delete). The player side is T37.3.
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, E2E_PREFIX, logInAdmin, serviceClient } from './support/helpers.ts'

// No booking uses these extras here, so no foreign-key order applies (booking_extras → venue_extras is restrict).
test.afterEach(async () => {
  const { error } = await serviceClient().from('venue_extras').delete().like('name', `${E2E_PREFIX}%`)
  if (error) throw error
})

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

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
