// An invited owner opens the emailed link and is signed in, then asked to set a password (T14.5c). The link is a real
// implicit-flow invite (the session arrives in the URL hash), which the PKCE client used to reject. Local stack only.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createPlatformAdmin, createVenue, deleteVenue, emailText, serviceClient, uniqueEmail } from './support/helpers.ts'
import { E2E_PORT } from './support/ports.ts'

// Locally the function builds the /admin/accept link on the first PUBLIC_SITE_URL (no PUBLIC_ROOT_DOMAIN); on the hosted
// project it is the venue's own subdomain. Point it at the venue host, keeping its path and real token (T53.1: the link
// is Plotline's own page and has no redirect_to).
function onVenueHost(link: string, venueUrl: string) {
  const url = new URL(link)
  return `${venueUrl}${url.pathname}${url.search}`
}

test('an invite link signs the owner in and asks for a password', async ({ page }) => {
  const venue = await createVenue('invite')
  const service = serviceClient()
  const email = `e2e-invitee-${Date.now().toString(36)}@example.com`
  try {
    const { data } = await service.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: `${venue.url}/admin` } }).then((r) => {
      if (r.error) throw r.error
      return r
    })
    await service.from('venue_members').insert({ venue_id: venue.id, user_id: data.user.id, role: 'owner' }).throwOnError()

    await page.goto(data.properties.action_link)
    await expect(page.getByRole('heading', { name: /set your password/i })).toBeVisible()
    expect(page.url()).not.toContain('access_token')
  } finally {
    const { data: userId } = await service.rpc('user_id_by_email', { p_email: email })
    if (userId) {
      await service.from('venue_members').delete().eq('user_id', userId)
      await service.auth.admin.deleteUser(userId)
    }
    await deleteVenue(venue.id)
  }
})

// T14.5d: the first invite was used up (the owner is invited but has no password), so the console re-sends a sign-in
// link; it signs the owner in and asks for a password, like the first invite would have. T17.25 renamed it a fresh
// access link.
test('a platform admin re-sends the invite and the owner signs in with the new link', async ({ page }) => {
  const venue = await createVenue('resend')
  const service = serviceClient()
  const email = `e2e-resend-${Date.now().toString(36)}@example.com`
  try {
    const invited = await service.auth.admin.inviteUserByEmail(email, { redirectTo: `${venue.url}/admin` })
    if (invited.error) throw invited.error
    await service.from('venue_members').insert({ venue_id: venue.id, user_id: invited.data.user.id, role: 'owner' }).throwOnError()

    const admin = await createPlatformAdmin()
    await page.goto(`http://app.localhost:${E2E_PORT}/venues?q=${venue.slug}&open=${venue.id}`)
    await page.getByLabel('Email').fill(admin.email)
    await page.getByLabel('Password').fill(admin.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    // The venue's detail panel (T17.19) stays open from the URL after signing in.
    const card = page.getByRole('dialog', { name: new RegExp(venue.name) }).or(page.getByRole('region', { name: new RegExp(venue.name) }))
    await card.getByRole('button', { name: 'Send invite', exact: true }).click()
    await card.getByLabel('Owner email').fill(email)
    await card.getByRole('button', { name: 'Send invite' }).click()
    await expect(card.getByRole('status')).toContainText('fresh access link is on its way')

    const text = await emailText(email, /fresh Plotline access link/i)
    const link = text.match(/https?:\/\/\S+\/admin\/accept\?\S+/)?.[0]
    expect(link, 'an accept link in the resent email').toBeTruthy()
    expect(text).not.toContain('/auth/v1/verify')
    expect(new URL(link!).searchParams.get('type')).toBe('magiclink')
    const owner = await page.context().browser()!.newContext()
    try {
      const ownerPage = await owner.newPage()
      await ownerPage.goto(onVenueHost(link!, venue.url))
      await ownerPage.getByRole('button', { name: 'Continue to your venue admin' }).click()
      await expect(ownerPage.getByRole('heading', { name: /set your password/i })).toBeVisible()
    } finally {
      await owner.close()
    }
  } finally {
    const { data: userId } = await service.rpc('user_id_by_email', { p_email: email })
    if (userId) {
      await service.from('venue_members').delete().eq('user_id', userId)
      await service.auth.admin.deleteUser(userId)
    }
    await deleteVenue(venue.id)
  }
})

// T53.2: an old-style link (Supabase's own verify endpoint, which links sent before T53.1 still use) that was already
// used or has expired comes back to <venue>/admin#error=access_denied&error_code=otp_expired…, which nothing used to
// show: the owner saw a bare login page. main.tsx now reads that hash before render and sends the owner to
// /admin/login?link=expired, which says what happened. An active venue shows AdminLoginPage ("Admin log in"); a draft
// venue is invisible to a signed-out visitor, so VenueProvider shows its "Staff sign in" form for every /admin path.
// Each test makes its own venue and email, so the desktop and phone projects never share data.
const EXPIRED_MESSAGE = 'This link was already used or has expired.'

/** A venue that is still a draft: anon can't see it, so only VenueProvider's staff sign-in form shows (as in owner-link-accept.spec.ts). */
async function createDraftVenue() {
  const venue = await createVenue('expired-draft')
  const { error } = await serviceClient().from('venues').update({ status: 'draft' }).eq('id', venue.id)
  if (error) {
    await deleteVenue(venue.id)
    throw error
  }
  return venue
}

/**
 * An old-style invite link that is already spent: a plain GET that does not follow the redirect uses the one-time token
 * up (RESEARCH.md M53: it answers 303 with a session in the hash; the next GET answers 303 with otp_expired).
 */
async function spentInviteLink(page: Page, venueUrl: string, email: string) {
  const { data, error } = await serviceClient().auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: `${venueUrl}/admin` } })
  if (error) throw error
  const link = data.properties.action_link
  const first = await page.request.get(link, { maxRedirects: 0 })
  expect(first.status(), 'the first GET is answered with a redirect').toBe(303)
  // A boolean, so a failure doesn't print the session.
  expect((first.headers()['location'] ?? '').includes('access_token'), 'the first GET used the link up and got a session').toBe(true)
  return link
}

/** Opens the spent link in the test's browser (nothing stored) and expects the login page with the message and no hash. */
async function openSpentLink(page: Page, link: string, heading: 'Admin log in' | 'Staff sign in') {
  await page.goto(link)
  await expect(page).toHaveURL(/\/admin\/login\?/)
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
  const url = new URL(page.url())
  expect(url.pathname).toBe('/admin/login')
  expect(url.searchParams.get('link')).toBe('expired')
  expect(url.hash, 'no error is left in the address bar').toBe('')
  await expect(page.getByRole('alert')).toContainText(EXPIRED_MESSAGE)
}

/** Removes the invited account, then the venue, and checks both are gone (no membership was made). */
async function cleanupInvitee(venueId: string, email: string) {
  const service = serviceClient()
  const { data: userId } = await service.rpc('user_id_by_email', { p_email: email })
  if (userId) {
    const { error } = await service.auth.admin.deleteUser(userId)
    if (error) throw error
  }
  await deleteVenue(venueId)
  expect((await service.rpc('user_id_by_email', { p_email: email })).data, `${email} removed`).toBeNull()
  const { data: left } = await service.from('venues').select('id').eq('id', venueId)
  expect(left, 'venue removed').toEqual([])
}

test('a used old link sends the owner to the login page with a message, and the login still works (T53.2)', async ({ page }) => {
  const venue = await createVenue('expired')
  const email = uniqueEmail('expired')
  try {
    const link = await spentInviteLink(page, venue.url, email)
    await openSpentLink(page, link, 'Admin log in')

    // One alert, above the form; nothing wider than the screen (the phone project is 360px).
    await expect(page.getByRole('alert')).toHaveCount(1)
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)
    expect(await axeBothSchemes(page)).toEqual([])

    // The form works: a wrong password gets its own error, next to the message about the link.
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill('wrong-password-123')
    await page.getByRole('button', { name: 'Log in', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Invalid login credentials' })).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: EXPIRED_MESSAGE })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(2)
  } finally {
    await cleanupInvitee(venue.id, email)
  }
})

test('a used old link to a draft venue shows the message above its staff sign-in form (T53.2)', async ({ page }) => {
  const venue = await createDraftVenue()
  const email = uniqueEmail('expired-draft')
  try {
    const link = await spentInviteLink(page, venue.url, email)
    await openSpentLink(page, link, 'Staff sign in')
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  } finally {
    await cleanupInvitee(venue.id, email)
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
