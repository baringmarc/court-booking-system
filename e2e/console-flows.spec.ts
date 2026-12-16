// The platform console's two journeys (SPEC §10 2026-11-01, T14.14): lead → venue → invite → publish → showcase, and
// an invoice from draft to paid that the venue sees on its statement. Local stack only; teardown removes e2e-* venues,
// their invoices and charges, and E2E-tagged leads.
import { expect, test, type Page } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import {
  E2E_PREFIX, PASSWORD, axeBothSchemes, createPlatformAdmin, createPlayer, createVenue, addVenueStaff, deleteVenue, receiptPng, serviceClient,
} from './support/helpers.ts'
import { localSupabase } from './support/local.ts'
import { createClient } from '@supabase/supabase-js'
import { E2E_PORT } from './support/ports.ts'

const CONSOLE = `http://app.localhost:${E2E_PORT}/`

/** Signs in on `path` (a deep link such as `venues?q=…&open=…`); the guard shows the form first. */
async function signInConsole(page: Page, path = '') {
  const admin = await createPlatformAdmin()
  await page.goto(CONSOLE + path)
  await expect(page.getByRole('heading', { name: 'Platform console' })).toBeVisible()
  await page.getByLabel('Email').fill(admin.email)
  await page.getByLabel('Password').fill(admin.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('main')).toBeVisible()
  return admin
}

test('a lead becomes a published, showcased venue', async ({ page }) => {
  const tag = Date.now().toString(36)
  const slug = `e2e-flow-${tag}`
  const venueName = `${E2E_PREFIX} Flow ${tag}`
  const ownerEmail = `e2e-owner-${tag}@example.com`
  const service = serviceClient()
  await service.from('leads').insert({
    first_name: 'Ana', last_name: 'Reyes', email: ownerEmail, phone: '09171234567', venue_name: venueName,
    location: 'Makati', courts: 2, consented_at: new Date().toISOString(),
  }).throwOnError()

  try {
    await signInConsole(page, `leads?q=${encodeURIComponent(venueName)}`)
    await page.getByRole('main').getByRole('listitem').filter({ hasText: venueName }).getByRole('button', { name: /details/i }).click()
    const lead = page.getByRole('dialog', { name: new RegExp(venueName) }).or(page.getByRole('region', { name: new RegExp(venueName) }))
    await lead.getByRole('button', { name: 'Create venue' }).click()
    await lead.getByLabel('Subdomain').fill(slug)
    await lead.getByRole('button', { name: 'Create venue' }).click()
    await expect(lead.getByRole('status')).toContainText(`${slug}.plotline.fit`)
    await expect(lead.getByRole('status')).not.toContainText(/invit/i)
    await expect(lead.getByRole('link', { name: 'Open admin' })).toHaveAttribute('href', `https://${slug}.plotline.fit/admin`)
    expect(await axeBothSchemes(page)).toEqual([])

    // T41.2: a draft venue and the lead marked won, with nobody invited yet.
    const { data: venue } = await service.from('venues').select('id, status').eq('slug', slug).single().throwOnError()
    expect(venue!.status).toBe('draft')
    const { data: won } = await service.from('leads').select('status').eq('email', ownerEmail).single().throwOnError()
    expect(won!.status).toBe('won')
    expect((await service.from('venue_members').select('user_id').eq('venue_id', venue!.id).throwOnError()).data).toEqual([])

    // The venue's panel offers "Send invite", seeded with the won lead's email; sending it makes the owner.
    await page.goto(`${CONSOLE}venues?q=${slug}&open=${venue!.id}`)
    const invitePanel = page.getByRole('dialog', { name: new RegExp(venueName) }).or(page.getByRole('region', { name: new RegExp(venueName) }))
    await invitePanel.getByRole('button', { name: 'Send invite', exact: true }).click()
    await expect(invitePanel.getByLabel('Owner email')).toHaveValue(ownerEmail)
    await invitePanel.getByRole('button', { name: 'Send invite', exact: true }).click()
    await expect(invitePanel.getByRole('status')).toContainText(`is on its way to ${ownerEmail}`)
    await expect.poll(async () => (await service.rpc('user_id_by_email', { p_email: ownerEmail })).data).not.toBeNull()
    const { data: ownerId } = await service.rpc('user_id_by_email', { p_email: ownerEmail }).throwOnError()
    const { data: member } = await service.from('venue_members').select('role').eq('venue_id', venue!.id).eq('user_id', ownerId!).single().throwOnError()
    expect(member!.role).toBe('owner')
    await service.auth.admin.updateUserById(ownerId!, { password: PASSWORD, email_confirm: true, user_metadata: { password_set: true } })

    // The owner finishes setup. Account details and player instructions remain independent publication requirements.
    await service.from('courts').insert({ venue_id: venue!.id, name: `${E2E_PREFIX} Flow Court`, sport: 'tennis', default_hourly_rate: 600 }).throwOnError()
    await service.from('venue_payment_accounts').insert({ venue_id: venue!.id, label: `${E2E_PREFIX} GCash`, account_name: 'Ana Reyes', account_number: '0917 000 1111' }).throwOnError()
    const owner = await page.context().browser()!.newContext()
    const ownerPage = await owner.newPage()
    try {
      await ownerPage.goto(`http://${slug}.localhost:${E2E_PORT}/admin/login`)
      // A draft venue is invisible to anon, so its host shows the "Staff sign in" form first (VenueProvider).
      await expect(ownerPage.getByRole('heading', { name: 'Staff sign in' })).toBeVisible()
      await ownerPage.getByLabel('Email').fill(ownerEmail)
      await ownerPage.getByLabel('Password').fill(PASSWORD)
      await ownerPage.getByRole('button', { name: 'Sign in' }).click()
      await expect(ownerPage.getByRole('heading', { name: 'Set up your venue' })).toBeVisible()
      const accountRow = ownerPage.getByRole('listitem').filter({ hasText: 'Add a payment account with an account number' })
      await expect(accountRow.getByText('Done')).toBeVisible()
      // T51.1: instructions are not a checklist item; with court, price, hours and account done, the venue is ready.
      await expect(ownerPage.getByRole('listitem').filter({ hasText: 'Add payment instructions' })).toHaveCount(0)
      await expect(ownerPage.getByRole('button', { name: 'Publish venue' })).toBeEnabled()

      await ownerPage.goto(`http://${slug}.localhost:${E2E_PORT}/admin/settings/payments`)
      const instructions = ownerPage.getByRole('textbox', { name: /shown to players/i })
      // T51.1: a venue made in the console already holds Plotline's default instructions; there is no Use example button.
      const defaultText = 'Send your payment to one of the accounts above, then upload a screenshot of your receipt below.'
      await expect(instructions).toHaveValue(defaultText)
      await expect(ownerPage.getByRole('button', { name: 'Use example' })).toHaveCount(0)
      expect((await service.from('venue_settings').select('payment_instructions').eq('venue_id', venue!.id).single().throwOnError()).data!.payment_instructions).toBe(defaultText)
      await instructions.fill(`${E2E_PREFIX} Pay to GCash 0917 000 1111`)
      await ownerPage.getByRole('button', { name: 'Save instructions' }).click()
      await expect(ownerPage.getByText('Saved', { exact: true })).toBeVisible()
      await expect.poll(async () => (await service.from('venue_settings').select('payment_instructions').eq('venue_id', venue!.id).single()).data?.payment_instructions)
        .toBe(`${E2E_PREFIX} Pay to GCash 0917 000 1111`)

      await ownerPage.goto(`http://${slug}.localhost:${E2E_PORT}/admin`)
      await expect(ownerPage.getByRole('listitem').filter({ hasText: 'Add payment instructions' })).toHaveCount(0)
      // T35.1: on the draft, Today's courts explains instead of failing; right after publishing (no reload) it shows the grid.
      const todaysCourts = ownerPage.locator('section[aria-labelledby="day-view-heading"]')
      await expect(todaysCourts.getByText('Players can book once you publish your venue. Your courts and their free times show here then.')).toBeVisible()
      await expect(todaysCourts).not.toContainText('This venue is not taking bookings right now.')
      await ownerPage.getByRole('button', { name: 'Publish venue' }).click()
      await expect(ownerPage.getByRole('heading', { name: 'Set up your venue' })).toHaveCount(0)
      // T42.5: a phone opens on Now & next, which says the day is empty in its own words; the timeline is one tap away.
      const openFull = todaysCourts.getByRole('button', { name: 'Open full-day timeline' })
      await todaysCourts.getByText(/^No bookings today yet\./).or(openFull).first().waitFor()
      if (await openFull.isVisible()) {
        await expect(todaysCourts.getByText('Nothing playing now or later today.')).toBeVisible()
        await openFull.click()
      }
      // T42.3: a day with no bookings says so and keeps its empty grid behind Show full day.
      await expect(todaysCourts.getByText(/^No bookings today yet\./)).toBeVisible()
      await todaysCourts.getByRole('button', { name: 'Show full day' }).click()
      await expect(todaysCourts.getByRole('region', { name: 'Courts by hour' })).toBeVisible()
      await expect(todaysCourts).not.toContainText('This venue is not taking bookings right now.')
      await expect(todaysCourts.getByRole('button', { name: 'Try again' })).toHaveCount(0)

      // The venue can still save its city, but platform approval controls public listing.
      const { url, publishableKey } = localSupabase()
      const anon = createClient(url, publishableKey, { auth: { persistSession: false } })
      expect((await anon.from('public_venues').select('slug').eq('slug', slug)).data).toHaveLength(0)
      await ownerPage.goto(`http://${slug}.localhost:${E2E_PORT}/admin/settings/venue`)
      await expect(ownerPage.getByLabel('List this venue on the Plotline website')).toHaveCount(0)
      await ownerPage.getByLabel('City').fill('Makati')
      await ownerPage.getByRole('button', { name: 'Save city' }).click()
      await expect(ownerPage.getByText('Saved', { exact: true })).toBeVisible()
      await ownerPage.reload()
      await expect(ownerPage.getByLabel('City')).toHaveValue('Makati')
      expect(await axeBothSchemes(ownerPage)).toEqual([])

      // An owner cannot call the platform action or reach its console controls.
      const ownerClient = createClient(url, publishableKey, { auth: { persistSession: false } })
      await ownerClient.auth.signInWithPassword({ email: ownerEmail, password: PASSWORD })
      const denied = await ownerClient.rpc('set_venue_showcase_approval', { p_venue_id: venue!.id, p_approved: true })
      expect(denied.error?.hint).toBe('not_platform_admin')
      await ownerPage.goto(CONSOLE)
      await ownerPage.getByLabel('Email').fill(ownerEmail)
      await ownerPage.getByLabel('Password').fill(PASSWORD)
      await ownerPage.getByRole('button', { name: 'Sign in' }).click()
      await expect(ownerPage.getByRole('heading', { name: 'Platform admins only' })).toBeVisible()
      await expect(ownerPage.getByRole('button', { name: 'Approve showcase' })).toHaveCount(0)

      // Platform staff approve in the console; the public read and reload reflect the saved decision. The venue's panel
      // is reopened from the URL (?open=), so a reload shows the same view.
      await page.goto(`${CONSOLE}venues?q=${slug}&open=${venue!.id}`)
      const venueCard = page.getByRole('dialog', { name: new RegExp(venueName) }).or(page.getByRole('region', { name: new RegExp(venueName) }))
      await expect(venueCard.getByText('Showcase: Not approved', { exact: true })).toBeVisible()
      await venueCard.getByRole('button', { name: 'Approve showcase' }).click()
      await expect(venueCard.getByText('Showcase: Approved', { exact: true })).toBeVisible()
      await expect.poll(async () => (await anon.from('public_venues').select('slug, city').eq('slug', slug)).data)
        .toEqual([{ slug, city: 'Makati' }])
      await page.reload()
      await expect(venueCard.getByText('Showcase: Approved', { exact: true })).toBeVisible()
      await expect(venueCard.getByRole('button', { name: 'Send invite', exact: true })).toBeVisible()
      expect(await axeBothSchemes(page)).toEqual([])

      page.once('dialog', (dialog) => dialog.accept())
      await venueCard.getByRole('button', { name: 'Suspend', exact: true }).click()
      await expect(venueCard.getByRole('button', { name: 'Reactivate', exact: true })).toBeVisible()
      await expect.poll(async () => (await anon.from('public_venues').select('slug').eq('slug', slug)).data).toEqual([])
      await venueCard.getByRole('button', { name: 'Reactivate', exact: true }).click()
      await expect(venueCard.getByRole('button', { name: 'Suspend', exact: true })).toBeVisible()
      await expect.poll(async () => (await anon.from('public_venues').select('slug').eq('slug', slug)).data).toEqual([{ slug }])

      await venueCard.getByRole('button', { name: 'Remove from showcase' }).click()
      await expect(venueCard.getByText('Showcase: Not approved', { exact: true })).toBeVisible()
      await expect.poll(async () => (await anon.from('public_venues').select('slug').eq('slug', slug)).data).toEqual([])
      await page.reload()
      await expect(venueCard.getByText('Showcase: Not approved', { exact: true })).toBeVisible()

    } finally {
      await owner.close()
    }

    // The console lists the venue as active.
    await page.goto(`${CONSOLE}venues?q=${slug}&status=active`)
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: slug })).toContainText('active')
  } finally {
    // Other specs read venue_settings with .single(), so this venue must not outlive the test.
    const { data: created } = await service.from('venues').select('id').eq('slug', slug).maybeSingle()
    if (created) {
      await service.from('venue_payment_accounts').delete().eq('venue_id', created.id)
      await service.from('venue_members').delete().eq('venue_id', created.id).throwOnError()
      await deleteVenue(created.id)
      expect((await service.from('venues').select('id').eq('id', created.id).throwOnError()).data).toEqual([])
    }
    await service.from('leads').delete().eq('venue_name', venueName).throwOnError()
    expect((await service.from('leads').select('id').eq('venue_name', venueName).throwOnError()).data).toEqual([])
    // The owner account made by "Send invite" goes last, after its membership.
    const { data: ownerUser } = await service.rpc('user_id_by_email', { p_email: ownerEmail })
    if (ownerUser) {
      await service.from('venue_members').delete().eq('user_id', ownerUser)
      await service.auth.admin.deleteUser(ownerUser)
    }
  }
})

test('an invoice goes from draft to sent to paid, and the venue sees it on its statement', async ({ page }) => {
  const venue = await createVenue('invoice')
  try {
    const service = serviceClient()
    const { data: court } = await service.from('courts').select('id').eq('venue_id', venue.id).single().throwOnError()
    const month = '2026-01-01'
    const { data: invoice } = await service.from('invoices').insert({ venue_id: venue.id, billing_month: month }).select('id').single().throwOnError()
    const { data: booking } = await service.from('bookings').insert({
      venue_id: venue.id, reference_code: 'CB-BCD222', court_id: court!.id, guest_name: `${E2E_PREFIX} Invoice guest`,
      source: 'walk_in', status: 'confirmed', total_amount: 700, booking_fee: 10,
      during: '[2026-01-10T02:00:00+08:00,2026-01-10T03:00:00+08:00)',
    }).select('id').single().throwOnError()
    await service.from('billing_charges').insert({
      venue_id: venue.id, booking_id: booking!.id, invoice_id: invoice!.id, billing_month: month, kind: 'booking_fee', amount: 10,
    }).throwOnError()

    await signInConsole(page, `invoices?q=${encodeURIComponent(venue.slug)}`)
    const card = page.getByRole('main').getByRole('listitem').filter({ hasText: venue.name })
    await expect(card).toContainText('draft')
    await card.getByRole('button', { name: /details/i }).click()
    const panelName = new RegExp(`${venue.name}|${venue.slug}`, 'i')
    const detail = page.getByRole('dialog', { name: panelName }).or(page.getByRole('region', { name: panelName }))
    await expect(detail).toContainText('CB-BCD222')
    await expect(detail).toContainText('₱10.00')
    await detail.getByRole('button', { name: 'Mark as sent' }).click()
    await expect(detail).toContainText('sent')
    // T26.1: the open document view (items, charges unfolded, payment form) is accessible in both themes and fits the screen.
    await detail.getByText(/^Charges \(/).click()
    await expect(detail.getByRole('link', { name: 'CB-BCD222' })).toBeVisible()
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 'invoice overflow').toBeLessThanOrEqual(0)
    expect(await axeBothSchemes(page), 'invoice axe').toEqual([])
    await detail.getByLabel('Payment method').selectOption('GCash')
    await detail.getByLabel('Reference').fill('E2E-REF-1')
    await detail.getByRole('button', { name: 'Mark as paid' }).click()
    await expect(detail).toContainText('paid by GCash (E2E-REF-1)')

    // The venue's own statement lists it, for staff of that venue only.
    const staff = await createPlayer('invoice-staff')
    await addVenueStaff(venue.id, staff.id)
    const other = await page.context().browser()!.newContext()
    const staffPage = await other.newPage()
    try {
      await staffPage.goto(`${venue.url}/admin/login`)
      await expect(staffPage.getByRole('heading', { name: 'Admin log in' })).toBeVisible()
      await staffPage.getByLabel('Email').fill(staff.email)
      await staffPage.getByLabel('Password').fill(staff.password)
      await staffPage.getByRole('button', { name: 'Log in' }).click()
      await expect(staffPage.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
      const openNavigation = staffPage.getByRole('button', { name: 'Open navigation' })
      if (await openNavigation.isVisible()) await openNavigation.click()
      await staffPage.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Reports', exact: true }).click()
      // T17.22 renamed "Past invoices" to "Invoice history"; each invoice is one row.
      const history = staffPage.getByRole('region', { name: 'Invoice history' })
      await expect(history.getByRole('heading', { name: 'Invoice history' })).toBeVisible()
      await expect(history.getByRole('listitem').filter({ hasText: 'January 2026' })).toContainText(/Paid.*₱10\.00/)
    } finally {
      await other.close()
    }
  } finally {
    // Charges go with the booking; the invoice and the venue are removed explicitly.
    const service = serviceClient()
    await service.from('bookings').delete().eq('venue_id', venue.id)
    await service.from('invoices').delete().eq('venue_id', venue.id)
    await deleteVenue(venue.id)
  }
})

/** Waits for the invoice email to `to` in the local Mailpit and returns its subject and attachment file names. */
async function invoiceEmail(to: string, subject: string) {
  const { mailpitUrl } = localSupabase()
  let id: string | undefined
  await expect.poll(async () => {
    const res = await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)
    const body = (await res.json()) as { messages: { ID: string; Subject: string }[] }
    id = body.messages.find((m) => m.Subject === subject)?.ID
    return id
  }, { message: `email "${subject}" to ${to}` }).toBeTruthy()
  const message = (await (await fetch(`${mailpitUrl}/api/v1/message/${id}`)).json()) as {
    Subject: string; Attachments: { FileName: string; ContentType: string }[]
  }
  return { subject: message.Subject, attachments: message.Attachments ?? [] }
}

// T26.6. The invoice-pdf function is served by `npx supabase start` (config.toml [functions.invoice-pdf]) with
// supabase/functions/.env (EMAIL_TRANSPORT and MAILPIT_URL for Mailpit, PUBLIC_SITE_URL for the link); the same setup
// `npm run smoke:invoice` uses. Needs at least one platform_payment_accounts row, so the test adds its own tagged one.
test('a platform admin sends a draft invoice to the venue owner; it becomes sent and Mailpit has the PDF', async ({ page }) => {
  const venue = await createVenue('invsend')
  const service = serviceClient()
  const tag = Date.now().toString(36)
  const accountLabel = `${E2E_PREFIX} Send ${tag}`
  const { count } = await service.from('platform_payment_accounts').select('id', { count: 'exact', head: true })
  test.skip((count ?? 0) >= 5, 'Plotline already lists 5 payment accounts locally')
  const owner = await createPlayer('invoice-owner')
  let invoiceId: string | undefined
  try {
    await service.from('venue_members').insert({ venue_id: venue.id, user_id: owner.id, role: 'owner' }).throwOnError()
    await service.from('platform_payment_accounts').insert({ label: accountLabel, account_name: 'Plotline Inc.', account_number: '0917 000 4444' }).throwOnError()
    const { data: court } = await service.from('courts').select('id').eq('venue_id', venue.id).single().throwOnError()
    const month = '2026-01-01'
    const number = `${venue.slug.toUpperCase()}-202601`
    const { data: invoice } = await service.from('invoices').insert({ venue_id: venue.id, billing_month: month }).select('id').single().throwOnError()
    invoiceId = invoice!.id
    const { data: booking } = await service.from('bookings').insert({
      venue_id: venue.id, reference_code: 'CB-BCD234', court_id: court!.id, guest_name: `${E2E_PREFIX} Invoice send guest`,
      source: 'walk_in', status: 'confirmed', total_amount: 700, booking_fee: 10,
      during: '[2026-01-10T02:00:00+08:00,2026-01-10T03:00:00+08:00)',
    }).select('id').single().throwOnError()
    await service.from('billing_charges').insert({
      venue_id: venue.id, booking_id: booking!.id, invoice_id: invoiceId, billing_month: month, kind: 'booking_fee', amount: 10,
    }).throwOnError()

    await signInConsole(page, `invoices?q=${encodeURIComponent(venue.slug)}`)
    const card = page.getByRole('main').getByRole('listitem').filter({ hasText: venue.name })
    await expect(card).toContainText('draft')
    await card.getByRole('button', { name: /details/i }).click()
    const panelName = new RegExp(`${venue.name}|${venue.slug}`, 'i')
    const detail = page.getByRole('dialog', { name: panelName }).or(page.getByRole('region', { name: panelName }))
    await expect(detail.getByRole('button', { name: 'Preview PDF' })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Resend invoice', exact: true })).toHaveCount(0)
    await expect(detail.getByText(/Emailed to owners/)).toHaveCount(0)

    // Asks first (naming the venue), and Cancel sends nothing.
    await detail.getByRole('button', { name: 'Send invoice', exact: true }).click()
    const confirm = page.getByRole('dialog').filter({ hasText: /to every owner of/ }).last()
    await expect(confirm).toContainText(`Email invoice ${number} to every owner of ${venue.name}?`)
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toBeHidden()
    expect((await service.from('invoice_sends').select('id').eq('invoice_id', invoiceId).throwOnError()).data).toEqual([])

    await detail.getByRole('button', { name: 'Send invoice', exact: true }).click()
    await confirm.getByRole('button').filter({ hasNotText: 'Cancel' }).first().click()
    await expect(page.getByRole('status').filter({ hasText: `Sent to ${owner.email}` })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Resend invoice', exact: true })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Send invoice', exact: true })).toHaveCount(0)
    await expect(detail).toContainText('sent')
    await expect(detail.getByText(/Emailed to owners on \w{3} \d{1,2}, \d{4}/)).toBeVisible()

    // The database agrees: sent, one log row for the owner.
    const { data: row } = await service.from('invoices').select('status').eq('id', invoiceId).single().throwOnError()
    expect(row!.status).toBe('sent')
    const { data: sends } = await service.from('invoice_sends').select('kind, recipients').eq('invoice_id', invoiceId).throwOnError()
    expect(sends).toEqual([{ kind: 'send', recipients: [owner.email.toLowerCase()] }])

    // Mailpit has the email with the PDF named after the invoice.
    const mail = await invoiceEmail(owner.email, `Invoice ${number} from Plotline`)
    expect(mail.attachments.map((a) => a.FileName)).toContain(`${number}.pdf`)

    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 'invoice overflow').toBeLessThanOrEqual(0)
    expect(await axeBothSchemes(page), 'invoice send axe').toEqual([])
  } finally {
    // Foreign-key order: the invoice (its invoice_sends cascade) and the booking (its charges cascade) go before the
    // venue and the users (invoice_sends.sent_by references the admin user; teardown deletes users last).
    await service.from('bookings').delete().eq('venue_id', venue.id)
    await service.from('invoices').delete().eq('venue_id', venue.id)
    await service.from('platform_payment_accounts').delete().eq('label', accountLabel)
    if (invoiceId) {
      expect((await service.from('invoice_sends').select('id').eq('invoice_id', invoiceId).throwOnError()).data, 'invoice_sends removed').toEqual([])
      expect((await service.from('invoices').select('id').eq('id', invoiceId).throwOnError()).data, 'invoice removed').toEqual([])
    }
    expect((await service.from('platform_payment_accounts').select('id').eq('label', accountLabel).throwOnError()).data, 'account removed').toEqual([])
    await deleteVenue(venue.id)
    expect((await service.from('venues').select('id').eq('id', venue.id).throwOnError()).data, 'venue removed').toEqual([])
  }
})

test('a platform admin adds a Plotline payment account with a QR code on the Billing page', async ({ page }) => {
  const tag = Date.now().toString(36)
  const label = `${E2E_PREFIX} Billing ${tag}`
  const service = serviceClient()
  const { count } = await service.from('platform_payment_accounts').select('id', { count: 'exact', head: true })
  test.skip((count ?? 0) >= 5, 'Plotline already lists 5 payment accounts locally')
  try {
    await signInConsole(page, 'billing')
    await expect(page.getByRole('heading', { level: 1, name: 'Billing' })).toBeVisible()
    const form = page.getByRole('form', { name: 'New payment account' })
    await form.getByLabel(/^Label/).fill(label)
    await form.getByLabel('Account name').fill('Plotline Inc.')
    await form.getByLabel('Account or mobile number').fill('0917 000 3333')
    await form.getByLabel(/^QR code/).setInputFiles(receiptPng())
    await expect(form.getByRole('img', { name: `QR code for ${label}` })).toBeVisible()
    await form.getByRole('button', { name: 'Add account' }).click()
    const list = page.getByRole('list', { name: 'Payment accounts in order' })
    const row = list.getByRole('listitem').filter({ hasText: label })
    await expect(row.getByText(label, { exact: true })).toBeVisible()
    await expect(row.getByText('QR', { exact: true })).toBeVisible()

    // Stored as a top-level <uuid>.png in the private platform-billing bucket.
    const { data: saved } = await service.from('platform_payment_accounts').select('qr_path').eq('label', label).single().throwOnError()
    expect(saved!.qr_path).toMatch(/^[0-9a-f-]{36}\.png$/)
    expect(await axeBothSchemes(page, 'main')).toEqual([])
  } finally {
    const { data } = await service.from('platform_payment_accounts').select('qr_path').like('label', `${E2E_PREFIX} Billing ${tag}`)
    const paths = (data ?? []).flatMap((a) => (a.qr_path ? [a.qr_path] : []))
    if (paths.length) await service.storage.from('platform-billing').remove(paths)
    await service.from('platform_payment_accounts').delete().like('label', `${E2E_PREFIX} Billing ${tag}`)
  }
})

// H14: keep last, after this file's own cleanup hooks.
guardLeaks()
