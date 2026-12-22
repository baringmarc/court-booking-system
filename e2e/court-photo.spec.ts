// T9.7, T57.3: an admin builds a court's photo gallery (add several, make cover, remove) and players see the photos at
// the top of the venue page, cover first. This runs the real browser downscale, the venue-media storage policies
// and the court_photos rules end to end.
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, serviceClient, venueId, axeBothSchemes } from './support/helpers.ts'

// A valid 1×1 PNG. The browser decodes it and re-encodes it before upload.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const png = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG })

async function storedPhotos(courtId: string) {
  const { data, error } = await serviceClient().storage.from('venue-media').list(`${await venueId()}/courts/${courtId}`)
  if (error) throw error
  return (data ?? []).map((f) => f.name)
}

async function galleryRows(courtId: string) {
  const { data, error } = await serviceClient().from('court_photos').select('path').eq('court_id', courtId).order('sort_order')
  if (error) throw error
  return (data ?? []).map((r) => r.path.split('/').pop())
}

test('an admin builds a court gallery that players see on the venue page', async ({ page }) => {
  const service = serviceClient()
  const name = `${E2E_PREFIX} Photo Court ${Date.now()}`
  // Inactive, so it never shows up on public pages or in other flows.
  const { data: court, error } = await service.from('courts')
    .insert({ venue_id: await venueId(), name, sport: 'tennis', default_hourly_rate: 500, is_active: false }).select('id').single()
  if (error) throw error

  const admin = await createAdmin()
  await logInAdmin(page, admin.email, admin.password, `/admin/courts/${court.id}`)
  await expect(page.getByText(/No photos yet/)).toBeVisible()

  // Bytes that aren't an image fail the browser decode, before anything is sent.
  await page.getByLabel('Add photos').setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<html>no</html>') })
  await expect(page.getByRole('alert')).toHaveText("fake.png: That file isn't a readable image.")
  expect(await storedPhotos(court.id)).toEqual([])

  // Two at once: both are stored, in the order picked, and the first is the cover.
  await page.getByLabel('Add photos').setInputFiles([png('one.png'), png('two.png')])
  const first = page.getByRole('img', { name: `Photo 1 of ${name}` })
  const second = page.getByRole('img', { name: `Photo 2 of ${name}` })
  await expect(second).toBeVisible()
  await expect(first).toHaveJSProperty('naturalWidth', 1) // the public URL really serves the image
  await expect(page.getByRole('listitem').filter({ has: first }).getByText('Cover')).toBeVisible()
  await expect.poll(() => storedPhotos(court.id)).toHaveLength(2)
  const [one, two] = await galleryRows(court.id)

  // Make the second photo the cover.
  await page.getByRole('button', { name: 'Make cover: photo 2' }).click()
  await expect(first).toHaveAttribute('src', new RegExp(`${two}$`))
  await expect.poll(() => galleryRows(court.id)).toEqual([two, one])

  // Players: both photos head the one venue page, at / and /book (activated only for this check). No seed court has a
  // photo and no banner is set on a fresh stack, so these two are all the photos.
  await service.from('courts').update({ is_active: true }).eq('id', court.id).throwOnError()
  try {
    const { data: settings } = await service.from('venue_settings').select('name').eq('venue_id', await venueId()).single().throwOnError()
    await page.goto('/book?sport=tennis')
    await expect(page.getByRole('button', { name: `View full screen: Photo 1 of 2 of ${name}` })).toBeAttached()

    await page.goto('/')
    const cover = page.getByRole('img', { name: `Photo 1 of 2 of ${name}` })
    await expect(cover).toHaveAttribute('src', new RegExp(`${two}$`))
    await expect(cover).toHaveJSProperty('naturalWidth', 1)
    await expect(page.getByRole('button', { name: 'See all 2 photos', exact: true })).toBeVisible()
    // On a phone the photos are one row that swipes sideways.
    if (test.info().project.name === 'phone') {
      const boxes = await Promise.all([1, 2].map((n) => page.getByRole('button', { name: `View full screen: Photo ${n} of 2 of ${name}` }).boundingBox()))
      expect(Math.abs(boxes[0]!.y - boxes[1]!.y), 'the photos share one row').toBeLessThanOrEqual(1)
      expect(boxes[1]!.x).toBeGreaterThanOrEqual(boxes[0]!.x + boxes[0]!.width)
    }
    expect(await axeBothSchemes(page), 'the photo header').toEqual([])
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)

    // T9.11e: tap a photo for the full-screen viewer; Escape closes it and focus returns to that photo.
    const photo = page.getByRole('button', { name: `View full screen: Photo 2 of 2 of ${name}` })
    await photo.click()
    const viewer = page.getByRole('dialog', { name: `Photos of ${settings!.name}`, exact: true })
    await expect(viewer).toBeVisible()
    await expect(viewer.getByText('2 of 2', { exact: true })).toBeVisible()
    // The court's name is the caption.
    await expect(viewer.getByText(name, { exact: true })).toBeVisible()
    await expect(viewer.getByRole('img', { name: `Photo 2 of 2 of ${name}` })).toHaveJSProperty('naturalWidth', 1)
    const viewerAxe = await new AxeBuilder({ page }).include('.viewer').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(viewerAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])
    await viewer.getByRole('button', { name: 'Previous photo' }).click()
    await expect(viewer.getByText('1 of 2')).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await expect(viewer.getByText('2 of 2')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(viewer).toBeHidden()
    await expect(photo).toBeFocused()
  } finally {
    await service.from('courts').update({ is_active: false }).eq('id', court.id).throwOnError()
  }

  // Remove the cover: the row and the file go, and the other photo becomes the cover.
  await page.goto(`/admin/courts/${court.id}`)
  await page.getByRole('button', { name: 'Remove photo 1' }).click()
  await expect(page.getByRole('img', { name: `Photo 2 of ${name}` })).toHaveCount(0)
  await expect.poll(() => galleryRows(court.id)).toEqual([one])
  await expect.poll(() => storedPhotos(court.id)).toEqual([one])
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
