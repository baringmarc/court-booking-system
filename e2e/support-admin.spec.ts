// T41.1: a platform admin (Plotline support) who is NOT a member sets up a draft venue from its /admin: adds a court and
// a rate, completes the setup checklist and publishes. Own E2E venue and own platform-admin user, both removed in
// `afterEach`. Desktop and 360px, axe in both color schemes.
// Sources: label 'Staff sign in' / 'Email' / 'Password' / 'Sign in' (VenueProvider StaffSignIn); 'Create court', 'Name',
// 'Default hourly rate' (CourtEditPage); 'New payment account' form with 'Label', 'Account name', 'Account or mobile
// number', 'Add account', and the 'Payment instructions' form with 'Save instructions' (PaymentAccountForm, SettingsPage);
// region 'Set up your venue', '<n> of 4 done', 'Publish venue' (SetupChecklist); venue_setup_status labels (migration
// 20261105015941).
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { E2E_PREFIX, axeBothSchemes, createPlatformAdmin, createPlayer, createVenue, deleteVenue, serviceClient } from './support/helpers.ts'

type E2EVenue = Awaited<ReturnType<typeof createVenue>>
let venue: E2EVenue | undefined
let platformEmail: string | undefined

test.beforeEach(async () => {
  venue = await createVenue('support-admin')
  const service = serviceClient()
  // Draft, with no court (so courts and rates are open) and no payment details; createVenue's hours are legacy only, so the checklist's hours item is open too.
  await service.from('venues').update({ status: 'draft' }).eq('id', venue.id).throwOnError()
  await service.from('courts').delete().eq('venue_id', venue.id).throwOnError()
})

test.afterEach(async () => {
  const service = serviceClient()
  if (venue) {
    await service.from('venue_payment_accounts').delete().eq('venue_id', venue.id)
    await deleteVenue(venue.id)
  }
  venue = undefined
  if (platformEmail) {
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 })
    const user = data.users.find((u) => u.email === platformEmail)
    if (user) {
      await service.from('platform_admins').delete().eq('user_id', user.id)
      await service.auth.admin.deleteUser(user.id)
    }
  }
  platformEmail = undefined
})

test('a platform admin who is not a member sets up and publishes a draft venue (T41.1)', async ({ page }) => {
  const platform = await createPlatformAdmin()
  platformEmail = platform.email
  const { count: members } = await serviceClient().from('venue_members').select('user_id', { count: 'exact', head: true }).eq('venue_id', venue!.id)
  expect(members, 'the venue has no members: support is not one').toBe(0)

  await page.goto(`${venue!.url}/admin`)
  // A draft venue is invisible to anon, so its host shows the "Staff sign in" form first (VenueProvider).
  await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible()
  await page.getByLabel('Email').fill(platform.email)
  await page.getByLabel('Password').fill(platform.password)
  await page.getByRole('button', { name: 'Sign in' }).click()

  // The dashboard, not "Admins only", with the support mark in the topbar.
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Admins only' })).toHaveCount(0)
  await expect(page.locator('header.admin-topbar').getByText('Plotline support')).toBeVisible()

  // Nothing is done yet: createVenue only writes the legacy operating_hours, and the venue uses court schedules
  // (venue_schedule_state.schedule_v2_active is true for new venues), so venue_setup_status counts hours per active court
  // and the venue has no court and no venue_open_periods.
  const checklist = page.getByRole('region', { name: 'Set up your venue' })
  await expect(checklist.getByText('0 of 4 done')).toBeVisible()
  await expect(checklist.getByRole('button', { name: 'Publish venue' })).toBeDisabled()
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow, 'the dashboard scrolls sideways').toBeLessThanOrEqual(0)
  expect(await axeBothSchemes(page)).toEqual([])

  // A court with its rate (the court form's "Default hourly rate").
  await page.goto(`${venue!.url}/admin/courts/new`)
  await expect(page.getByRole('heading', { name: 'Add court' })).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill(`${E2E_PREFIX} Support Court`)
  await page.getByLabel('Default hourly rate').fill('800')
  await page.getByRole('button', { name: 'Create court' }).click()
  await expect(page).toHaveURL(/\/admin\/courts\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { name: `${E2E_PREFIX} Support Court` })).toBeVisible()

  // Opening hours through the schedule editor (labels from WeeklyHoursEditor, as e2e/weekly-hours.spec.ts uses them): a
  // court inherits the venue's periods, so hours are done once the venue has saved some. Closing 9 PM makes a real change.
  await page.goto(`${venue!.url}/admin/schedule`)
  await expect(page.getByRole('switch', { name: 'Monday open' })).toBeVisible()
  await page.getByLabel('Monday closes').selectOption({ label: '9 PM' })
  await page.getByRole('button', { name: 'Review & save' }).click()
  await page.getByRole('dialog', { name: 'Review changes' }).getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0)

  // Payment account and instructions.
  await page.goto(`${venue!.url}/admin/settings/payments`)
  const account = page.getByRole('form', { name: 'New payment account' })
  await account.getByLabel(/^Label/).fill(`${E2E_PREFIX} Support GCash`)
  await account.getByLabel('Account name').fill('E2E Support')
  await account.getByLabel('Account or mobile number').fill('0917 000 4141')
  await account.getByRole('button', { name: 'Add account' }).click()
  await expect(page.getByRole('list', { name: 'Payment accounts in order' }).getByText(`${E2E_PREFIX} Support GCash`, { exact: true })).toBeVisible()
  const instructions = page.getByRole('form', { name: 'Payment instructions' })
  await instructions.getByRole('textbox').fill('Send the fee to the account above and upload your receipt.')
  await instructions.getByRole('button', { name: 'Save instructions' }).click()
  await expect(instructions.getByRole('status')).toHaveText('Saved')

  // All four required items are done (T51.1: instructions are not an item); publish.
  await page.goto(`${venue!.url}/admin`)
  await expect(checklist.getByText('4 of 4 done')).toBeVisible()
  await expect(checklist.getByRole('button', { name: 'Publish venue' })).toBeEnabled()
  await checklist.getByRole('button', { name: 'Publish venue' }).click()

  // Published: the checklist is gone and the venue is active; support is still not a member.
  await expect(checklist).toHaveCount(0)
  await expect.poll(async () => {
    const { data } = await serviceClient().from('venues').select('status').eq('id', venue!.id).single().throwOnError()
    return data.status
  }).toBe('active')
  await expect(page.locator('header.admin-topbar').getByText('Plotline support')).toBeVisible()
  const { count: after } = await serviceClient().from('venue_members').select('user_id', { count: 'exact', head: true }).eq('venue_id', venue!.id)
  expect(after, 'working in the venue did not make support a member').toBe(0)
  expect(await axeBothSchemes(page)).toEqual([])
})

test('a signed-in account that is neither a member nor a platform admin still gets "Admins only" (T41.1)', async ({ page }) => {
  // Active venue so its public host loads; a plain player is not staff anywhere.
  await serviceClient().from('venues').update({ status: 'active' }).eq('id', venue!.id).throwOnError()
  const player = await createPlayer('support-none')
  try {
    await page.goto(`${venue!.url}/admin/login`)
    await page.getByLabel('Email').fill(player.email)
    await page.getByLabel('Password').fill(player.password)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('heading', { name: 'Admins only' })).toBeVisible()
    await expect(page.getByText('Plotline support')).toHaveCount(0)
  } finally {
    await serviceClient().auth.admin.deleteUser(player.id)
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
