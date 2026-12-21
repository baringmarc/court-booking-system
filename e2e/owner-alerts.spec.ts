// T56.2: a venue with a payment waiting gets one owner alert in Mailpit (owner only, never staff). Local stack only.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { guardLeaks } from './support/leaks.ts'
import { addVenueStaff, createPlayer, createVenue, deleteVenue, E2E_PREFIX, runEmailWorker, serviceClient, venueDate } from './support/helpers.ts'
import { localSupabase } from './support/local.ts'

type Mail = { ID: string; Subject: string; Text: string; HTML: string; From: { Name: string; Address: string } }

async function mails(to: string): Promise<Mail[]> {
  const { mailpitUrl } = localSupabase()
  const found = (await (await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()) as { messages: { ID: string }[] }
  return Promise.all(found.messages.map(async (m) => (await (await fetch(`${mailpitUrl}/api/v1/message/${m.ID}`)).json()) as Mail))
}

/** Private tables and the revoked queue function need postgres, so through psql in the LOCAL db container (as e2e/support/teardown.ts). */
function psql(sql: string) {
  const projectId = readFileSync('supabase/config.toml', 'utf8').match(/^project_id\s*=\s*"([^"]+)"/m)?.[1]
  if (!projectId) throw new Error('Could not determine the local Supabase project id')
  return execFileSync('sh', ['scripts/with-docker.sh', 'docker', 'exec', `supabase_db_${projectId}`, 'psql', '-X', '-At', '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

test('a payment waiting for confirmation sends one alert to the owner and none to staff', async () => {
  const project = test.info().project.name
  const venue = await createVenue(`alert-${project}`)
  const owner = await createPlayer(`alert-owner-${project}`)
  const staff = await createPlayer(`alert-staff-${project}`)
  try {
    await addVenueStaff(venue.id, owner.id, 'owner')
    await addVenueStaff(venue.id, staff.id, 'staff')
    const service = serviceClient()
    const date = venueDate(3)
    // CB- plus six of A-H J-N P-Z 2-9 (bookings_reference_code_check); the project letter keeps the two runs apart.
    const ref = `CB-ALR${project === 'phone' ? 'P' : 'D'}22`
    const { data: court } = await service.from('courts').select('id').eq('venue_id', venue.id).single().throwOnError()
    const { data: booking } = await service.from('bookings').insert({
      venue_id: venue.id, reference_code: ref, court_id: court!.id,
      guest_name: `${E2E_PREFIX} Alert Guest`, guest_email: `e2e-alert-guest-${project}@example.com`, source: 'online', status: 'payment_submitted',
      total_amount: 700, during: `[${date}T10:00:00+08:00,${date}T11:00:00+08:00)`,
    }).select('id').single().throwOnError()
    await service.from('payments').insert({ booking_id: booking!.id, method: 'gcash', amount: 700, review_status: 'pending' }).throwOnError()

    // A time inside the venue's 06:00-22:00 hours, so the spec works at any hour. Not asserting the return value: it counts every venue.
    psql(`select private.queue_owner_alerts(('${venueDate(0)} 10:00'::timestamp at time zone 'Asia/Manila'))`)
    expect(Number(psql(`select count(*) from private.owner_alerts where venue_id = '${venue.id}'`))).toBe(1)
    await runEmailWorker()

    let ownerMails: Mail[] = []
    await expect.poll(async () => (ownerMails = await mails(owner.email)).length, { message: `owner alert to ${owner.email}` }).toBe(1)
    const mail = ownerMails[0]
    expect(mail.Subject).toBe(`You have 1 payment waiting for confirmation at ${venue.name}`)
    expect(mail.From.Name).toBe('Plotline')
    expect(mail.Text).toContain('1 payment is waiting for confirmation.')
    expect(mail.Text).toMatch(/Review payments: https?:\/\/\S+\/admin\/bookings/)
    expect(mail.HTML).toContain('/admin/bookings')

    // The worker has finished the run: the staff member's address has nothing, and the owner still has exactly one.
    expect(await mails(staff.email)).toEqual([])
    expect((await mails(owner.email)).length).toBe(1)
  } finally {
    await serviceClient().from('bookings').delete().eq('venue_id', venue.id)
    await deleteVenue(venue.id)
    const { data: left } = await serviceClient().from('bookings').select('id').eq('venue_id', venue.id)
    expect(left ?? []).toEqual([])
  }
})

// H14: keep last, after this file's own cleanup.
guardLeaks()
