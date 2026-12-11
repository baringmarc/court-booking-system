// T11.21: a new-booking alert in the admin tab. With the admin on the dashboard, a guest in another browser
// context books and uploads a payment proof. Without a reload, the Bookings nav link reads "Bookings, 1 new";
// opening /admin/bookings shows the booking and clears the count.
import { mkdirSync, writeFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type TestInfo } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, pickFirstFreeSlot, serviceClient, uploadProof, venueDate } from './support/helpers.ts'

// H23: the guest's booking (and its proof file) goes after each run, so repeated runs and the phone run after the desktop
// one don't use up the day's Pickleball 1 hours. Global teardown still sweeps anything a killed run leaves.
let reference: string | undefined

// H26: the realtime alert flaked in single full-gate runs, and the next run overwrote `test-results/`, so nothing
// explained it. Every run records the admin page's frames on the `admin:bookings:` topic (joins, replies, leaves,
// broadcasts) and the test's own steps, with times since the test began. A failed run writes them, with the error and
// the booking's stored times, to `e2e-diagnostics/` (gitignored), which later runs don't clear, and attaches them.
// Read one with the step and frame times in mind: a broadcast that never arrives, one that arrives after the 10 s
// expect timeout, and a second `phx_join` after the reply the test waited on are the candidates H26 names.
type Entry = { ms: number; kind: string; detail?: unknown }
let started = 0
let diagnostics: Entry[] = []
const note = (kind: string, detail?: unknown) => diagnostics.push({ ms: Date.now() - started, kind, detail })

async function writeDiagnostics(testInfo: TestInfo) {
  const service = serviceClient()
  const stored = reference
    ? await service.from('bookings').select('id, status, created_at, updated_at, payments(review_status, submitted_at)').eq('reference_code', reference).maybeSingle()
    : null
  const report = {
    project: testInfo.project.name,
    title: testInfo.title,
    status: testInfo.status,
    startedAt: new Date(started).toISOString(),
    error: testInfo.error?.message,
    reference,
    booking: stored?.data ?? null,
    bookingError: stored?.error?.message,
    entries: diagnostics,
  }
  const body = JSON.stringify(report, null, 2)
  await testInfo.attach('admin-bookings-realtime.json', { body, contentType: 'application/json' })
  mkdirSync('e2e-diagnostics', { recursive: true })
  const file = `e2e-diagnostics/booking-alerts-${testInfo.project.name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  writeFileSync(file, body)
  console.log(`H26 booking-alerts diagnostics: ${file}`)
}

test.afterEach(async () => {
  const testInfo = test.info()
  // `H26_DIAGNOSTICS=always` writes a passing run's record too, to compare with a failure.
  if (testInfo.status !== testInfo.expectedStatus || process.env.H26_DIAGNOSTICS === 'always') {
    // A failure here must not skip the cleanup below.
    try {
      await writeDiagnostics(testInfo)
    } catch (e) {
      console.error('H26 booking-alerts diagnostics could not be written', e)
    }
  }
  diagnostics = []
  if (!reference) return
  const service = serviceClient()
  const { data: booking } = await service.from('bookings').select('id').eq('reference_code', reference).maybeSingle().throwOnError()
  reference = undefined
  if (!booking) return
  const { data: files } = await service.storage.from('payment-proofs').list(booking.id)
  if (files?.length) await service.storage.from('payment-proofs').remove(files.map((f) => `${booking.id}/${f.name}`))
  await service.from('bookings').delete().eq('id', booking.id).throwOnError()
})

test('the admin sees a new booking arrive without reloading', async ({ page, browser }) => {
  started = Date.now()
  const admin = await createAdmin()
  // H18: the guest must not book before the admin's realtime channel has joined, or the broadcast is missed.
  // Watch the admin page's websocket for the join reply (`phx_reply`, status ok) on the bookings topic.
  let joined!: () => void
  const channelJoined = new Promise<void>((resolve) => (joined = resolve))
  // realtime-js speaks protocol 2.0.0: text frames are `[join_ref, ref, topic, event, payload]`.
  const parse = (payload: string | Buffer) => {
    if (typeof payload !== 'string' || !payload.includes('realtime:admin:bookings:')) return null
    try {
      const frame: unknown = JSON.parse(payload)
      return Array.isArray(frame)
        ? { joinRef: frame[0], event: frame[3], payload: frame[4] as unknown }
        : { joinRef: undefined, event: (frame as { event?: unknown }).event, payload: (frame as { payload?: unknown }).payload }
    } catch {
      return null // Not a JSON frame: ignore.
    }
  }
  page.on('websocket', (ws) => {
    note('websocket open', ws.url().replace(/apikey=[^&]+/, 'apikey=…'))
    ws.on('close', () => note('websocket close'))
    ws.on('framesent', ({ payload }) => {
      const frame = parse(payload)
      if (frame) note(`sent ${String(frame.event)}`, { joinRef: frame.joinRef })
    })
    ws.on('framereceived', ({ payload }) => {
      // Protocol 2.0.0 sends broadcasts as binary frames: note the topic's, and whether it is a booking_changed.
      if (typeof payload !== 'string') {
        const text = payload.toString('latin1')
        if (text.includes('admin:bookings:')) note('received binary', { bytes: payload.length, bookingChanged: text.includes('booking_changed') })
        return
      }
      const frame = parse(payload)
      if (!frame) return
      const status = (frame.payload as { status?: unknown } | null)?.status
      note(`received ${String(frame.event)}`, { joinRef: frame.joinRef, status, broadcast: frame.event === 'broadcast' ? frame.payload : undefined })
      if (frame.event === 'phx_reply' && status === 'ok') joined()
    })
  })
  page.on('console', (message) => {
    if (message.type() === 'error') note('console error', message.text())
  })
  await logInAdmin(page, admin.email, admin.password, '/admin')
  const openNavigation = page.getByRole('button', { name: 'Open navigation' })
  if (await openNavigation.isVisible()) await openNavigation.click()
  const nav = page.getByRole('navigation', { name: 'Admin' })
  await expect(nav.getByRole('link', { name: 'Bookings', exact: true })).toBeVisible()

  await channelJoined
  note('step: channel joined, guest starts')

  // A guest, in their own browser context, books and uploads a proof.
  const guestContext = await browser.newContext()
  const guest = await guestContext.newPage()
  await pickFirstFreeSlot(guest, { date: venueDate(12), sport: 'pickleball', court: 'Pickleball 1' })
  const guestName = `${E2E_PREFIX} Alert Guest`
  await guest.getByLabel('Name').fill(guestName)
  await guest.getByLabel('Email').fill(`e2e-alert-${Date.now()}@example.com`)
  await guest.getByLabel('Mobile number', { exact: true }).fill('0917 000 3838')
  await guest.getByRole('button', { name: 'Reserve and continue to payment' }).click()
  await expect(guest.getByRole('heading', { name: 'Booking reserved' })).toBeVisible()
  reference = new URL(guest.url()).pathname.split('/').pop()!
  await uploadProof(guest)
  note('step: proof uploaded, waiting for "Bookings, 1 new"')

  // No reload on the admin page: the nav link gains the count.
  await expect(nav.getByRole('link', { name: 'Bookings, 1 new' })).toBeVisible()
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

  await nav.getByRole('link', { name: 'Bookings, 1 new' }).click()
  await expect(page).toHaveURL(/\/admin\/bookings/)
  await expect(page.getByRole('button', { name: new RegExp(reference) })).toBeVisible()
  if (await openNavigation.isVisible()) await openNavigation.click()
  await expect(nav.getByRole('link', { name: 'Bookings', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: /new$/ })).toHaveCount(0)
  await guestContext.close()
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
