// T40.3: a court that is booked right now shows In use, with the booker's name, on its live card (SPEC §7 /admin).
// The booking is a walk-in started in the current hour (the only helper path that can book the hour in progress).
// So the spec runs at any hour, Badminton 4 is opened around the clock (custom mode, 24 h on every weekday) for this file
// only; its schedule mode and open periods are put back exactly and checked (the demo venue closes overnight).
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { execFileSync } from 'node:child_process'
import type { Database } from '../src/lib/database.types.ts'
import { createAdmin, E2E_PREFIX, logInAdmin, serviceClient, setColorScheme, venueId } from './support/helpers.ts'

const psql = (input: string) => execFileSync('sh', ['scripts/with-docker.sh', 'docker', 'exec', '-i', 'supabase_db_court-booking-system', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], { input })

// Walk-ins are off by default (T18.3); turn them on for this file and put it back (workers: 1).
test.describe.serial('live court cards', () => {
  type Mode = Database['public']['Tables']['court_schedule_modes']['Row']
  type Period = Database['public']['Tables']['court_open_periods']['Row']
  let saved: { courtId: string; mode: Mode; periods: Period[] } | undefined

  test.beforeAll(async () => {
    const service = serviceClient()
    const venue = await venueId()
    await service.from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', venue).throwOnError()

    const court = await service.from('courts').select('id').eq('venue_id', venue).eq('name', 'Badminton 4').single()
    if (court.error) throw court.error
    const courtId = court.data.id
    const mode = await service.from('court_schedule_modes').select('*').eq('court_id', courtId).single()
    if (mode.error) throw mode.error
    const periods = await service.from('court_open_periods').select('*').eq('court_id', courtId).order('day_of_week').order('start_minute')
    if (periods.error) throw periods.error
    saved = { courtId, mode: mode.data, periods: periods.data }

    // Open Badminton 4 all day on every weekday: its own periods replace the venue's hours while the mode is custom.
    // (The schedule tables' RLS helper isn't executable by the service role over the API, so the write goes through psql, as in staff-schedule.spec.ts.)
    psql(`begin;
      delete from public.court_open_periods where court_id = '${courtId}';
      insert into public.court_open_periods (venue_id, court_id, day_of_week, start_minute, end_minute)
        select '${venue}', '${courtId}', d, 0, 1440 from generate_series(0, 6) as d;
      update public.court_schedule_modes set schedule_mode = 'custom' where court_id = '${courtId}';
      commit;`)
  })
  test.afterAll(async () => {
    const service = serviceClient()
    await service.from('venue_settings').update({ walk_ins_enabled: false }).eq('venue_id', await venueId()).throwOnError()
    if (!saved) return
    const { courtId, mode, periods } = saved
    // Periods first (they only matter in custom mode), then the mode row as it was.
    const rows = periods.map((p) => `('${p.id}', '${p.venue_id}', '${p.court_id}', ${p.day_of_week}, ${p.start_minute}, ${p.end_minute}, '${p.created_at}')`)
    psql(`begin;
      delete from public.court_open_periods where court_id = '${courtId}';
      ${rows.length > 0 ? `insert into public.court_open_periods (id, venue_id, court_id, day_of_week, start_minute, end_minute, created_at) values ${rows.join(', ')};` : ''}
      update public.court_schedule_modes set schedule_mode = '${mode.schedule_mode}', schedule_revision = ${mode.schedule_revision}, updated_at = '${mode.updated_at}'
        where court_id = '${courtId}';
      commit;`)
    const modeNow = await service.from('court_schedule_modes').select('schedule_mode').eq('court_id', courtId).single()
    expect(modeNow.data?.schedule_mode, 'Badminton 4 schedule mode restored').toBe(mode.schedule_mode)
    const periodsNow = await service.from('court_open_periods').select('*').eq('court_id', courtId).order('day_of_week').order('start_minute')
    expect(periodsNow.data, 'Badminton 4 open periods restored').toEqual(periods)
  })

  // The walk-in holds the current hour, so remove it after each project's run (bookings first; payments cascade) and
  // check it's gone: the phone project books the same court next. Global teardown is the backstop.
  test.afterEach(async () => {
    const service = serviceClient()
    const { error } = await service.from('bookings').delete().like('guest_name', `${E2E_PREFIX} Live Card%`)
    if (error) throw error
    const left = await service.from('bookings').select('id', { count: 'exact', head: true }).like('guest_name', `${E2E_PREFIX} Live Card%`)
    expect(left.count, 'E2E live-card bookings left behind').toBe(0)
  })

  test('a court booked right now shows In use with the booker name', async ({ page }) => {
    const admin = await createAdmin()
    await logInAdmin(page, admin.email, admin.password)
    await page.getByRole('button', { name: '+ Walk-in' }).click()
    const form = page.getByRole('form', { name: 'Walk-in booking' })
    await expect(form).toBeVisible()

    await form.getByLabel('Court').selectOption({ label: 'Badminton 4' })
    // The slot in progress is labelled "(now)" (WalkInForm); Badminton 4 is open all day for this file, so it is there.
    const nowOption = form.getByLabel('Start').locator('option', { hasText: '(now)' })
    await expect(nowOption).toHaveCount(1)
    await form.getByLabel('Start').selectOption({ label: ((await nowOption.textContent()) ?? '').trim() })
    await form.getByLabel('Customer name').fill(`${E2E_PREFIX} Live Card`)
    await form.getByRole('button', { name: 'Record walk-in' }).click()
    await expect(page.getByRole('status').filter({ hasText: /Walk-in CB-[A-Z0-9]{6} recorded and confirmed/ })).toBeVisible()

    const region = page.getByRole('region', { name: 'Court status' })
    // The cards are <article>s in the region, which scrolls sideways on a phone: bring Badminton 4's into view.
    const card = region.locator('article').filter({ has: page.getByRole('heading', { level: 3, name: 'Badminton 4', exact: true }) })
    await card.scrollIntoViewIfNeeded()
    await expect(card.getByText('In use', { exact: true })).toBeVisible()
    await expect(card.getByText(`${E2E_PREFIX} Live Card`)).toBeVisible()

    // T42.2: Courts now. Selectors are scoped to the Courts now section / Court status region: the timeline and Needs
    // attention also print "Paid" and "In use".
    await expect(page.getByRole('heading', { level: 2, name: 'Courts now' })).toBeVisible()
    const courtsNow = page.getByRole('region', { name: 'Courts now' })
    await expect(region.locator('article').filter({ has: page.getByRole('heading', { level: 3, name: 'Badminton 4', exact: true }) })).toHaveCount(1)
    await expect(card.getByText('Paid', { exact: true })).toBeVisible()
    await expect(courtsNow.getByText('Unpaid')).toHaveCount(0)
    await expect(page.getByText('Nothing else today')).toHaveCount(0)
    // Courts free for the rest of the day are chips, never cards (none may exist on the seed right now).
    const chips = courtsNow.locator('[aria-label$=", free for the rest of the day"]')
    const chipCount = await chips.count()
    if (chipCount > 0) {
      await expect(courtsNow.getByText('Free for the rest of the day', { exact: true })).toBeVisible()
      const names = (await chips.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? '')))
        .map((label) => label.replace(', free for the rest of the day', ''))
      for (const name of names) {
        await expect(region.getByRole('heading', { level: 3, name, exact: true })).toHaveCount(0)
      }
    }

    for (const colorScheme of ['light', 'dark'] as const) {
      await setColorScheme(page, colorScheme)
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect(
        results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => `${colorScheme} ${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
        'dashboard with live court cards',
      ).toEqual([])
    }
    await page.emulateMedia({ colorScheme: null })
  })
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
