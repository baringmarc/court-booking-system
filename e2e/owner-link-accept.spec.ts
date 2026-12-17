// T53.1: the invite and fresh-access emails link Plotline's own /admin/accept page, not Supabase's verify endpoint. A
// plain GET of that link (what a mail scanner or an in-app browser does) leaves the one-time token unspent; the owner's
// button press signs in. Venues here are drafts: a draft is invisible to a signed-out visitor, so the page must not
// depend on the venue or the router. Local stack only.
import { createClient } from '@supabase/supabase-js'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { axeBothSchemes, createPlatformAdmin, createVenue, deleteVenue, emailText, serviceClient, uniqueEmail } from './support/helpers.ts'
import { localSupabase } from './support/local.ts'

const CONTINUE = 'Continue to your venue admin'

async function sessionToken(email: string, password: string) {
  const { url, publishableKey } = localSupabase()
  const client = createClient(url, publishableKey, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data.session.access_token
}

async function callAs(token: string, body: unknown) {
  const { url, publishableKey } = localSupabase()
  const res = await fetch(`${url}/functions/v1/invite-venue-owner`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, text, json: JSON.parse(text || 'null') as Record<string, unknown> | null }
}

/** A venue that is still a draft: anon can't see it, so a page that needs the venue or the router would never show. */
async function createDraftVenue() {
  const venue = await createVenue('accept')
  const { error } = await serviceClient().from('venues').update({ status: 'draft' }).eq('id', venue.id)
  if (error) {
    await deleteVenue(venue.id)
    throw error
  }
  return venue
}

/**
 * The accept link in an email's plain text, with its origin pointed at the venue host (locally the function builds it on
 * the first PUBLIC_SITE_URL). Keeps the path and the real token.
 */
function acceptLink(text: string, venueUrl: string) {
  expect(text, 'no Supabase verify link in the email').not.toContain('/auth/v1/verify')
  const link = text.match(/https?:\/\/\S+\/admin\/accept\?\S+/)?.[0]
  expect(link, 'the /admin/accept link in the email').toBeTruthy()
  const url = new URL(link!)
  expect(url.pathname).toBe('/admin/accept')
  expect(url.searchParams.get('token_hash'), 'token_hash in the link').toBeTruthy()
  return { href: `${venueUrl}${url.pathname}${url.search}`, type: url.searchParams.get('type') }
}

/** Removes what a test made, in foreign-key order (members, the auth user, then the venue), and checks it is gone. */
async function cleanup(venueId: string, email?: string) {
  const service = serviceClient()
  if (email) {
    const { data: userId } = await service.rpc('user_id_by_email', { p_email: email })
    if (userId) {
      await service.from('venue_members').delete().eq('user_id', userId).throwOnError()
      await service.auth.admin.deleteUser(userId)
    }
  }
  await deleteVenue(venueId)
  if (email) expect((await service.rpc('user_id_by_email', { p_email: email })).data, `${email} removed`).toBeNull()
  const { data: left } = await service.from('venues').select('id').eq('id', venueId)
  expect(left, 'venue removed').toEqual([])
}

/** A browser with nothing stored, at the project's viewport: "the wrong app" or another phone (the session lives in localStorage). */
function freshContext(page: Page) {
  return page.context().browser()!.newContext({ viewport: page.viewportSize() ?? undefined })
}

test('a scanner opening the emailed link leaves it usable; the button signs the owner in and the address bar is clean', async ({ page }) => {
  const venue = await createDraftVenue()
  const admin = await createPlatformAdmin()
  const email = uniqueEmail('accept-owner')
  try {
    const res = await callAs(await sessionToken(admin.email, admin.password), { venue_id: venue.id, email })
    expect(res.status).toBe(200)
    expect(res.json).toEqual({ ok: true, invited: true, sent: 'invite', role: 'owner' })
    const link = acceptLink(await emailText(email, /Set up your Plotline account/i), venue.url)
    expect(link.type).toBe('invite')

    // What a mail scanner or an in-app browser does: a plain GET. It gets the page and must not use the token.
    const scan = await page.request.get(link.href)
    expect(scan.status()).toBe(200)
    expect(scan.headers()['content-type']).toContain('text/html')

    await page.goto(link.href)
    await expect(page.getByRole('heading', { name: 'Set up your Plotline account' })).toBeVisible()
    const button = page.getByRole('button', { name: CONTINUE })
    await expect(button).toBeVisible()
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)
    expect(await axeBothSchemes(page)).toEqual([])

    // A reload before the button keeps an unspent link: the token is still in the address bar and the button is back.
    await page.reload()
    await expect(button).toBeVisible()
    expect(page.url()).toContain('token_hash=')

    await button.click()
    await expect(page.getByRole('heading', { name: 'Set your password' })).toBeVisible()
    expect(page.url()).not.toContain('token_hash')
    expect(page.url()).not.toContain('access_token')
  } finally {
    await cleanup(venue.id, email)
  }
})

test('the same link used a second time says it has expired and offers the password log in', async ({ page }) => {
  const venue = await createDraftVenue()
  const admin = await createPlatformAdmin()
  const email = uniqueEmail('accept-twice')
  const contexts: BrowserContext[] = []
  try {
    const first = await freshContext(page)
    contexts.push(first)
    const wrongApp = await freshContext(page)
    contexts.push(wrongApp)
    const res = await callAs(await sessionToken(admin.email, admin.password), { venue_id: venue.id, email })
    expect(res.status).toBe(200)
    const link = acceptLink(await emailText(email, /Set up your Plotline account/i), venue.url)

    // The first use works.
    const owner = await first.newPage()
    await owner.goto(link.href)
    await owner.getByRole('button', { name: CONTINUE }).click()
    await expect(owner.getByRole('heading', { name: 'Set your password' })).toBeVisible()

    // A second browser with no session opens the same link: Supabase refuses the spent token.
    const second = await wrongApp.newPage()
    await second.goto(link.href)
    await expect(second.getByRole('heading', { name: 'Set up your Plotline account' })).toBeVisible()
    await second.getByRole('button', { name: CONTINUE }).click()

    await expect(second.getByRole('heading', { name: 'This link has expired' })).toBeVisible()
    await expect(second.getByRole('alert')).toContainText('This link was already used or has expired.')
    await expect(second.getByRole('button', { name: CONTINUE })).toHaveCount(0)
    expect(second.url()).not.toContain('token_hash')
    expect(await axeBothSchemes(second)).toEqual([])

    const login = second.getByRole('link', { name: 'Log in with your password' })
    await expect(login).toHaveAttribute('href', '/admin/login')
    await login.click()
    await expect(second).toHaveURL(/\/admin\/login$/)
  } finally {
    for (const context of contexts) await context.close()
    await cleanup(venue.id, email)
  }
})

test('a fresh access link for an account without a password opens the same page and signs in from another browser', async ({ page }) => {
  const venue = await createDraftVenue()
  const admin = await createPlatformAdmin()
  const email = uniqueEmail('accept-link')
  const service = serviceClient()
  const contexts: BrowserContext[] = []
  try {
    // An account that was invited but never set a password gets the "link" kind (as invite-link.spec.ts sets one up).
    const invited = await service.auth.admin.inviteUserByEmail(email)
    if (invited.error) throw invited.error
    await service.from('venue_members').insert({ venue_id: venue.id, user_id: invited.data.user.id, role: 'owner' }).throwOnError()

    const res = await callAs(await sessionToken(admin.email, admin.password), { venue_id: venue.id, email })
    expect(res.json).toEqual({ ok: true, invited: false, sent: 'link', role: 'owner' })
    const link = acceptLink(await emailText(email, /fresh Plotline access link/i), venue.url)
    expect(link.type).toBe('magiclink')

    const wrongApp = await freshContext(page)
    contexts.push(wrongApp)
    const owner = await wrongApp.newPage()
    await owner.goto(link.href)
    await expect(owner.getByRole('heading', { name: 'Sign in to Plotline' })).toBeVisible()
    expect(await axeBothSchemes(owner)).toEqual([])
    await owner.getByRole('button', { name: CONTINUE }).click()
    await expect(owner.getByRole('heading', { name: 'Set your password' })).toBeVisible()
    expect(owner.url()).not.toContain('token_hash')
  } finally {
    for (const context of contexts) await context.close()
    await cleanup(venue.id, email)
  }
})

test('a link without a usable token says it is not valid and offers no button', async ({ page }) => {
  const venue = await createDraftVenue()
  try {
    // T53.3: `recovery` is a valid type now (e2e/admin-password-reset.spec.ts); another one the page never takes stays invalid.
    for (const path of ['/admin/accept', '/admin/accept?token_hash=abc&type=email_change', '/admin/accept?type=invite']) {
      await page.goto(`${venue.url}${path}`)
      await expect(page.getByRole('heading', { name: "This link isn't valid" }), path).toBeVisible()
      await expect(page.getByRole('button', { name: CONTINUE }), path).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Log in with your password' }), path).toHaveAttribute('href', '/admin/login')
    }
    expect(await axeBothSchemes(page)).toEqual([])
  } finally {
    await cleanup(venue.id)
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
