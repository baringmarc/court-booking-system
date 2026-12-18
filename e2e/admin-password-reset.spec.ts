// T53.3: an owner or staff member who forgot the password asks for a reset link from the admin login. The page is
// Plotline's own /admin/forgot-password (no venue shell, so it works for a draft venue too); the emailed link opens
// /admin/accept?token_hash=…&type=recovery on the page's own origin, where a button (not a plain GET) uses the token up,
// then the owner chooses a new password. Local stack only: the recovery template comes from supabase/config.toml, so
// the stack was restarted (stop, then start) to load it.
//
// Selector collisions (grepped in src/): "Forgot your password?" is only on /admin/login and a draft venue's Staff sign in
// form. "Reset your password" is the h1 of both the forgot page and the accept page's recovery step, "Continue to reset
// your password" is the recovery button, and "Log in with your password" is the accept page's expired-state link, so
// every query here uses the full name with `exact: true`. `getByLabel('Password')` would match both recovery fields, so
// the recovery step uses "New password" and "Confirm password". On the login page `submitAdminLogin`'s
// `getByLabel('Password')` is unaffected: the new link is not a labelled control.
// Local Auth answers a known address's second request within 1 s with a 429, so no test asks twice for one address.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { addVenueStaff, axeBothSchemes, createPlayer, createVenue, deleteVenue, emailText, serviceClient, submitAdminLogin, uniqueEmail } from './support/helpers.ts'
import { localSupabase } from './support/local.ts'

const GENERIC = 'If that email has an account, a reset link is on its way.'
const NEW_PASSWORD = 'e2e-new-password-456'
const RESET_SUBJECT = /Reset your Plotline password/i
const CONTINUE = 'Continue to reset your password'
const SEND = 'Email me a reset link'

/** A venue that is still a draft: anon can't see it, so a page that needs the venue or the router would never show. */
async function createDraftVenue() {
  const venue = await createVenue('reset-draft')
  const { error } = await serviceClient().from('venues').update({ status: 'draft' }).eq('id', venue.id)
  if (error) {
    await deleteVenue(venue.id)
    throw error
  }
  return venue
}

/**
 * The recovery link in an email's plain text. Locally GoTrue fills `{{ .RedirectTo }}` from the `redirectTo` the forgot
 * page sent, so the link is already on that page's own origin: no rewriting. Checks the shape the template builds.
 */
function resetLink(text: string, venueUrl: string) {
  expect(text, 'no Supabase verify link in the email').not.toContain('/auth/v1/verify')
  const raw = text.match(/https?:\/\/[^\s)\]>"']+\/admin\/accept\?[^\s)\]>"']+/)?.[0]
  expect(raw, 'the /admin/accept link in the reset email').toBeTruthy()
  const url = new URL(raw!.replaceAll('&amp;', '&'))
  expect(url.origin, "the link is on the page's own origin").toBe(new URL(venueUrl).origin)
  expect(url.pathname).toBe('/admin/accept')
  expect(url.searchParams.get('type')).toBe('recovery')
  expect(url.searchParams.get('token_hash'), 'token_hash in the link').toBeTruthy()
  return url.href
}

/** Removes what a test made, in foreign-key order (members, the auth users, then the venue), and checks it is gone. */
async function cleanup(venueId: string, emails: string[] = []) {
  const service = serviceClient()
  for (const email of emails) {
    const { data: userId } = await service.rpc('user_id_by_email', { p_email: email })
    if (userId) {
      await service.from('venue_members').delete().eq('user_id', userId).throwOnError()
      await service.auth.admin.deleteUser(userId)
    }
  }
  await deleteVenue(venueId)
  for (const email of emails) expect((await service.rpc('user_id_by_email', { p_email: email })).data, `${email} removed`).toBeNull()
  const { data: left } = await service.from('venues').select('id').eq('id', venueId)
  expect(left, 'venue removed').toEqual([])
}

/** A browser with nothing stored, at the project's viewport: the owner's phone or "the wrong app" (the session lives in localStorage). */
function freshContext(page: Page) {
  return page.context().browser()!.newContext({ viewport: page.viewportSize() ?? undefined })
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)
}

/** The Supabase session keys in this page's localStorage: empty until a link or a login has been used. */
function storedSessions(page: Page) {
  return page.evaluate<string[]>("Object.keys(window.localStorage).filter((key) => key.endsWith('-auth-token'))")
}

/** Opens the forgot-password page directly and asks for a reset link for `email`; returns once the answer shows. */
async function requestReset(page: Page, venueUrl: string, email: string) {
  await page.goto(`${venueUrl}/admin/forgot-password`)
  await expect(page.getByRole('heading', { level: 1, name: 'Reset your password', exact: true })).toBeVisible()
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: SEND, exact: true }).click()
  const status = page.getByRole('status')
  await expect(status).toHaveText(GENERIC)
  await expect(page.getByRole('alert')).toHaveCount(0)
  return (await status.textContent())?.trim()
}

test('an owner asks for a reset link from the admin login, a scanner leaves it usable, and the new password replaces the old one', async ({ page }) => {
  const venue = await createVenue('reset')
  const owner = await createPlayer('reset-owner')
  const contexts: BrowserContext[] = []
  try {
    await addVenueStaff(venue.id, owner.id, 'owner')

    // The admin login has the link; it leaves the venue shell for a page of its own.
    await page.goto(`${venue.url}/admin/login`)
    await expect(page.getByRole('heading', { name: 'Admin log in' })).toBeVisible()
    // The login page sits in the admin shell, whose header links "View public site"; the forgot page has no shell.
    await expect(page.getByRole('link', { name: 'View public site', exact: true })).toBeVisible()
    const forgot = page.getByRole('link', { name: 'Forgot your password?', exact: true })
    await expect(forgot).toBeVisible()
    await expect(forgot).toHaveAttribute('href', '/admin/forgot-password')
    await forgot.click()
    await expect(page).toHaveURL(/\/admin\/forgot-password$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Reset your password', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'View public site', exact: true })).toHaveCount(0)
    await expectNoOverflow(page)
    expect(await axeBothSchemes(page)).toEqual([])

    await page.getByLabel('Email', { exact: true }).fill(owner.email)
    await page.getByRole('button', { name: SEND, exact: true }).click()
    await expect(page.getByRole('status')).toHaveText(GENERIC)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Back to log in', exact: true })).toHaveAttribute('href', '/admin/login')
    await expectNoOverflow(page)
    expect(await axeBothSchemes(page)).toEqual([])

    const href = resetLink(await emailText(owner.email, RESET_SUBJECT), venue.url)

    // What a mail scanner or an in-app browser does: a plain GET. It gets the page and must not use the token.
    const scan = await page.request.get(href)
    expect(scan.status()).toBe(200)
    expect(scan.headers()['content-type']).toContain('text/html')

    // The owner opens it in another browser: nothing is verified, no session exists, the token is still in the address.
    const fresh = await freshContext(page)
    contexts.push(fresh)
    const ownerPage = await fresh.newPage()
    await ownerPage.goto(href)
    await expect(ownerPage.getByRole('heading', { level: 1, name: 'Reset your password', exact: true })).toBeVisible()
    await expect(ownerPage.getByText('Tap the button to continue and choose a new password.')).toBeVisible()
    const button = ownerPage.getByRole('button', { name: CONTINUE, exact: true })
    await expect(button).toBeVisible()
    await expect(ownerPage.getByRole('heading', { name: 'Choose a new password', exact: true })).toHaveCount(0)
    expect(ownerPage.url()).toContain('token_hash=')
    expect(await storedSessions(ownerPage)).toEqual([])
    await expectNoOverflow(ownerPage)
    expect(await axeBothSchemes(ownerPage)).toEqual([])

    // A reload before the button keeps an unspent link.
    await ownerPage.reload()
    await expect(button).toBeVisible()
    expect(ownerPage.url()).toContain('token_hash=')

    // The button verifies it; then the page asks for a new password, with no way to skip it, and the token leaves the address bar.
    await button.click()
    await expect(ownerPage.getByRole('heading', { level: 1, name: 'Choose a new password', exact: true })).toBeVisible()
    expect(ownerPage.url()).not.toContain('token_hash')
    expect(new URL(ownerPage.url()).pathname).toBe('/admin/accept')
    expect(await storedSessions(ownerPage), 'the link was verified, so a session is stored').not.toEqual([])
    await expect(ownerPage.getByRole('button', { name: 'Skip for now', exact: true })).toHaveCount(0)
    await expectNoOverflow(ownerPage)
    expect(await axeBothSchemes(ownerPage)).toEqual([])

    await ownerPage.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
    await ownerPage.getByLabel('Confirm password', { exact: true }).fill(NEW_PASSWORD)
    await ownerPage.getByRole('button', { name: 'Save new password', exact: true }).click()
    await expect.poll(() => new URL(ownerPage.url()).pathname).toBe('/admin')
    await expect(ownerPage.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
    await expect(ownerPage.getByRole('heading', { name: 'Choose a new password', exact: true })).toHaveCount(0)

    // The old password is refused; the new one logs in.
    await page.goto(`${venue.url}/admin/login`)
    await submitAdminLogin(page, owner.email, owner.password)
    await expect(page.getByRole('alert')).toContainText(/invalid login credentials/i)
    await expect(page).toHaveURL(/\/admin\/login$/)

    await page.goto(`${venue.url}/admin/login`)
    await submitAdminLogin(page, owner.email, NEW_PASSWORD)
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
    await expect.poll(() => new URL(page.url()).pathname).toBe('/admin')
  } finally {
    for (const context of contexts) await context.close()
    await cleanup(venue.id, [owner.email])
  }
})

test('an unknown address gets exactly the same answer and no email', async ({ page }) => {
  const venue = await createVenue('reset-unknown')
  const known = await createPlayer('reset-known')
  const unknown = uniqueEmail('reset-nobody')
  try {
    const unknownAnswer = await requestReset(page, venue.url, unknown)
    const knownAnswer = await requestReset(page, venue.url, known.email)
    expect(unknownAnswer).toBe(GENERIC)
    expect(knownAnswer).toBe(unknownAnswer)

    // An absent email can't be polled for: the known address's email arrived after the unknown one's request, so the
    // unknown address's mailbox would hold its email by now if one had been sent.
    await emailText(known.email, RESET_SUBJECT)
    const { mailpitUrl } = localSupabase()
    const res = await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${unknown}`)}`)
    const body = (await res.json()) as { messages: { Subject: string }[] }
    expect(body.messages, `no email for ${unknown}`).toEqual([])
  } finally {
    await cleanup(venue.id, [known.email])
  }
})

test("a draft venue's signed-out owner finds Forgot your password? on Staff sign in and can ask for a reset link", async ({ page }) => {
  const venue = await createDraftVenue()
  const owner = await createPlayer('reset-draft')
  try {
    await addVenueStaff(venue.id, owner.id, 'owner')

    // A draft is invisible to a signed-out visitor, so /admin shows only the staff sign-in form.
    await page.goto(`${venue.url}/admin`)
    await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible()
    const link = page.getByRole('link', { name: 'Forgot your password?', exact: true })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', '/admin/forgot-password')
    await expectNoOverflow(page)
    await link.click()

    await expect(page).toHaveURL(/\/admin\/forgot-password$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Reset your password', exact: true })).toBeVisible()
    await page.getByLabel('Email', { exact: true }).fill(owner.email)
    await page.getByRole('button', { name: SEND, exact: true }).click()
    await expect(page.getByRole('status')).toHaveText(GENERIC)
    resetLink(await emailText(owner.email, RESET_SUBJECT), venue.url)

    // The way back is the venue's own sign-in, which for a draft is the staff form.
    const back = page.getByRole('link', { name: 'Back to log in', exact: true })
    await expect(back).toHaveAttribute('href', '/admin/login')
    await back.click()
    await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible()
  } finally {
    await cleanup(venue.id, [owner.email])
  }
})

test('a reset link used a second time says it has expired and offers the password log in', async ({ page }) => {
  const venue = await createVenue('reset-twice')
  const owner = await createPlayer('reset-twice')
  const contexts: BrowserContext[] = []
  try {
    await addVenueStaff(venue.id, owner.id, 'owner')
    await requestReset(page, venue.url, owner.email)
    const href = resetLink(await emailText(owner.email, RESET_SUBJECT), venue.url)
    const first = await freshContext(page)
    contexts.push(first)
    const second = await freshContext(page)
    contexts.push(second)

    // The first use works.
    const firstPage = await first.newPage()
    await firstPage.goto(href)
    await firstPage.getByRole('button', { name: CONTINUE, exact: true }).click()
    await expect(firstPage.getByRole('heading', { level: 1, name: 'Choose a new password', exact: true })).toBeVisible()

    // A second browser with no session opens the same link: Supabase refuses the spent token.
    const secondPage = await second.newPage()
    await secondPage.goto(href)
    await expect(secondPage.getByRole('heading', { level: 1, name: 'Reset your password', exact: true })).toBeVisible()
    await secondPage.getByRole('button', { name: CONTINUE, exact: true }).click()

    await expect(secondPage.getByRole('heading', { name: 'This link has expired', exact: true })).toBeVisible()
    await expect(secondPage.getByRole('alert')).toContainText('This link was already used or has expired.')
    await expect(secondPage.getByRole('button', { name: CONTINUE, exact: true })).toHaveCount(0)
    await expect(secondPage.getByRole('heading', { name: 'Choose a new password', exact: true })).toHaveCount(0)
    expect(secondPage.url()).not.toContain('token_hash')
    await expectNoOverflow(secondPage)
    expect(await axeBothSchemes(secondPage)).toEqual([])

    const login = secondPage.getByRole('link', { name: 'Log in with your password', exact: true })
    await expect(login).toHaveAttribute('href', '/admin/login')
    await login.click()
    await expect(secondPage).toHaveURL(/\/admin\/login$/)
  } finally {
    for (const context of contexts) await context.close()
    await cleanup(venue.id, [owner.email])
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
