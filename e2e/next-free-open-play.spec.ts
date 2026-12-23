// T57.5: the open play band and the sport buttons' "Next free today" on the venue page. The band's session is made
// directly and removed again; "Next free today" is only read (nothing is picked or booked).
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, E2E_PREFIX, serviceClient, venueDate, venueId, waitOutHourEnd } from './support/helpers.ts'
import { localSupabase } from './support/local.ts'
import type { Database } from '../src/lib/database.types.ts'

const SPORT_NAMES = { badminton: 'Badminton', pickleball: 'Pickleball', basketball: 'Basketball', tennis: 'Tennis' }
type Sport = keyof typeof SPORT_NAMES
/** Manila is UTC+8 all year. */
const manila = (iso: string) => new Date(Date.parse(iso) + 8 * 3_600_000)
const hourLabel = (iso: string) => {
  const hour = manila(iso).getUTCHours()
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`
}

test.afterEach(async () => {
  const db = serviceClient()
  const removed = await db.from('open_play_sessions').delete().like('title', `${E2E_PREFIX}%`)
  if (removed.error) throw removed.error
  const left = await db.from('open_play_sessions').select('id').like('title', `${E2E_PREFIX}%`)
  expect(left.data ?? []).toEqual([])
})

test('the open play band shows the next session and "See details" opens it; Close returns focus', async ({ page }) => {
  const db = serviceClient()
  const vid = await venueId()
  const { data: court } = await db.from('courts').select('id, name').eq('venue_id', vid).eq('name', 'Tennis Court').single().throwOnError()
  const day = venueDate(1)
  const starts = `${day}T13:00:00+08:00`
  const ends = `${day}T15:00:00+08:00`
  const title = `${E2E_PREFIX} Band open play for all levels ${Date.now()}`
  // Made as postgres: the links check calls private.valid_open_play_links, which the service role cannot execute.
  execFileSync('sh', ['scripts/with-docker.sh', 'docker', 'exec', '-i', 'supabase_db_court-booking-system', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
    input: `begin;
      insert into public.open_play_sessions (venue_id, title, details, links, starts_at, ends_at)
        values ('${vid}', '${title}', 'Bring water.', '[]'::jsonb, '${starts}', '${ends}');
      insert into public.open_play_courts (session_id, court_id, venue_id, during)
        select id, '${court!.id}', venue_id, tstzrange(starts_at, ends_at) from public.open_play_sessions
        where venue_id = '${vid}' and title = '${title}';
      commit;`,
  })
  // The band shows the soonest session that hasn't ended: it has to be this one.
  const { data: soonest } = await db.from('open_play_sessions').select('title')
    .eq('venue_id', vid).gt('ends_at', new Date().toISOString()).order('starts_at').limit(1).single().throwOnError()
  expect(soonest!.title).toBe(title)

  await page.goto('/book')
  const band = page.getByRole('region', { name: title, exact: true })
  await expect(band.getByRole('heading', { level: 2, name: title, exact: true })).toBeVisible()
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' })
    .format(new Date(starts))
  await expect(band).toContainText(`${date} · 1 PM – 3 PM · Tennis Court`)

  // Below the booking part, above Good to know.
  const grid = page.getByRole('region', { name: 'Court times', exact: true })
  await expect(grid).toBeVisible()
  const good = page.getByRole('heading', { level: 2, name: 'Good to know', exact: true })
  await expect(good).toBeVisible()
  await expect.poll(async () => {
    const [g, b, k] = await Promise.all([grid.boundingBox(), band.boundingBox(), good.boundingBox()])
    return g!.y + g!.height <= b!.y && b!.y + b!.height <= k!.y
  }, { message: 'the band sits between the times and Good to know' }).toBe(true)
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), '/book scrolls sideways')
    .toBeLessThanOrEqual(0)
  expect(await axeBothSchemes(page), 'with the band').toEqual([])

  const see = band.getByRole('button', { name: 'See details', exact: true })
  await see.click()
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('1 PM – 3 PM')
  await expect(dialog).toContainText('Tennis Court')
  await expect(dialog).toContainText('Bring water.')
  // Let the dialog's open animation (`dialog-in`, a fade from opacity 0) finish: axe would otherwise read mid-fade colors.
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((anim: { finished: Promise<unknown> }) => anim.finished)))
  expect(await axeBothSchemes(page), 'with the details open').toEqual([])
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(see).toBeFocused()
})

/** When each sport is next free today, worked out from the database the way a visitor would read it. */
async function expectedNext() {
  const { url, publishableKey } = localSupabase()
  const anon = createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: periods } = await anon.rpc('get_public_schedule', { p_venue_slug: 'claudex-courts' }).limit(1000).throwOnError()
  const today = periods!.map((p) => p.booking_start).sort()[0]
  const { data: slots } = await anon.rpc('get_availability', { p_date: today, p_venue_slug: 'claudex-courts' }).limit(1000).throwOnError()

  const db = serviceClient()
  const vid = await venueId()
  const { data: courts } = await db.from('courts').select('id, sport').eq('venue_id', vid).eq('is_active', true).throwOnError()
  const { data: settings } = await db.from('venue_settings').select('sport_order').eq('venue_id', vid).single().throwOnError()
  const order = settings!.sport_order as Sport[]

  const sports = order.filter((sport) => courts!.some((c) => c.sport === sport)).map((sport) => {
    const own = new Set(courts!.filter((c) => c.sport === sport).map((c) => c.id))
    const first = slots!
      .filter((s) => s.status === 'free' && own.has(s.court_id) && Date.parse(s.slot_start) > Date.now())
      .map((s) => s.slot_start)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0]
    const nextDay = !!first && manila(first).toISOString().slice(0, 10) > today
    return { sport, line: first ? `Next free today: ${hourLabel(first)}${nextDay ? ' (next day)' : ''}` : null }
  })
  return { today, sports }
}

test('each sport button says when that sport is next free today, and tapping it picks nothing', async ({ page }, testInfo) => {
  await waitOutHourEnd()
  const { today, sports } = await expectedNext()
  expect(sports.length, 'the demo venue has several sports').toBeGreaterThan(1)
  // Start away from today and on another sport than the first one tapped.
  const elsewhere = new Date(Date.parse(`${today}T12:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10)
  await page.goto(`/book?date=${elsewhere}&sport=${sports[1].sport}`)
  const picker = page.getByRole('group', { name: 'Sport', exact: true })
  const button = (sport: Sport) => picker.getByRole('button', { name: new RegExp(`^${SPORT_NAMES[sport]}`) })
  await expect(button(sports[0].sport)).toBeVisible()
  // Today's read has settled: the space kept for the line while it loads is gone or filled.
  await page.waitForLoadState('networkidle')
  await expect(picker.locator('.sport-option-next[aria-hidden="true"]')).toHaveCount(0)

  for (const { sport, line } of sports) {
    const next = button(sport).locator('.sport-option-next')
    if (line === null) {
      await expect(next, `${sport}: nothing free today`).toHaveCount(0)
      await expect(button(sport)).not.toContainText('Next free today')
    } else {
      await expect(next, sport).toHaveText(line)
      await expect(next, sport).toBeVisible()
    }
  }
  await expect(page.getByRole('region', { name: 'Next free today', exact: true })).toHaveCount(0)
  if (testInfo.project.name === 'phone') {
    expect((await button(sports[1].sport).boundingBox())!.x, 'the next sport shows at the edge').toBeLessThan(page.viewportSize()!.width)
  }
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), '/book scrolls sideways')
    .toBeLessThanOrEqual(0)
  expect(await axeBothSchemes(page), 'with the sport buttons').toEqual([])

  await button(sports[0].sport).click()
  await expect(button(sports[0].sport)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: 'Court times', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Your selection', exact: true })).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('date'), 'the day stays').toBe(elsewhere)
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
