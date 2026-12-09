// T47.4: on the booking page the court grid shows a "Swipe for more courts" cue while courts overflow the region to the
// right, and drops it once the region is scrolled to its end. Creates no data (read-only on the demo venue), so the
// desktop and phone projects share nothing. The demo's 4 badminton courts may or may not overflow 360px, so the test
// widens the table in the page (a style tag) and fires `resize`, which the cue re-evaluates on; the phone project is
// the one the task names, so the cue assertions run there only.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'

const cue = (page: Page) => page.getByText('Swipe for more courts', { exact: true })

async function openBoard(page: Page) {
  await page.goto('/book?sport=badminton')
  await expect(page.locator('.slot-grid button.slot').first()).toBeVisible()
}

async function forceOverflow(page: Page) {
  await page.addStyleTag({ content: '.slot-grid { min-width: 900px; }' })
  await page.evaluate("window.dispatchEvent(new Event('resize'))")
}

guardLeaks()

test.describe('slot grid swipe cue', () => {
  test('phone: the cue shows while courts overflow and goes at the end of the scroll', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the cue is a phone affordance')
    await openBoard(page)
    await forceOverflow(page)
    const region = page.getByRole('region', { name: 'Court times' })
    await expect(cue(page)).toBeVisible()
    await region.evaluate((el) => { el.scrollLeft = el.scrollWidth })
    await expect(cue(page)).toHaveCount(0)
    await region.evaluate((el) => { el.scrollLeft = 0 })
    await expect(cue(page)).toBeVisible()
  })

  test('the cue is absent when the grid fits (the table is narrower than the region)', async ({ page }) => {
    await openBoard(page)
    await page.addStyleTag({ content: '.slot-grid { width: 100% !important; min-width: 0 !important; } .slot-grid th, .slot-grid td { min-width: 0 !important; }' })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.evaluate("window.dispatchEvent(new Event('resize'))")
    const fits = await page.getByRole('region', { name: 'Court times' }).evaluate((el) => el.scrollWidth <= el.clientWidth)
    test.skip(!fits, 'the grid overflows even at 1280px')
    await expect(cue(page)).toHaveCount(0)
  })
})
