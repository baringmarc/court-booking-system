// T57.3, from its review: pressing the header's links while choosing keeps the day and the picks. Writes nothing.
import { expect, test } from '@playwright/test'
import { pickDate, venueDate } from './support/helpers.ts'

test('Book in the header keeps the chosen day and times, and only scrolls to them', async ({ page }) => {
  const day = venueDate(16)
  await page.goto('/')
  await pickDate(page, page, 'Date', day)
  const slot = page.getByRole('button', { name: /^Badminton 1, .*₱/ }).first()
  await slot.click()
  const bar = page.getByRole('region', { name: 'Your selection', exact: true })
  await expect(bar).toBeVisible()

  await page.evaluate('window.scrollTo(0, 0)')
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Book', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/book\\?.*date=${day}`))
  await expect.poll(async () => (await page.getByRole('heading', { level: 2, name: 'Book a court', exact: true }).boundingBox())?.y).toBeLessThan(100)
  await expect(slot).toHaveAttribute('aria-pressed', 'true')
  await expect(bar).toBeVisible()
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
})
