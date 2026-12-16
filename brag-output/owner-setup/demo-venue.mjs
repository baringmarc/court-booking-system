// Dinkhaus Pickleball, a fictional venue, on the LOCAL stack only, for the setup walkthrough's recording (record.mjs).
// `createDraft` leaves it exactly as Plotline's console does (create_venue as a platform admin, then the owner invited
// with a real invite link), so the owner starts from an empty draft: no courts, hours or payment details.
// `addExampleBookings` fills it with example bookings once the owner has published it, for the day-to-day tour.
// `removeVenue` deletes every row, file and user it made, restores the platform booking fee and checks nothing is left.
// Run from the repo root (local-demo.mjs reads the local keys).
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import { at, env, service, venueDate } from '../../scripts/lib/local-demo.mjs'

export const SLUG = 'dinkhaus'
export const NAME = 'Dinkhaus Pickleball'
export const OWNER = { name: 'Rina Dizon', email: 'rina.dizon@example.com', password: 'Dinkhaus-2026!' }
const USER_TAG = 'e2e-dinkhaus-' // the platform admin: e2e-… so the e2e teardown would also catch a crashed run
const GUEST_TAG = '+dinkhaus@example.com'
const here = new URL('.', import.meta.url).pathname
const STATE = `${here}rec/state.json` // the booking fee before the run, kept on disk so a crashed run can restore it
export const ASSETS = `${here}rec/assets`

// Every public table with a venue_id, children first. A pass that hits a foreign key is retried after the others.
const VENUE_TABLES = ['email_outbox', 'billing_charges', 'booking_changes', 'guest_link_tokens', 'refunds', 'paymongo_checkouts',
  'payments', 'booking_extras', 'bookings', 'booking_groups', 'open_play_courts', 'open_play_sessions', 'live_stacks', 'invoices', 'court_photos',
  'court_promo_courts', 'court_promos', 'court_rates', 'court_open_periods', 'court_schedule_modes', 'blackouts', 'courts',
  'venue_amenities', 'venue_extras', 'venue_info_sections', 'venue_social_links', 'venue_payment_accounts', 'venue_open_periods',
  'operating_hours', 'venue_schedule_state', 'venue_members', 'venue_settings']

/** Draws HTML in the helper page and returns a PNG of the given size. */
async function png(page, html, width, height) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<body style="margin:0">${html}</body>`)
  await page.evaluate(() => document.fonts.ready)
  return page.screenshot({ type: 'png', omitBackground: false })
}

/** A pickleball court seen from a raised corner; variant 1 is the evening view. The index tints it a little. */
function courtSvg(variant, index) {
  const floor = ['#2d6fa3', '#2f7a8f', '#3a6ea5'][index % 3]
  const sky = variant === 1 ? ['#1d2440', '#3b3f6b'] : ['#cfe3f2', '#f3efe6']
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient>
    <radialGradient id="light" cx="0.5" cy="0.35" r="0.7"><stop offset="0" stop-color="#fff" stop-opacity="${variant === 1 ? 0.35 : 0.18}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#sky)"/>
  <rect y="300" width="1600" height="600" fill="#14341e"/>
  <polygon points="420,330 1180,330 1520,860 80,860" fill="${floor}"/>
  <g fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round">
    <polygon points="440,345 1160,345 1480,840 120,840"/>
    <line x1="290" y1="590" x2="1310" y2="590"/>
    <line x1="800" y1="345" x2="800" y2="500"/><line x1="800" y1="680" x2="800" y2="840"/>
    <line x1="350" y1="500" x2="1250" y2="500"/><line x1="235" y1="680" x2="1365" y2="680"/>
  </g>
  <g stroke="#e8e8e8" stroke-width="5"><line x1="270" y1="590" x2="270" y2="500"/><line x1="1330" y1="590" x2="1330" y2="500"/></g>
  <rect x="270" y="510" width="1060" height="70" fill="#ffffff" fill-opacity="0.22" stroke="#f2f2f2" stroke-width="3"/>
  <rect width="1600" height="900" fill="url(#light)"/>
</svg>`
}

/** A wide banner: three courts under lights, no text. */
function bannerSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="900" viewBox="0 0 2400 900">
  <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16301f"/><stop offset="1" stop-color="#2d5a3d"/></linearGradient></defs>
  <rect width="2400" height="900" fill="url(#s)"/>
  ${[0, 1, 2].map((i) => `<g transform="translate(${120 + i * 760} 260)">
    <polygon points="120,0 600,0 700,560 20,560" fill="${['#2d6fa3', '#2f7a8f', '#3a6ea5'][i]}"/>
    <g fill="none" stroke="#fff" stroke-width="6"><polygon points="130,12 590,12 685,548 35,548"/><line x1="80" y1="280" x2="640" y2="280"/><line x1="360" y1="12" x2="360" y2="200"/><line x1="360" y1="360" x2="360" y2="548"/></g>
  </g>`).join('')}
  ${[300, 1060, 1820].map((x) => `<circle cx="${x + 60}" cy="90" r="34" fill="#fff6d8" opacity=".9"/><circle cx="${x + 60}" cy="90" r="160" fill="#fff6d8" opacity=".08"/>`).join('')}
</svg>`
}

/** A QR-like pattern that encodes nothing: it looks like a payment QR but can't be scanned or paid. */
function fakeQrHtml() {
  const n = 29, cell = 14, quiet = 4
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const finder = (x, y) => (r, c) => {
    const dr = r - y, dc = c - x
    if (dr < 0 || dc < 0 || dr > 6 || dc > 6) return null
    const ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3))
    return ring === 3 || ring <= 1
  }
  const finders = [finder(0, 0), finder(n - 7, 0), finder(0, n - 7)]
  let rects = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const f = finders.map((fn) => fn(r, c)).find((v) => v !== null)
    const nearFinder = (r < 8 && (c < 8 || c > n - 9)) || (r > n - 9 && c < 8)
    const on = f ?? (nearFinder ? false : rand() > 0.52)
    if (on) rects += `<rect x="${(c + quiet) * cell}" y="${(r + quiet) * cell}" width="${cell}" height="${cell}"/>`
  }
  const size = (n + quiet * 2) * cell
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" fill="#fff"/><g fill="#1d1916">${rects}</g></svg>`
}

/** The files the owner uploads on camera (court photos, the payment QR, the logo, the banner), drawn into rec/assets. */
export async function drawAssets(helper) {
  await mkdir(ASSETS, { recursive: true })
  const files = {
    'court-1-day.png': [courtSvg(0, 0), 1600, 900],
    'court-1-evening.png': [courtSvg(1, 0), 1600, 900],
    'banner.png': [bannerSvg(), 2400, 900],
    'gcash-qr.png': [fakeQrHtml(), 518, 518],
    'logo.png': [(await readFile(`${here}logo.svg`, 'utf8')).replace('<svg ', '<svg width="512" height="512" '), 512, 512],
  }
  for (const [name, [html, w, h]] of Object.entries(files)) await writeFile(`${ASSETS}/${name}`, await png(helper, html, w, h))
  return Object.fromEntries(Object.keys(files).map((f) => [f, `${ASSETS}/${f}`]))
}

async function deleteUsers() {
  const { data } = await service.auth.admin.listUsers({ perPage: 1000 })
  for (const user of (data?.users ?? []).filter((u) => u.email?.startsWith(USER_TAG) || u.email === OWNER.email)) {
    await service.from('platform_admins').delete().eq('user_id', user.id)
    const { error } = await service.auth.admin.deleteUser(user.id)
    if (error) throw error
  }
}

async function removeFolder(bucket, folder) {
  const { data, error } = await service.storage.from(bucket).list(folder, { limit: 1000 })
  if (error) throw error
  const files = (data ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`)
  for (const sub of (data ?? []).filter((f) => !f.id)) await removeFolder(bucket, `${folder}/${sub.name}`)
  if (files.length) {
    const { error: removeError } = await service.storage.from(bucket).remove(files)
    if (removeError) throw removeError
  }
}

async function listCount(bucket, folder) {
  const { data } = await service.storage.from(bucket).list(folder, { limit: 1000 })
  return (data ?? []).length
}

/** Deletes Dinkhaus and everything it owns, puts the booking fee back, and returns what is still there (empty: clean). */
export async function removeVenue() {
  const { data: venue } = await service.from('venues').select('id').eq('slug', SLUG).maybeSingle().throwOnError()
  if (venue) {
    const id = venue.id
    const { data: bookings } = await service.from('bookings').select('id').eq('venue_id', id).throwOnError()
    const bookingIds = (bookings ?? []).map((b) => b.id)
    for (let pass = 0; pass < 4; pass++) {
      let failed = 0
      for (const table of VENUE_TABLES) {
        const { error } = await service.from(table).delete().eq('venue_id', id)
        if (error) failed++
        if (error && pass === 3) console.error(`delete ${table}: ${error.message}`)
      }
      const { error } = await service.from('venues').delete().eq('id', id)
      if (!error && !failed) break
      if (error && pass === 3) console.error(`delete venues: ${error.message}`)
    }
    for (const bookingId of bookingIds) await removeFolder('payment-proofs', bookingId)
    await removeFolder('venue-media', id)
    await removeFolder('payment-qr', id)
  }
  await service.from('email_outbox').delete().like('to_email', `%${GUEST_TAG}`)
  await service.from('email_outbox').delete().eq('to_email', OWNER.email)
  await deleteUsers()
  if (existsSync(STATE)) {
    const { bookingFee } = JSON.parse(await readFile(STATE, 'utf8'))
    await service.from('platform_pricing').update({ booking_fee: bookingFee }).eq('id', true).throwOnError()
  }
  return leftovers(venue?.id)
}

async function leftovers(id) {
  const found = []
  const { count: venues } = await service.from('venues').select('id', { count: 'exact', head: true }).eq('slug', SLUG)
  if (venues) found.push('the venue row')
  if (id) {
    for (const table of VENUE_TABLES) {
      const { count, error } = await service.from(table).select('*', { count: 'exact', head: true }).eq('venue_id', id)
      if (error) found.push(`${table}: ${error.message}`)
      else if (count) found.push(`${count} ${table} rows`)
    }
    for (const bucket of ['venue-media', 'payment-qr']) if (await listCount(bucket, id)) found.push(`files in ${bucket}/${id}`)
  }
  const { count: emails } = await service.from('email_outbox').select('id', { count: 'exact', head: true }).or(`to_email.like.%${GUEST_TAG},to_email.eq.${OWNER.email}`)
  if (emails) found.push(`${emails} queued emails`)
  const { data: users } = await service.auth.admin.listUsers({ perPage: 1000 })
  const stray = (users?.users ?? []).filter((u) => u.email?.startsWith(USER_TAG) || u.email === OWNER.email).length
  if (stray) found.push(`${stray} users`)
  if (existsSync(STATE)) {
    const { bookingFee } = JSON.parse(await readFile(STATE, 'utf8'))
    const { data: pricing } = await service.from('platform_pricing').select('booking_fee').eq('id', true).single().throwOnError()
    if (Number(pricing.booking_fee) !== Number(bookingFee)) found.push(`the booking fee (${pricing.booking_fee}, was ${bookingFee})`)
  }
  return found
}

/**
 * The venue as Plotline's console leaves it: a draft from create_venue (name, subdomain, timezone), and the owner
 * invited with a real invite link (generateLink, as invite-venue-owner does). Returns the venue and the link the
 * owner's email button opens: the venue's /admin with the invite's tokens, where the verify step would send them.
 */
export async function createDraft(base) {
  const left = await removeVenue() // a crashed earlier run
  if (left.length) throw new Error(`An earlier Dinkhaus is still there: ${left.join(', ')}`)
  const { data: pricing } = await service.from('platform_pricing').select('booking_fee').eq('id', true).single().throwOnError()
  await mkdir(`${here}rec`, { recursive: true })
  await writeFile(STATE, JSON.stringify({ bookingFee: pricing.booking_fee }))
  // The ₱10 booking fee of docs/facts.json, as production charges it (the local default may differ).
  await service.from('platform_pricing').update({ booking_fee: 10 }).eq('id', true).throwOnError()

  const platformEmail = `${USER_TAG}platform-${Date.now()}@example.com`
  const { data: platform, error: platformError } = await service.auth.admin.createUser({ email: platformEmail, password: 'e2e-password-123', email_confirm: true })
  if (platformError) throw platformError
  await service.from('platform_admins').insert({ user_id: platform.user.id }).throwOnError()
  const console_ = createClient(env.API_URL, env.PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const signIn = await console_.auth.signInWithPassword({ email: platformEmail, password: 'e2e-password-123' })
  if (signIn.error) throw signIn.error
  const { data: venueId, error } = await console_.rpc('create_venue', { p_slug: SLUG, p_name: NAME, p_timezone: 'Asia/Manila' })
  if (error) throw error

  const generated = await service.auth.admin.generateLink({ type: 'invite', email: OWNER.email, options: { redirectTo: `${base}/admin` } })
  if (generated.error) throw generated.error
  const ownerId = generated.data.user.id
  await service.from('profiles').update({ full_name: OWNER.name }).eq('id', ownerId).throwOnError()
  await service.from('venue_members').insert({ venue_id: venueId, user_id: ownerId, role: 'owner' }).throwOnError()
  // Follow the verify link as the owner's browser would. The local auth server only redirects to its allow list, so
  // the tokens it hands back are moved onto the venue's own admin address, where production sends them.
  const res = await fetch(generated.data.properties.action_link, { redirect: 'manual' })
  const location = res.headers.get('location') ?? ''
  const hash = location.slice(location.indexOf('#'))
  if (!hash.includes('access_token') || !hash.includes('type=invite')) throw new Error(`The invite link did not sign in: ${location}`)
  return { venueId, ownerId, inviteUrl: `${base}/admin${hash}` }
}

/** A plain transfer receipt (no wallet's branding), clearly an example. */
const receiptHtml = (amount, ref) => `
<div style="width:540px;height:900px;box-sizing:border-box;padding:56px 48px;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#1d2433;position:relative">
  <div style="font-size:22px;color:#5b6577;letter-spacing:.04em;text-transform:uppercase">Transfer receipt</div>
  <div style="margin-top:18px;font-size:20px;color:#5b6577">Amount sent</div>
  <div style="font-size:64px;font-weight:700;margin:6px 0 30px">₱${Number(amount).toLocaleString('en-PH')}.00</div>
  <div style="border-top:2px solid #e3e7ee;padding-top:24px;font-size:20px;line-height:2.1;color:#5b6577">
    Sent to<br><b style="color:#1d2433;font-size:24px">DINKHAUS PICKLEBALL</b><br>
    Account<br><b style="color:#1d2433;font-size:24px">0917 555 0188</b><br>
    Reference no.<br><b style="color:#1d2433;font-size:24px">${ref}</b><br>
    Date<br><b style="color:#1d2433;font-size:24px">Today</b><br>
    Status<br><b style="color:#1a8a4a;font-size:24px">Successful</b>
  </div>
  <div style="position:absolute;left:0;right:0;bottom:44px;text-align:center;font-size:18px;color:#9aa3b2">Example receipt for a demo</div>
</div>`

/**
 * Example bookings for the day-to-day tour, after the owner published the venue on camera: today's and tomorrow's,
 * paid bookings earlier this month, and one receipt waiting for review. Returns that booking's reference.
 */
export async function addExampleBookings(helper, venueId) {
  const { data: courts } = await service.from('courts').select('id, name').eq('venue_id', venueId).throwOnError()
  const court = (name) => courts.find((c) => c.name === name)?.id ?? courts[0].id
  let lane = 0, phone = 10
  const guest = (name) => ({
    p_guest_name: name, p_guest_email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${GUEST_TAG}`, p_guest_phone: `0917 555 01${phone++}`,
  })
  const { data: rates } = await service.from('courts').select('id, default_hourly_rate').eq('venue_id', venueId).throwOnError()
  const rateOf = (id) => Number(rates.find((c) => c.id === id).default_hourly_rate)
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const code = () => 'CB-' + Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('')
  /**
   * An online booking inserted at its real time, as a hold, priced at the court's rate (the triggers add the booking fee).
   * Not create_booking then a move: since T37.1 a move (update of during) runs an extras trigger the service role may not
   * run, and create_booking refuses past and in-progress hours.
   */
  async function book(courtName, day, hour, slots, name, status, method = 'gcash') {
    const spare = lane++
    const g = guest(name)
    const courtId = court(courtName)
    const start = at(day, hour)
    const end = new Date(new Date(start).getTime() + slots * 3_600_000).toISOString()
    const { data: row } = await service.from('bookings').insert({
      venue_id: venueId, court_id: courtId, guest_name: g.p_guest_name, guest_email: g.p_guest_email, guest_phone: g.p_guest_phone,
      status: 'pending_payment', expires_at: new Date(Date.now() + 3_600_000).toISOString(), source: 'online',
      reference_code: code(), during: `[${start},${end})`, total_amount: rateOf(courtId) * slots,
    }).select('id, reference_code, amount_due').single().throwOnError()
    const priced = row
    if (status === 'confirmed') {
      const paidAt = at(day, Math.max(6, hour - 2))
      await service.from('payments').insert({
        booking_id: row.id, method, amount: priced.amount_due, reference_number: `${row.reference_code.slice(3)}-${spare}`,
        review_status: 'approved', submitted_at: paidAt, reviewed_at: paidAt,
      }).throwOnError()
      await service.from('bookings').update({ status: 'confirmed' }).eq('id', row.id).throwOnError()
    }
    return row
  }
  const today = venueDate(0), tomorrow = venueDate(1)
  const hourNow = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
  const t0 = Math.min(Math.max(hourNow + 1, 10), 17)
  // Someone on court right now, for Courts now and the timeline's now line.
  await book('Court 3', today, hourNow, 2, 'Paolo Cruz', 'confirmed')
  await book('Court 1', today, t0, 2, 'Ana Santos', 'confirmed')
  await book('Court 2', today, t0 + 1, 1, 'Ben Reyes', 'confirmed')
  await book('Court 1', today, t0 + 3, 2, 'Joel Ramos', 'confirmed')
  await book('Court 2', tomorrow, 19, 2, 'Marco Lim', 'confirmed')
  await book('Court 1', tomorrow, 17, 1, 'Ivan Cruz', 'confirmed')
  const waiting = await book('Court 2', tomorrow, 9, 2, 'Mia Villanueva', null)
  const names = ['Ella Tan', 'Felix Ramos', 'Gina Lopez', 'Hugo Bautista', 'Ines Garcia', 'Jun Mercado', 'Kara Reyes', 'Leo Aquino']
  const methods = ['gcash', 'gcash', 'maya', 'bank_transfer']
  for (let d = 1, k = 0; d <= 12; d++) {
    const day = venueDate(-d)
    if (day.slice(0, 7) !== today.slice(0, 7)) break
    for (const [courtName, hour] of [['Court 1', 18], ['Court 3', 19]].slice(0, 1 + (d % 2))) {
      await book(courtName, day, hour, 2, names[k % names.length], 'confirmed', methods[k % methods.length])
      k++
    }
  }
  // The receipt, as the payment proof Edge Function leaves it.
  const { data: priced } = await service.from('bookings').select('amount_due').eq('id', waiting.id).single().throwOnError()
  const image = await png(helper, receiptHtml(priced.amount_due, '7301 552 019'), 540, 900)
  const path = `${waiting.id}/${randomUUID()}.png`
  const up = await service.storage.from('payment-proofs').upload(path, image, { contentType: 'image/png' })
  if (up.error) throw up.error
  await service.from('payments').insert({
    booking_id: waiting.id, method: 'gcash', amount: priced.amount_due, reference_number: '7301 552 019', storage_path: path,
    review_status: 'pending', submitted_at: new Date(Date.now() - 40 * 60_000).toISOString(),
  }).throwOnError()
  await service.from('bookings').update({ status: 'payment_submitted' }).eq('id', waiting.id).throwOnError()
  return waiting.reference_code
}

/** Walk-ins, as Plotline's console turns them on for a venue that asks (set_walk_ins; owners can't). */
export async function enableWalkIns(venueId) {
  await service.from('venue_settings').update({ walk_ins_enabled: true }).eq('venue_id', venueId).throwOnError()
}

export { GUEST_TAG }
