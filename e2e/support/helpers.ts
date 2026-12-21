import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { hourEndWaitMs } from '../../scripts/lib/hour-boundary.ts'
import { localSupabase } from './local.ts'
import { E2E_PORT } from './ports.ts'

/** Everything a test creates is tagged so global teardown can remove it. */
export const E2E_PREFIX = 'E2E'
export const E2E_EMAIL_DOMAIN = 'example.com'
export const PASSWORD = 'e2e-password-123'

export function uniqueEmail(kind: string) {
  return `e2e-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@${E2E_EMAIL_DOMAIN}`
}

/** Service client for test setup and teardown only (local secret key). */
export function serviceClient() {
  const { url, secretKey } = localSupabase()
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Claudex Courts' id: new uploads live under `{venue_id}/…` since T12.7. */
export async function venueId() {
  const { data, error } = await serviceClient().from('venues').select('id').eq('slug', 'claudex-courts').single()
  if (error) throw error
  return data.id
}

/** Creates a confirmed account with the default player role. */
export async function createPlayer(kind = 'player') {
  const email = uniqueEmail(kind)
  const { data, error } = await serviceClient().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true })
  if (error) throw error
  return { id: data.user.id, email, password: PASSWORD }
}

/** Creates a confirmed user and makes them an owner of Claudex Courts (T43.1: staff can't open Earnings, Reports or Settings; admins are promoted in the database, SPEC §2). */
export async function createAdmin() {
  const user = await createPlayer('admin')
  const { error } = await serviceClient().from('profiles').update({ full_name: `${E2E_PREFIX} Admin` }).eq('id', user.id)
  if (error) throw error
  // Admin rights come from venue membership (M12); Claudex Courts is the only venue.
  const { data: venue, error: venueError } = await serviceClient().from('venues').select('id').eq('slug', 'claudex-courts').single()
  if (venueError) throw venueError
  const { error: memberError } = await serviceClient().from('venue_members').insert({ venue_id: venue.id, user_id: user.id, role: 'owner' })
  if (memberError) throw memberError
  return { email: user.email, password: user.password }
}

/**
 * Creates a second, active venue `e2e-<kind>-<n>` with a name, daily hours and one court (T13.9), for the isolation
 * flows. Open it at `http://<slug>.localhost:<E2E_PORT>`. Teardown deletes every `e2e-*` venue.
 */
export async function createVenue(kind = 'venue') {
  const service = serviceClient()
  const slug = `e2e-${kind}-${Date.now().toString(36)}`
  const name = `${E2E_PREFIX} ${kind} ${slug.slice(-4)}`
  const { data: venue, error } = await service.from('venues').insert({ slug, status: 'active' }).select('id').single()
  if (error) throw error
  const { error: settingsError } = await service.from('venue_settings').insert({ venue_id: venue.id, name })
  if (settingsError) throw settingsError
  const hours = Array.from({ length: 7 }, (_, day_of_week) => ({ venue_id: venue.id, day_of_week, open_time: '06:00', close_time: '22:00' }))
  const { error: hoursError } = await service.from('operating_hours').insert(hours)
  if (hoursError) throw hoursError
  const court = `${E2E_PREFIX} ${kind} Court`
  const { error: courtError } = await service.from('courts').insert({ venue_id: venue.id, name: court, sport: 'tennis', default_hourly_rate: 700 })
  if (courtError) throw courtError
  return { id: venue.id, slug, name, court, url: `http://${slug}.localhost:${E2E_PORT}` }
}

/** Removes a venue made by `createVenue`: hours, settings and courts don't cascade from `venues`. Members do. */
export async function deleteVenue(id: string) {
  const service = serviceClient()
  for (const table of ['courts', 'operating_hours', 'venue_settings'] as const) {
    const { error } = await service.from(table).delete().eq('venue_id', id)
    if (error) throw error
  }
  const { error } = await service.from('venues').delete().eq('id', id)
  if (error) throw error
}

/** Creates a confirmed user who is staff (not an owner) of Claudex Courts (T43.1). Teardown removes the e2e-…@example.com user. */
export async function createStaff() {
  const user = await createPlayer('staff')
  const { error } = await serviceClient().from('profiles').update({ full_name: `${E2E_PREFIX} Staff` }).eq('id', user.id)
  if (error) throw error
  const { data: venue, error: venueError } = await serviceClient().from('venues').select('id').eq('slug', 'claudex-courts').single()
  if (venueError) throw venueError
  const { error: memberError } = await serviceClient().from('venue_members').insert({ venue_id: venue.id, user_id: user.id, role: 'staff' })
  if (memberError) throw memberError
  return { email: user.email, password: user.password }
}

/** Makes an existing user a member of `venueId`. An owner by default (T43.1: most flows open Settings or Earnings); pass 'staff' for the restricted role. */
export async function addVenueStaff(venueId: string, userId: string, role: 'owner' | 'staff' = 'owner') {
  const { error } = await serviceClient().from('venue_members').insert({ venue_id: venueId, user_id: userId, role })
  if (error) throw error
}

/** Creates a confirmed user who is a platform admin (the console's guard, T13.7). */
export async function createPlatformAdmin() {
  const user = await createPlayer('platform')
  const { error } = await serviceClient().from('platform_admins').insert({ user_id: user.id })
  if (error) throw error
  return { email: user.email, password: user.password }
}

/** Fills and submits the /admin/login form (the page must already show it). */
export async function submitAdminLogin(page: Page, email: string, password: string) {
  await expect(page.getByRole('heading', { name: 'Admin log in' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
}

/** Opens an admin page signed out, signs in through /admin/login and waits to land back on that page. */
export async function logInAdmin(page: Page, email: string, password: string, path = '/admin') {
  await page.goto(path)
  await submitAdminLogin(page, email, password)
  await expect(page.getByRole('main')).toBeVisible()
  // T42.5: the Account button shows on every width (View public site moved into the phone's drawer).
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
  await expect.poll(() => {
    const url = new URL(page.url())
    return url.pathname + url.search
  }).toBe(path)
}

/**
 * Email confirmation is on locally (as on the hosted project), so sign-ups get a confirmation email.
 * Reads it from the local Mailpit and returns the verification link. The address can have other mail too (a guest's
 * booking email can land just after the confirmation, H23), so this waits for the message that holds the link instead of
 * taking the newest one.
 */
export async function confirmationLink(email: string): Promise<string> {
  const { mailpitUrl } = localSupabase()
  let link: string | undefined
  await expect.poll(async () => {
    const res = await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const body = (await res.json()) as { messages: { ID: string }[] }
    for (const { ID } of body.messages) {
      const message = await fetch(`${mailpitUrl}/api/v1/message/${ID}`)
      const { Text } = (await message.json()) as { Text: string }
      link = Text.match(/https?:\/\/\S+\/auth\/v1\/verify\?\S+/)?.[0]
      if (link) break
    }
    return link
  }, { message: `a confirmation email with a verification link for ${email}` }).toBeTruthy()
  return link!
}

/** Waits for an email to `to` whose subject matches, in the local Mailpit, and returns its plain text. */
export async function emailText(to: string, subject: RegExp): Promise<string> {
  const { mailpitUrl } = localSupabase()
  let id: string | undefined
  await expect.poll(async () => {
    const res = await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)
    const body = (await res.json()) as { messages: { ID: string; Subject: string }[] }
    id = body.messages.find((m) => subject.test(m.Subject))?.ID
    return id
  }, { message: `email "${subject}" to ${to}` }).toBeTruthy()
  const res = await fetch(`${mailpitUrl}/api/v1/message/${id}`)
  return ((await res.json()) as { Text: string }).Text
}

/**
 * Runs the send-emails worker once, so a queued email arrives now instead of at the next minute's cron tick. The
 * secret is the local one in supabase/functions/.env (the e2e stack's, never the linked project's).
 */
export async function runEmailWorker() {
  const env = Object.fromEntries(
    readFileSync('supabase/functions/.env', 'utf8').split('\n').map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter((m): m is RegExpMatchArray => m !== null).map((m) => [m[1], m[2].trim()]),
  )
  const res = await fetch(`${localSupabase().url}/functions/v1/send-emails`, { method: 'POST', headers: { 'x-worker-secret': env.EMAIL_WORKER_SECRET ?? '' } })
  expect(res.status, 'send-emails worker').toBe(200)
}

/** A venue-local date (Asia/Manila) `days` from today, as YYYY-MM-DD. */
export function venueDate(days: number) {
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

/**
 * Picks `date` (YYYY-MM-DD) in the DatePicker named `label` inside `scope` (T10.3), or in /book's date strip (its
 * group is "Date", T11.4a): opens the calendar dialog ("Choose a date…" or "Jump to date"), goes forward month by
 * month until the day shows, and clicks it. The dialog closes on a pick.
 */
export async function pickDate(page: Page, scope: Page | Locator, label: string, date: string) {
  await scope.getByRole('group', { name: label }).getByRole('button', { name: /^(Choose a date|Jump to date)/ }).click()
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('grid') })
  await expect(dialog.getByRole('grid')).toBeVisible()
  const [y, m, d] = date.split('-').map(Number)
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
  const day = dialog.getByRole('button', { name: new RegExp(`${month} ${d}(st|nd|rd|th), ${y}`) })
  for (let i = 0; i < 24 && !(await day.isVisible()); i++) await dialog.getByRole('button', { name: /next month/i }).click()
  await day.click()
  await expect(dialog).toBeHidden()
}

/** Selects the first free slot on `court` and continues to checkout. Returns the slot's accessible name. */
export async function pickFirstFreeSlot(page: Page, { date, sport, court }: { date: string; sport: string; court: string }) {
  await page.goto(`/book?date=${date}&sport=${sport}`)
  const slot = page.getByRole('button', { name: new RegExp(`^${court}, .*₱`) }).first()
  await expect(slot).toBeVisible()
  const name = (await slot.getAttribute('aria-label')) ?? ''
  await slot.click()
  await expect(slot).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible()
  return name
}

/** A tiny valid PNG (real magic bytes, so the Edge Function's sniffing accepts it). */
export function receiptPng() {
  return {
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
  }
}

export async function uploadProof(page: Page) {
  // A venue with payment accounts lists them instead of GCash / Maya / Bank transfer (T11.28).
  const paidWith = page.getByLabel('Paid with')
  if (await paidWith.locator('option[value="gcash"]').count()) await paidWith.selectOption('gcash')
  else await paidWith.selectOption({ index: 1 })
  await page.getByLabel(/Receipt screenshot/).setInputFiles(receiptPng())
  await page.getByRole('button', { name: 'Submit proof of payment' }).click()
  await expect(page.getByText(/The venue checks payments by hand/)).toBeVisible()
}

/**
 * Switches the colour scheme for an axe check and waits until no transition is running. Colours ease over 150 ms
 * since T11.4, so axe right after the switch would read a half-faded colour that no one sees at rest.
 */
export async function setColorScheme(page: Page, colorScheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme })
  // A string, because the e2e tsconfig has no DOM types.
  // Only transitions: an endless animation (a loading spinner) never stops running.
  await page.waitForFunction("document.getAnimations().filter((a) => a instanceof CSSTransition).every((a) => a.playState !== 'running')")
}

/**
 * Serious and critical WCAG 2.1 A/AA violations on the page (or inside `include`), in light and dark mode (T11.5a).
 * Returns "scheme rule: targets" lines; an empty list means clean.
 */
export async function axeBothSchemes(page: Page, include?: string) {
  const found: string[] = []
  for (const colorScheme of ['light', 'dark'] as const) {
    await setColorScheme(page, colorScheme)
    let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    if (include) builder = builder.include(include)
    const results = await builder.analyze()
    for (const v of results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')) {
      found.push(`${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    }
  }
  await page.emulateMedia({ colorScheme: null })
  return found
}

/**
 * T42.5: on a phone, Today's courts opens on Now & next; this opens the full-day timeline (a no-op on a laptop, where
 * the timeline shows at once). `dayView` is the "Today's courts" region. Waits for one of the two to load first.
 */
export async function openFullDayTimeline(dayView: Locator) {
  const open = dayView.getByRole('button', { name: 'Open full-day timeline' })
  await dayView.getByRole('region', { name: 'Courts by hour' }).or(open).first().waitFor()
  if (await open.isVisible()) await open.click()
  await dayView.getByRole('region', { name: 'Courts by hour' }).waitFor()
}

/**
 * H33, H35: call before opening the walk-in form that picks `walkInNowSlot`. In an hour's last 2 minutes or first 30 s
 * it waits until 30 s past the top of the hour (plus 1 s), extending the test's timeout by the wait. So the walk-in is
 * never submitted as its hour ends, and the form's "now", which follows the dashboard's 30 s clock
 * (`DASHBOARD_CLOCK_MS`), has left the ended hour (`slot_started`, "That time has already started").
 * When it doesn't wait, the walk-in must still be submitted before the 2-minute margin runs out, so a caller's test
 * timeout must stay at most 2 minutes (the callers use the 60 s default or 120 s); a longer one needs a wider margin.
 */
export async function waitOutHourEnd(): Promise<void> {
  const wait = hourEndWaitMs(new Date())
  if (wait === 0) return
  const pause = wait + 1_000
  const info = test.info()
  info.setTimeout(info.timeout + pause)
  await new Promise((resolve) => setTimeout(resolve, pause))
}

/**
 * T49.2: the walk-in card's grid button for the hour in progress on `court` (its name is
 * "<court>, <start> – <end>, ₱<price>, now"). Count it to skip when that hour isn't bookable; `.click()` picks it.
 * `form` is the "Walk-in booking" form; the match is anchored to the court name, so "Badminton 4" never hits "Badminton 40".
 */
export function walkInNowSlot(form: Locator, court: string) {
  const escaped = court.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return form.getByRole('region', { name: 'Court times' }).getByRole('button', { name: new RegExp(`^${escaped}, .*, now$`) })
}
