// T40.4b: Needs attention as cards, and timeline blocks that open their booking. Desktop and the 360px phone project.
// Data: a guest booking with a proof (14 days out, named "E2E Attention Guest") and a walk-in started in the current
// hour ("E2E Attention Walk-in"). Both are deleted in each test's finally (bookings first: payments and refunds
// cascade from them), and a count check proves they're gone; global teardown is the backstop for the E2E tag.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createAdmin, E2E_PREFIX, logInAdmin, openFullDayTimeline, pickFirstFreeSlot, serviceClient, uploadProof, venueDate, venueId } from './support/helpers.ts'

const GUEST = `${E2E_PREFIX} Attention Guest`
const WALK_IN = `${E2E_PREFIX} Attention Walk-in`

async function removeBookings() {
  const service = serviceClient()
  for (const name of [GUEST, WALK_IN]) {
    const { error } = await service.from('bookings').delete().eq('guest_name', name)
    if (error) throw error
    const left = await service.from('bookings').select('id', { count: 'exact', head: true }).eq('guest_name', name)
    expect(left.count, `${name} bookings left behind`).toBe(0)
  }
}

test.describe.serial('needs attention cards and clickable timeline blocks', () => {
  test.beforeAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', await venueId()).throwOnError()
  })
  test.afterAll(async () => {
    await serviceClient().from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
  })

  test('a proof to review shows as a card with a Review link and a count badge, and the dashboard is axe clean', async ({ page, browser }) => {
    test.setTimeout(150_000)
    try {
      await pickFirstFreeSlot(page, { date: venueDate(14), sport: 'badminton', court: 'Badminton 3' })
      await page.getByLabel('Name').fill(GUEST)
      await page.getByLabel('Email').fill(`e2e-attention-${Date.now()}@example.com`)
      await page.getByLabel('Mobile number', { exact: true }).fill('0917 000 4040')
      await page.getByRole('button', { name: 'Reserve and continue to payment' }).click()
      await expect(page.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
      await uploadProof(page)

      const admin = await createAdmin()
      const adminContext = await browser.newContext({ ...test.info().project.use })
      const adminPage = await adminContext.newPage()
      try {
        await logInAdmin(adminPage, admin.email, admin.password)
        const needs = adminPage.getByRole('heading', { level: 2, name: /^Needs attention( \d+)?$/ }).locator('xpath=ancestor::section[1]')
        // At least one proof is waiting (ours; the review queue may hold others, only the first 3 show).
        await expect(adminPage.getByRole('heading', { level: 2, name: /^Needs attention [1-9]\d*$/ })).toBeVisible()
        await expect(needs.locator('.attention-count')).toHaveText(/^[1-9]\d*$/)
        const card = needs.locator('li.attention-item').filter({ hasText: 'Proof to review' }).first()
        await expect(card).toBeVisible()
        await expect(card.locator('.attention-detail')).toContainText(/ · Badminton \d, .+ · ₱[\d,.]+$/)
        const review = card.getByRole('link', { name: /^Review .+'s proof$/ })
        await expect(review).toHaveText('Review')
        await expect(review).toHaveAttribute('href', /\/admin\/bookings\?status=all&date=\d{4}-\d{2}-\d{2}&booking=[0-9a-f-]+$/)

        // T42.1: the Today tab carries the count (the demo venue's own proofs add to it, so a regex, never an exact
        // number), and the proof card says how long ago it was sent (payments.submitted_at defaults to now: "just now"
        // or a few minutes). Desktop and phone each upload their own proof (the project's own court and date).
        await expect(adminPage.getByRole('tab', { name: /^Today, [1-9]\d* needs? attention$/ })).toBeVisible()
        // The seed holds an older pending proof that sorts first, so read the card for this spec's own guest.
        const ownCard = needs.locator('li.attention-item').filter({ has: adminPage.locator('.attention-detail', { hasText: GUEST }) })
        await expect(ownCard.locator('.attention-sent')).toHaveText(/\bproof sent (just now|\d+ min ago)$/)
        await expect(ownCard.locator('.attention-sent')).toContainText('GCash proof sent')

        // T44.2: Needs attention is a level-2 heading and the levels in main never skip (h1 → h2 → h3, no h1 → h3).
        const levels = await adminPage.evaluate<{ level: number; text: string }[]>(
          `(() => Array.from(globalThis.document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6')).map((h) => ({ level: Number(h.tagName.slice(1)), text: (h.textContent ?? '').trim() })))()`,
        )
        expect(levels.length).toBeGreaterThan(1)
        expect(levels[0].level).toBe(1)
        levels.forEach((h, i) => {
          if (i > 0) expect(h.level, `"${h.text}" (h${h.level}) follows "${levels[i - 1].text}" (h${levels[i - 1].level})`).toBeLessThanOrEqual(levels[i - 1].level + 1)
        })
        const afterH1 = levels.slice(1).filter((h) => h.text !== 'Set up your venue')[0]
        expect(afterH1.level).toBe(2)
        expect(afterH1.text).toMatch(/^Needs attention( \d+)?$/)

        expect(await axeBothSchemes(adminPage)).toEqual([])
        const overflow = await adminPage.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
        expect(overflow).toBeLessThanOrEqual(0)

        // T44.3: Review is a button-sized link: at least 44px tall on the phone project, at least 24px on desktop.
        const box = await review.boundingBox()
        expect(box, 'Review link has a box').not.toBeNull()
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(test.info().project.name.toLowerCase().includes('phone') ? 44 : 24)

        await review.click()
        await expect(adminPage).toHaveURL(/\/admin\/bookings\?.*booking=/)
      } finally {
        await adminContext.close()
      }
    } finally {
      await removeBookings()
    }
  })

  test('a timeline block opens its booking', async ({ page }: { page: Page }) => {
    try {
      const admin = await createAdmin()
      await logInAdmin(page, admin.email, admin.password)
      await page.getByRole('button', { name: '+ Walk-in' }).click()
      const form = page.getByRole('form', { name: 'Walk-in booking' })
      const closed = page.getByText('The venue is closed today.')
      await expect(form.or(closed)).toBeVisible()
      test.skip(await closed.isVisible(), 'The venue is closed today, so no walk-in can be recorded.')
      await form.getByLabel('Court').selectOption({ label: 'Badminton 4' })
      const nowOption = form.getByLabel('Start').locator('option', { hasText: '(now)' })
      test.skip((await nowOption.count()) === 0, 'The current hour is not bookable on Badminton 4 (closed or already taken).')
      await form.getByLabel('Start').selectOption({ label: ((await nowOption.textContent()) ?? '').trim() })
      await form.getByLabel('Customer name').fill(WALK_IN)
      await form.getByRole('button', { name: 'Record walk-in' }).click()
      const status = page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed/ })
      await expect(status).toBeVisible()
      const reference = (await status.textContent())!.match(/CB-[A-Z0-9]{6}/)![0]

      const dayView = page.getByRole('region', { name: "Today's courts" })
      await openFullDayTimeline(dayView) // T42.5: the phone opens on Now & next
      const switcher = dayView.getByRole('group', { name: 'Court', exact: true })
      if (await switcher.isVisible()) await switcher.getByRole('button', { name: 'Badminton 4', exact: true }).click()
      const block = dayView.getByRole('link', { name: `Booking ${reference}` })
      await expect(block).toBeVisible()
      await expect(block).toHaveClass(/tl-block/)
      await expect(block).toHaveAttribute('title', reference)
      await expect(block).toContainText(WALK_IN)

      await block.click()
      await expect(page).toHaveURL(new RegExp(`/admin/bookings\\?.*booking=`))
      await expect(page.getByRole('button', { name: new RegExp(reference) })).toHaveAttribute('aria-pressed', 'true')
    } finally {
      await removeBookings()
    }
  })
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
