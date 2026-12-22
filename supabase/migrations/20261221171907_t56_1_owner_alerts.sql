-- T56.1 (M56 Owner email when payments wait): the hourly owner alert for payment proofs waiting (SPEC §6, §8, §10
-- 2026-12-21/22; TASKS T56.1, the plan the user approved on 2026-12-22).
--
--   1. private.owner_alerts: one row per owner to email, drained by send-emails (T56.2) through
--      public.claim_owner_alerts / public.finish_owner_alert, with email_outbox's lease, retry and quota rules.
--      private.owner_alert_state: per venue, when it was last alerted and the newest proof that alert covered.
--      Both live in `private` (like private.venue_file_cleanup): PostgREST doesn't expose it and no client role has a
--      grant. A separate queue rather than a wider email_outbox, because claim_email_outbox inner-joins bookings (a row
--      without a booking would be leased and never returned) and the live send-emails throws on a kind it doesn't know.
--   2. private.queue_owner_alerts(p_now) + pg_cron 'owner-alerts' at the top of every hour: a venue is alerted when it
--      is active and not the demo, a proof newer than the last alert's newest one is waiting, it is open now (its own
--      hours) and it has an owner with a usable email. One row per owner; never a second open alert for an owner.
--   3. private.kick_email_worker() also wakes send-emails for a due owner alert; private.purge_email_outbox() also
--      purges finished alerts after 30 days.
--
-- Release order: this migration first. The live send-emails never claims these rows, so they wait for T56.2's function;
-- until then the kick calls the worker once a minute while an alert is due, which does nothing for it.
-- Deleting a venue needs no change: alerts cascade from venue_members, the state from venues.

-- ---------------------------------------------------------------------------
-- 1. The queue and the state
-- ---------------------------------------------------------------------------
create table private.owner_alerts (
  id               uuid primary key default gen_random_uuid(),
  venue_id         uuid not null,
  user_id          uuid not null,
  to_email         text not null check (length(to_email) between 3 and 320 and to_email like '%_@_%'),
  status           public.email_status not null default 'pending',
  attempts         smallint not null default 0 check (attempts >= 0),
  next_attempt_at  timestamptz not null default now(),
  locked_until     timestamptz,
  last_error       text check (last_error is null or length(last_error) <= 1000),
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,

  -- An owner who leaves the venue (or whose account is deleted) takes their alerts along.
  constraint owner_alerts_member_fkey foreign key (venue_id, user_id)
    references public.venue_members (venue_id, user_id) on delete cascade,
  constraint owner_alerts_sending_has_lease check (status <> 'sending' or locked_until is not null),
  constraint owner_alerts_done_has_time check ((status in ('sent', 'skipped')) = (sent_at is not null))
);

comment on table private.owner_alerts is
  'Owner alerts "N payments waiting for confirmation" (T56.1, SPEC §8): queued hourly by private.queue_owner_alerts, '
  'drained by send-emails through claim_owner_alerts / finish_owner_alert. No client access.';

-- At most one open alert per owner and venue: a retry or a quota deferral never piles up copies, and the one that
-- goes out reports the count when it is sent.
create unique index owner_alerts_one_open on private.owner_alerts (venue_id, user_id)
  where status in ('pending', 'sending');
create index owner_alerts_member_idx on private.owner_alerts (venue_id, user_id);
create index owner_alerts_due_idx on private.owner_alerts (next_attempt_at)
  where status in ('pending', 'sending');

create table private.owner_alert_state (
  venue_id       uuid primary key references public.venues (id) on delete cascade,
  last_alert_at  timestamptz not null,  -- the run that last alerted the venue (p_now)
  last_proof_at  timestamptz not null   -- the newest waiting proof's submitted_at that run covered
);

comment on table private.owner_alert_state is
  'Per venue: the last owner alert run and the newest proof it covered; a proof submitted later triggers the next (T56.1).';

alter table private.owner_alerts enable row level security;
alter table private.owner_alert_state enable row level security;
revoke all on table private.owner_alerts, private.owner_alert_state from public, anon, authenticated;

-- RLS on plus an explicit deny-all policy keeps the repo rule (a policy on every table), as for live_stacks.
create policy "No client access to owner alerts"
  on private.owner_alerts for all
  to anon, authenticated
  using (false) with check (false);
create policy "No client access to owner alert state"
  on private.owner_alert_state for all
  to anon, authenticated
  using (false) with check (false);

-- ---------------------------------------------------------------------------
-- 2. Queueing (hourly)
-- ---------------------------------------------------------------------------

-- p_now lets the tests fake the clock; the cron job calls it with none. Returns the rows inserted.
-- A venue is alerted only when all of these hold:
--   * it is active, and not the demo (claudex-courts: private.reset_demo_venue() refills a waiting demo proof daily);
--   * a proof is waiting (a pending payment on a payment_submitted booking) whose submitted_at is later than the newest
--     proof the venue's last alert covered (or any, without a state row). Comparing with that proof rather than with the
--     run's time means a proof whose transaction commits just after a run's snapshot still counts at the next run;
--   * p_now is inside the venue's own opening hours (private.operating_day_of: schedule v2's venue_open_periods, legacy
--     operating_hours for an inactive venue; courts with their own hours don't extend it);
--   * it has an owner whose auth email is usable (trimmed, 3-320 characters, shaped like _@_).
-- Then one row per such owner (an owner whose alert is still pending or sending gets none), and the state records p_now
-- and the newest proof, even when every insert hit an open alert (that alert reports the count when it is sent).
-- Staff and platform admins never get one. Each venue runs in its own block, so one bad venue never stops the others.
create function private.queue_owner_alerts(p_now timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_venue record;
  v_count integer := 0;
  v_n     integer;
begin
  if coalesce(current_setting('app.suppress_booking_emails', true), '') = 'on' then
    return 0;
  end if;

  for v_venue in
    select ve.id, w.newest
    from public.venues ve
    left join private.owner_alert_state s on s.venue_id = ve.id
    cross join lateral (
      select max(p.submitted_at) as newest
      from public.bookings b
      join public.payments p on p.booking_id = b.id
      where b.venue_id = ve.id and b.status = 'payment_submitted' and p.review_status = 'pending'
    ) w
    where ve.status = 'active'
      and ve.slug <> 'claudex-courts'
      and w.newest > coalesce(s.last_proof_at, '-infinity'::timestamptz)
      and private.operating_day_of(ve.id, p_now) is not null
  loop
    begin
      if not exists (
        select 1
        from public.venue_members m
        join auth.users u on u.id = m.user_id
        where m.venue_id = v_venue.id and m.role = 'owner'
          and length(trim(u.email)) between 3 and 320 and trim(u.email) like '%_@_%'
      ) then
        continue;
      end if;

      insert into private.owner_alerts (venue_id, user_id, to_email)
      select m.venue_id, m.user_id, trim(u.email)
      from public.venue_members m
      join auth.users u on u.id = m.user_id
      where m.venue_id = v_venue.id and m.role = 'owner'
        and length(trim(u.email)) between 3 and 320 and trim(u.email) like '%_@_%'
      on conflict do nothing;
      get diagnostics v_n = row_count;
      v_count := v_count + v_n;

      insert into private.owner_alert_state (venue_id, last_alert_at, last_proof_at)
      values (v_venue.id, p_now, v_venue.newest)
      on conflict (venue_id) do update
        set last_alert_at = excluded.last_alert_at, last_proof_at = excluded.last_proof_at;
    exception when others then
      raise warning 'queue_owner_alerts(%): % (%)', v_venue.id, sqlerrm, sqlstate;
    end;
  end loop;

  return v_count;
end;
$$;

revoke all on function private.queue_owner_alerts(timestamptz) from public, anon, authenticated, service_role;

comment on function private.queue_owner_alerts(timestamptz) is
  'pg_cron owner-alerts, hourly: queues one owner alert per owner of each venue with a new proof waiting while it is open '
  '(T56.1). Returns the rows inserted. No client role or service_role may run it.';

select cron.schedule('owner-alerts', '0 * * * *', 'select private.queue_owner_alerts()');

-- ---------------------------------------------------------------------------
-- 3. RPCs for send-emails (service_role only)
-- ---------------------------------------------------------------------------

-- Leases up to p_limit due alerts for 5 minutes, with claim_email_outbox's rules: a row whose lease ran out is due again,
-- unless it already used its 5 attempts, in which case it becomes failed. The counts are the venue's now, one per
-- checkout (a booking group counts once, as Needs attention's cards do): proofs waiting (payment_submitted bookings) and
-- bookings with a refund owed. The worker skips an alert whose proofs_waiting is 0 (all reviewed since it was queued).
create function public.claim_owner_alerts(p_limit integer default 20)
returns table (
  id uuid, venue_id uuid, to_email text, attempts smallint, venue_name text, venue_slug text,
  proofs_waiting integer, refunds_owed integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update private.owner_alerts a
  set status = 'failed', locked_until = null, last_error = coalesce(a.last_error, 'The send did not finish.')
  where a.status = 'sending' and a.locked_until <= now() and a.attempts >= 5;

  return query
  with picked as (
    select a.id
    from private.owner_alerts a
    where (a.status = 'pending' and a.next_attempt_at <= now())
       or (a.status = 'sending' and a.locked_until <= now())
    order by a.next_attempt_at
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  ),
  leased as (
    update private.owner_alerts a
    set status = 'sending', attempts = a.attempts + 1, locked_until = now() + interval '5 minutes'
    from picked
    where a.id = picked.id
    returning a.*
  )
  select l.id, l.venue_id, l.to_email, l.attempts,
         coalesce(vs.name, ve.slug),
         ve.slug,
         (select count(distinct coalesce(b.booking_group_id, b.id))::integer
          from public.bookings b
          where b.venue_id = l.venue_id and b.status = 'payment_submitted'),
         (select count(distinct coalesce(b.booking_group_id, b.id))::integer
          from public.refunds r
          join public.bookings b on b.id = r.booking_id
          where r.venue_id = l.venue_id and r.status = 'owed')
  from leased l
  join public.venues ve on ve.id = l.venue_id
  left join public.venue_settings vs on vs.venue_id = l.venue_id
  order by l.next_attempt_at;
end;
$$;

-- p_outcome as finish_email (20261120181841_t30_3_finish_email_deferred.sql): sent | skipped | failed (retry after 1, 5,
-- 15, 60 min, then `failed` on the 5th attempt) | deferred (Resend's quota: pending again without spending the attempt,
-- 5 minutes after the next UTC midnight). Only a leased alert can be finished. Returns its new status.
create function public.finish_owner_alert(p_id uuid, p_outcome text, p_error text default null)
returns public.email_status
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row private.owner_alerts;
begin
  if p_outcome is null or p_outcome not in ('sent', 'skipped', 'failed', 'deferred') then
    raise exception 'Unknown email outcome.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  select a.* into v_row from private.owner_alerts a where a.id = p_id for update;
  if not found then
    raise exception 'Owner alert not found.' using errcode = 'P0001', hint = 'not_found';
  end if;
  if v_row.status <> 'sending' then
    raise exception 'This owner alert is not being sent.' using errcode = 'P0001', hint = 'invalid_state';
  end if;

  if p_outcome in ('sent', 'skipped') then
    update private.owner_alerts
    set status = p_outcome::public.email_status, sent_at = now(), locked_until = null,
        last_error = case when p_outcome = 'skipped' then left(p_error, 1000) else last_error end
    where id = p_id;
    return p_outcome::public.email_status;
  end if;

  if p_outcome = 'deferred' then
    update private.owner_alerts
    set status = 'pending', locked_until = null,
        attempts = greatest(v_row.attempts - 1, 0),
        last_error = left(coalesce(p_error, 'Deferred: the email quota is used up.'), 1000),
        next_attempt_at = (date_trunc('day', now() at time zone 'utc') + interval '1 day 5 minutes') at time zone 'utc'
    where id = p_id;
    return 'pending';
  end if;

  if v_row.attempts >= 5 then
    update private.owner_alerts
    set status = 'failed', locked_until = null, last_error = left(coalesce(p_error, 'Send failed.'), 1000)
    where id = p_id;
    return 'failed';
  end if;

  update private.owner_alerts
  set status = 'pending', locked_until = null, last_error = left(coalesce(p_error, 'Send failed.'), 1000),
      next_attempt_at = now() + case v_row.attempts
                                  when 1 then interval '1 minute'
                                  when 2 then interval '5 minutes'
                                  when 3 then interval '15 minutes'
                                  else interval '60 minutes'
                                end
  where id = p_id;
  return 'pending';
end;
$$;

revoke all on function public.claim_owner_alerts(integer) from public, anon, authenticated;
revoke all on function public.finish_owner_alert(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_owner_alerts(integer) to service_role;
grant execute on function public.finish_owner_alert(uuid, text, text) to service_role;

comment on function public.claim_owner_alerts(integer) is
  'Worker only (send-emails, T56.2): leases due owner alerts with the venue''s name, slug, proofs waiting and refunds owed '
  'now, one per checkout. T56.1.';
comment on function public.finish_owner_alert(uuid, text, text) is
  'Worker only: sent | skipped | failed (retried with backoff, failed after 5 attempts) | deferred (quota), as finish_email. '
  'T56.1.';

-- ---------------------------------------------------------------------------
-- 4. Waking the worker and retention (same signatures, so the grants stay)
-- ---------------------------------------------------------------------------

-- Pokes send-emails when there is due work: an outbox email or (T56.1) an owner alert. The URL and the worker secret live
-- in Vault (set by hand on the hosted projects, never committed); without them (e.g. locally) this does nothing.
create or replace function private.kick_email_worker()
returns bigint
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'email_worker_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'email_worker_secret';
  if nullif(v_url, '') is null or nullif(v_secret, '') is null then
    return null;
  end if;

  if not exists (
    select 1 from public.email_outbox o
    where (o.status = 'pending' and o.next_attempt_at <= now())
       or (o.status = 'sending' and o.locked_until <= now())
  ) and not exists (
    select 1 from private.owner_alerts a
    where (a.status = 'pending' and a.next_attempt_at <= now())
       or (a.status = 'sending' and a.locked_until <= now())
  ) then
    return null;
  end if;

  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', v_secret),
    timeout_milliseconds := 30000
  );
end;
$$;

-- PII retention: finished outbox emails and (T56.1) finished owner alerts go after 30 days. Returns both counts summed.
create or replace function private.purge_email_outbox()
returns integer
language sql
volatile
set search_path = ''
as $$
  with gone as (
    delete from public.email_outbox
    where status in ('sent', 'skipped', 'failed') and created_at < now() - interval '30 days'
    returning 1
  ),
  alerts_gone as (
    delete from private.owner_alerts
    where status in ('sent', 'skipped', 'failed') and created_at < now() - interval '30 days'
    returning 1
  )
  select ((select count(*) from gone) + (select count(*) from alerts_gone))::integer;
$$;
