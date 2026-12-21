-- T56.1: the hourly owner alert for payment proofs waiting.
--   * private.owner_alerts (the queue, one open alert per owner and venue) and private.owner_alert_state (what the last
--     alert covered): columns, constraints, RLS, no client privileges
--   * private.queue_owner_alerts(p_now): a venue is alerted only when it is active, not the demo, has a proof newer than
--     the last alert, is inside its OWN opening hours (venue timezone, [start, end) periods, overnight) and has an owner
--     with a usable email; one row per owner, never a second open alert, staff and platform admins excluded
--   * public.claim_owner_alerts(p_limit) and public.finish_owner_alert(p_id, p_outcome, p_error): the worker's lease and
--     retry rules, copied from claim_email_outbox / finish_email; counts are taken at claim time
--   * the 'owner-alerts' cron job, private.kick_email_worker() waking the worker for a due alert, and the 30-day purge
-- Every call to a not-yet-existing object goes through a helper that catches the error, so the file runs red as failed
-- assertions rather than aborting. Not covered here: the email itself (T56.2).
-- Clock: Asia/Manila is UTC+8. 2030-03-02 is a Saturday, 2030-03-03 a Sunday, 2030-03-04 a Monday.
begin;
create extension if not exists pgtap with schema extensions;
select plan(104);

-- ---------------------------------------------------------------- helpers
create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;

-- The SQLSTATE of a failing statement as 'sqlstate X', or null when it succeeds. The server adds its own
-- HINT to table-privilege errors, so the hint is deliberately ignored.
create function pg_temp.hint_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return 'sqlstate ' || sqlstate;
end $$;

-- Runs a statement and swallows any error (fixtures that touch objects the migration adds).
create function pg_temp.ex(p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
exception when others then
  null;
end $$;

-- One value as text: '<none>' for no row, 'ERR <sqlstate>' on error.
create function pg_temp.q(p_sql text) returns text language plpgsql as $$
declare r text;
begin
  execute p_sql into r;
  return coalesce(r, '<none>');
exception when others then
  return 'ERR ' || sqlstate;
end $$;

create function pg_temp.fmt(p_ts timestamptz) returns text language sql as $$
  select to_char(p_ts at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI')
$$;

-- Runs the queue with a faked clock; -1 on error.
create function pg_temp.runq(p_now timestamptz) returns integer language plpgsql as $$
begin
  return private.queue_owner_alerts(p_now);
exception when others then
  return -1;
end $$;

-- All owner_alerts rows; -1 on error.
create function pg_temp.tot() returns bigint language plpgsql as $$
declare n bigint;
begin
  select count(*) into n from private.owner_alerts;
  return n;
exception when others then
  return -1;
end $$;

-- True when the run's return value equals the rows it inserted (all venues) and it inserted some.
create function pg_temp.rund(p_now timestamptz) returns boolean language plpgsql as $$
declare b bigint := pg_temp.tot(); r integer := pg_temp.runq(p_now); a bigint := pg_temp.tot();
begin
  return r > 0 and r = a - b;
end $$;

-- 'rows=N state=<last_alert>/<last_proof>' (Manila minutes) or 'state=<none>'.
create function pg_temp.vs(p_venue uuid) returns text language plpgsql as $$
declare n bigint; s text;
begin
  select count(*) into n from private.owner_alerts where venue_id = p_venue;
  select pg_temp.fmt(st.last_alert_at) || '/' || pg_temp.fmt(st.last_proof_at) into s
    from private.owner_alert_state st where st.venue_id = p_venue;
  return 'rows=' || n || ' state=' || coalesce(s, '<none>');
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- Inserts an alert row as postgres (swallows errors).
create function pg_temp.ins_alert(
  p_id uuid, p_venue uuid, p_user uuid, p_status text, p_attempts int default 0,
  p_next timestamptz default now(), p_locked timestamptz default null, p_created timestamptz default now()
) returns void language plpgsql as $$
begin
  insert into private.owner_alerts (id, venue_id, user_id, to_email, status, attempts, next_attempt_at, locked_until, sent_at, created_at)
  values (p_id, p_venue, p_user, 'e2e-oa-' || right(p_user::text, 4) || '@example.com', p_status::public.email_status, p_attempts,
          p_next, p_locked, case when p_status in ('sent', 'skipped') then now() end, p_created);
exception when others then
  null;
end $$;

-- A venue: status, timezone, optional settings row, weekly periods (days, start/end minute).
create function pg_temp.mkv(
  p_id uuid, p_slug text, p_status text, p_tz text default 'Asia/Manila', p_settings boolean default true,
  p_days int[] default array[1, 2, 3, 4, 5], p_start int default 360, p_end int default 1320
) returns void language plpgsql as $$
begin
  insert into public.venues (id, slug, status) values (p_id, p_slug, p_status);
  if p_settings then
    insert into public.venue_settings (venue_id, name, timezone) values (p_id, 'E2E OA ' || p_slug, p_tz);
  end if;
  insert into public.venue_open_periods (venue_id, day_of_week, start_minute, end_minute)
  select p_id, d, p_start, p_end from unnest(p_days) d;
end $$;

-- A court and a booking on it (as postgres); returns the booking id.
create function pg_temp.mkb(
  p_label text, p_venue uuid, p_status public.booking_status, p_group uuid default null,
  p_from timestamptz default '2030-03-10 10:00+08'
) returns uuid language plpgsql as $$
declare
  v_court uuid := gen_random_uuid();
  v_id    uuid;
begin
  insert into public.courts (venue_id, id, name, sport, default_hourly_rate) values (p_venue, v_court, 'Court ' || p_label, 'tennis', 500);
  insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, source, guest_token_hash,
                               expires_at, booking_group_id)
  values ('CB-' || translate(upper(substr(md5(p_label), 1, 6)), '01', '23'), v_court, 'Test ' || p_label,
          tstzrange(p_from, p_from + interval '1 hour'), 500, p_status, 'online', sha256(convert_to('tok-' || p_label, 'UTF8')),
          case when p_status in ('pending_payment', 'payment_submitted', 'expired') then now() + interval '1 hour' end, p_group)
  returning id into v_id;
  return v_id;
end $$;

-- A gcash payment on a booking; returns its id.
create function pg_temp.mkp(p_booking uuid, p_status public.payment_review_status, p_submitted timestamptz default now())
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.payments (booking_id, method, amount, review_status, reviewed_at, review_note, submitted_at)
  values (p_booking, 'gcash', 500, p_status, case when p_status = 'pending' then null else now() end,
          case when p_status = 'rejected' then 'Blurry' end, p_submitted)
  returning id into v_id;
  return v_id;
end $$;

-- A refund on a booking's payment: owed or settled.
create function pg_temp.mkr(p_booking uuid, p_payment uuid, p_status public.refund_status) returns void language plpgsql as $$
begin
  insert into public.refunds (venue_id, booking_id, payment_id, amount, status, method, settled_on)
  select b.venue_id, b.id, p_payment, 500, p_status,
         case when p_status = 'settled' then 'gcash'::public.payment_method end,
         case when p_status = 'settled' then current_date end
  from public.bookings b where b.id = p_booking;
end $$;

-- Reviews waiting proofs as the app would: approves the pending payment and confirms the booking (all of the venue's, or only
-- the bookings of one guest name).
create function pg_temp.review(p_venue uuid, p_guest text default null) returns void language plpgsql as $$
begin
  update public.payments set review_status = 'approved', reviewed_at = now()
  where review_status = 'pending' and booking_id in (
    select b.id from public.bookings b join public.courts c on c.id = b.court_id
    where c.venue_id = p_venue and b.status = 'payment_submitted' and b.guest_name = coalesce(p_guest, b.guest_name));
  update public.bookings set status = 'confirmed', expires_at = null
  where status = 'payment_submitted' and guest_name = coalesce(p_guest, guest_name)
    and court_id in (select id from public.courts where venue_id = p_venue);
end $$;

-- A booking with a pending payment submitted at p_at (a proof waiting).
create function pg_temp.proof(p_label text, p_venue uuid, p_at timestamptz, p_group uuid default null) returns void language plpgsql as $$
declare v_b uuid := pg_temp.mkb(p_label, p_venue, 'payment_submitted', p_group);
begin
  perform pg_temp.mkp(v_b, 'pending', p_at);
end $$;

-- A cancelled booking with an approved payment and a refund of the given status (group optional).
create function pg_temp.refund_case(p_label text, p_venue uuid, p_status public.refund_status, p_group uuid default null)
returns void language plpgsql as $$
declare v_b uuid := pg_temp.mkb(p_label, p_venue, 'cancelled', p_group); v_p uuid;
begin
  v_p := pg_temp.mkp(v_b, 'approved');
  perform pg_temp.mkr(v_b, v_p, p_status);
end $$;

-- ---------------------------------------------------------------- fixture
select set_config('app.suppress_booking_emails', 'off', true);

insert into auth.users (id, email) values
  ('56000000-0000-0000-0000-000000000001', '  e2e-oa-o1@example.com '),
  ('56000000-0000-0000-0000-000000000002', 'e2e-oa-o2@example.com'),
  ('56000000-0000-0000-0000-000000000003', 'e2e-oa-s1@example.com'),
  ('56000000-0000-0000-0000-000000000004', 'e2e-oa-pa@example.com'),
  ('56000000-0000-0000-0000-000000000005', 'e2e-oa-o3@example.com'),
  ('56000000-0000-0000-0000-000000000006', 'e2e-oa-s4@example.com'),
  ('56000000-0000-0000-0000-000000000007', 'bad'),
  ('56000000-0000-0000-0000-000000000008', 'e2e-oa-o6@example.com'),
  ('56000000-0000-0000-0000-000000000009', 'e2e-oa-o7@example.com'),
  ('56000000-0000-0000-0000-00000000000a', 'e2e-oa-o8@example.com'),
  ('56000000-0000-0000-0000-00000000000b', 'e2e-oa-o9@example.com'),
  ('56000000-0000-0000-0000-00000000000c', 'e2e-oa-od@example.com'),
  ('56000000-0000-0000-0000-00000000000d', 'e2e-oa-pl@example.com'),
  ('56000000-0000-0000-0000-000000000011', 'e2e-oa-l1@example.com'),
  ('56000000-0000-0000-0000-000000000012', 'e2e-oa-l2@example.com'),
  ('56000000-0000-0000-0000-000000000013', 'e2e-oa-l3@example.com'),
  ('56000000-0000-0000-0000-000000000014', 'e2e-oa-l4@example.com'),
  ('56000000-0000-0000-0000-000000000015', 'e2e-oa-l5@example.com'),
  ('56000000-0000-0000-0000-000000000021', 'e2e-oa-c1@example.com'),
  ('56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com');
insert into public.platform_admins (user_id) values ('56000000-0000-0000-0000-000000000004');

-- V1: the venue every queue case runs on (Asia/Manila, Mon-Fri 06:00-22:00). Two owners (the first with padded email), staff.
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a1', 'e2e-oa-v1', 'active');
insert into public.venue_members (venue_id, user_id, role) values
  ('56000000-0000-0000-0000-0000000000a1', '56000000-0000-0000-0000-000000000001', 'owner'),
  ('56000000-0000-0000-0000-0000000000a1', '56000000-0000-0000-0000-000000000002', 'owner'),
  ('56000000-0000-0000-0000-0000000000a1', '56000000-0000-0000-0000-000000000003', 'staff');
-- V3 suspended, V7 draft (owner, proof, open hours), V4 staff only, V5 owner with an unusable email, V6 nothing waiting
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a3', 'e2e-oa-v3', 'suspended');
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a7', 'e2e-oa-v7', 'draft');
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a4', 'e2e-oa-v4', 'active');
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a5', 'e2e-oa-v5', 'active');
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a6', 'e2e-oa-v6', 'active');
insert into public.venue_members (venue_id, user_id, role) values
  ('56000000-0000-0000-0000-0000000000a3', '56000000-0000-0000-0000-000000000005', 'owner'),
  ('56000000-0000-0000-0000-0000000000a7', '56000000-0000-0000-0000-000000000009', 'owner'),
  ('56000000-0000-0000-0000-0000000000a4', '56000000-0000-0000-0000-000000000006', 'staff'),
  ('56000000-0000-0000-0000-0000000000a5', '56000000-0000-0000-0000-000000000007', 'owner'),
  ('56000000-0000-0000-0000-0000000000a6', '56000000-0000-0000-0000-000000000008', 'owner');
-- V8: opens Friday 18:00 and runs overnight to Saturday 02:00 (1080..1560). V9: Pacific/Pago_Pago (UTC-11), Monday only.
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a8', 'e2e-oa-v8', 'active', 'Asia/Manila', true, array[5], 1080, 1560);
select pg_temp.mkv('56000000-0000-0000-0000-0000000000a9', 'e2e-oa-v9', 'active', 'Pacific/Pago_Pago', true, array[1]);
insert into public.venue_members (venue_id, user_id, role) values
  ('56000000-0000-0000-0000-0000000000a8', '56000000-0000-0000-0000-00000000000a', 'owner'),
  ('56000000-0000-0000-0000-0000000000a9', '56000000-0000-0000-0000-00000000000b', 'owner');
-- The seeded demo venue gets an owner and a proof of its own.
insert into public.venue_members (venue_id, user_id, role)
select v.id, '56000000-0000-0000-0000-00000000000c', 'owner' from public.venues v where v.slug = 'claudex-courts';
select pg_temp.proof('oa-demo', (select id from public.venues where slug = 'claudex-courts'), '2030-03-03 20:00+08');
-- VL (no settings row; claim leases) and VC (constraint and purge rows): owners and members only
select pg_temp.mkv('56000000-0000-0000-0000-0000000000b1', 'e2e-oa-lease', 'active', 'Asia/Manila', false, array[]::int[]);
select pg_temp.mkv('56000000-0000-0000-0000-0000000000b2', 'e2e-oa-cons', 'active', 'Asia/Manila', false, array[]::int[]);
insert into public.venue_members (venue_id, user_id, role) values
  ('56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000011', 'owner'),
  ('56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000012', 'owner'),
  ('56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000013', 'owner'),
  ('56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000014', 'owner'),
  ('56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000015', 'owner'),
  ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021', 'owner'),
  ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'staff');

-- Proofs (all submitted before any run). V1 holds a single booking and a two-court checkout, both at P1 = Sun 20:00.
select pg_temp.proof('oa-v1-single', '56000000-0000-0000-0000-0000000000a1', '2030-03-03 20:00+08');
insert into public.booking_groups (id, venue_id) values
  ('56000000-0000-0000-0000-0000000000c1', '56000000-0000-0000-0000-0000000000a1'),
  ('56000000-0000-0000-0000-0000000000c2', '56000000-0000-0000-0000-0000000000a1');
select pg_temp.proof('oa-v1-g1a', '56000000-0000-0000-0000-0000000000a1', '2030-03-03 20:00+08', '56000000-0000-0000-0000-0000000000c1');
select pg_temp.proof('oa-v1-g1b', '56000000-0000-0000-0000-0000000000a1', '2030-03-03 20:00+08', '56000000-0000-0000-0000-0000000000c1');
-- V1 refunds: one owed single, one owed checkout of two courts (counts once), one settled (not counted)
select pg_temp.refund_case('oa-v1-rf1', '56000000-0000-0000-0000-0000000000a1', 'owed');
select pg_temp.refund_case('oa-v1-rf2a', '56000000-0000-0000-0000-0000000000a1', 'owed', '56000000-0000-0000-0000-0000000000c2');
select pg_temp.refund_case('oa-v1-rf2b', '56000000-0000-0000-0000-0000000000a1', 'owed', '56000000-0000-0000-0000-0000000000c2');
select pg_temp.refund_case('oa-v1-rf3', '56000000-0000-0000-0000-0000000000a1', 'settled');
select pg_temp.proof('oa-v3', '56000000-0000-0000-0000-0000000000a3', '2030-03-03 20:00+08');
select pg_temp.proof('oa-v7', '56000000-0000-0000-0000-0000000000a7', '2030-03-03 20:00+08');
select pg_temp.proof('oa-v4', '56000000-0000-0000-0000-0000000000a4', '2030-03-03 20:00+08');
select pg_temp.proof('oa-v5', '56000000-0000-0000-0000-0000000000a5', '2030-03-03 20:00+08');
select pg_temp.proof('oa-v8', '56000000-0000-0000-0000-0000000000a8', '2030-03-01 20:00+08');
select pg_temp.proof('oa-v9', '56000000-0000-0000-0000-0000000000a9', '2030-03-03 20:00+08');
-- V6: nothing waiting: a confirmed booking with an approved payment, a payment_submitted booking whose payment was rejected,
-- and a cancelled booking whose payment is still pending
select pg_temp.mkp(pg_temp.mkb('oa-v6-conf', '56000000-0000-0000-0000-0000000000a6', 'confirmed'), 'approved');
select pg_temp.mkp(pg_temp.mkb('oa-v6-rej', '56000000-0000-0000-0000-0000000000a6', 'payment_submitted'), 'rejected', '2030-03-03 20:00+08');
select pg_temp.mkp(pg_temp.mkb('oa-v6-canc', '56000000-0000-0000-0000-0000000000a6', 'cancelled'), 'pending', '2030-03-03 20:00+08');
-- ... plus an owed refund on its own and a pending_payment hold (neither is a proof waiting)
select pg_temp.refund_case('oa-v6-rf', '56000000-0000-0000-0000-0000000000a6', 'owed');
select pg_temp.mkb('oa-v6-hold', '56000000-0000-0000-0000-0000000000a6', 'pending_payment');

-- ---------------------------------------------------------------------------
-- 1. Tables: shape, constraints, RLS, no client privileges
-- ---------------------------------------------------------------------------
select is(pg_temp.q($$ select string_agg(column_name || ':' || udt_name || ':' || is_nullable, ',' order by column_name)
  from information_schema.columns where table_schema = 'private' and table_name = 'owner_alerts' $$),
  'attempts:int2:NO,created_at:timestamptz:NO,id:uuid:NO,last_error:text:YES,locked_until:timestamptz:YES,next_attempt_at:timestamptz:NO,sent_at:timestamptz:YES,status:email_status:NO,to_email:text:NO,user_id:uuid:NO,venue_id:uuid:NO',
  'private.owner_alerts has the approved columns, types and nullability');
select is(pg_temp.q($$ select string_agg(column_name || ':' || udt_name || ':' || is_nullable, ',' order by column_name)
  from information_schema.columns where table_schema = 'private' and table_name = 'owner_alert_state' $$),
  'last_alert_at:timestamptz:NO,last_proof_at:timestamptz:NO,venue_id:uuid:NO',
  'private.owner_alert_state has the approved columns');
select is(pg_temp.q($$ select string_agg(column_name || '=' || column_default, ',' order by column_name)
  from information_schema.columns where table_schema = 'private' and table_name = 'owner_alerts' and column_default is not null $$),
  'attempts=0,created_at=now(),id=gen_random_uuid(),next_attempt_at=now(),status=''pending''::email_status',
  'owner_alerts defaults: pending, 0 attempts, due now');
select is(pg_temp.q($$ select count(*)::text from pg_class c where c.oid in (to_regclass('private.owner_alerts'), to_regclass('private.owner_alert_state'))
  and c.relrowsecurity $$), '2', 'RLS is enabled on both tables');
select is(pg_temp.q($$ select count(distinct tablename)::text from pg_policies
  where schemaname = 'private' and tablename in ('owner_alerts', 'owner_alert_state') and qual = 'false' $$), '2',
  'both tables have an explicit deny-all policy (USING false)');

select pg_temp.ex($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021', 'e2e-oa-c1@example.com') $$);
select is(pg_temp.q($$ select status::text || '/' || attempts from private.owner_alerts where venue_id = '56000000-0000-0000-0000-0000000000b2' $$),
  'pending/0', 'an alert inserted with only venue, user and email is pending with 0 attempts');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021', 'e2e-oa-c1@example.com') $$,
  '23505', null, 'a second pending alert for the same owner and venue is refused');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, status, locked_until)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021', 'e2e-oa-c1@example.com', 'sending', now()) $$,
  '23505', null, 'a sending alert counts as open too');
select lives_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, status, sent_at)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021', 'e2e-oa-c1@example.com', 'sent', now()) $$,
  'finished alerts do not count as open: a sent one sits beside the pending one');
select lives_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, status)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021', 'e2e-oa-c1@example.com', 'failed') $$,
  '... and so does a failed one');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'no-at-sign') $$,
  '23514', null, 'to_email must look like an address');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'ab') $$,
  '23514', null, 'to_email has at least 3 characters');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', repeat('a', 320) || '@x.io') $$,
  '23514', null, 'to_email has at most 320 characters');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, attempts)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com', -1) $$,
  '23514', null, 'attempts cannot be negative');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, last_error)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com', repeat('x', 1001)) $$,
  '23514', null, 'last_error is at most 1000 characters');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, status)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com', 'sending') $$,
  '23514', null, 'a sending alert needs a lease (locked_until)');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, status)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com', 'sent') $$,
  '23514', null, 'a sent alert needs sent_at');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email, sent_at)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com', now()) $$,
  '23514', null, 'a pending alert cannot have sent_at');
select throws_ok($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-00000000000d', 'e2e-oa-pl@example.com') $$,
  '23503', null, 'an alert needs a venue member (venue_id, user_id)');
select throws_ok($$ insert into private.owner_alert_state (venue_id) values ('56000000-0000-0000-0000-0000000000b2') $$,
  '23502', null, 'the state needs last_alert_at and last_proof_at');
select pg_temp.ex($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000022', 'e2e-oa-cd@example.com') $$);
delete from public.venue_members
  where venue_id = '56000000-0000-0000-0000-0000000000b2' and user_id = '56000000-0000-0000-0000-000000000022';
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where user_id = '56000000-0000-0000-0000-000000000022' $$), '0',
  'removing a member deletes that member''s alerts (on delete cascade)');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where venue_id = '56000000-0000-0000-0000-0000000000b2' $$), '3',
  '... and only theirs (the other owner keeps pending, sent and failed rows)');

-- no privileges for clients
select pg_temp.as_user('56000000-0000-0000-0000-000000000001');
grant execute on function pg_temp.hint_of(text), pg_temp.as_user(uuid) to anon, authenticated, service_role;
set local role anon;
select is(pg_temp.hint_of($$ select count(*) from private.owner_alerts $$), 'sqlstate 42501', 'anon cannot read owner_alerts');
select is(pg_temp.hint_of($$ select count(*) from private.owner_alert_state $$), 'sqlstate 42501', 'anon cannot read owner_alert_state');
reset role;
set local role authenticated;
select is(pg_temp.hint_of($$ select count(*) from private.owner_alerts $$), 'sqlstate 42501', 'an owner of the venue cannot read owner_alerts');
select is(pg_temp.hint_of($$ select count(*) from private.owner_alert_state $$), 'sqlstate 42501', 'an owner cannot read owner_alert_state');
select is(pg_temp.hint_of($$ insert into private.owner_alerts (venue_id, user_id, to_email)
  values ('56000000-0000-0000-0000-0000000000a1', '56000000-0000-0000-0000-000000000001', 'e2e-oa-o1@example.com') $$),
  'sqlstate 42501', 'an owner cannot insert an alert');
select is(pg_temp.hint_of($$ insert into private.owner_alert_state (venue_id, last_alert_at, last_proof_at)
  values ('56000000-0000-0000-0000-0000000000a1', now(), now()) $$), 'sqlstate 42501', 'an owner cannot write owner_alert_state');
select is(pg_temp.hint_of($$ update private.owner_alerts set status = 'sent' $$), 'sqlstate 42501', 'an owner cannot update alerts');
select is(pg_temp.hint_of($$ delete from private.owner_alerts $$), 'sqlstate 42501', 'an owner cannot delete alerts');
reset role;
select pg_temp.as_user('56000000-0000-0000-0000-00000000000d');
set local role authenticated;
select is(pg_temp.hint_of($$ select count(*) from private.owner_alerts $$), 'sqlstate 42501', 'a player cannot read owner_alerts');
reset role;

-- ---------------------------------------------------------------------------
-- 2. Functions: shape and privileges
-- ---------------------------------------------------------------------------
select is(pg_temp.q($$ select count(*)::text from pg_proc p where p.prosecdef and (
    (p.pronamespace = 'private'::regnamespace and p.proname = 'queue_owner_alerts' and pg_get_function_arguments(p.oid) = 'p_now timestamp with time zone DEFAULT now()' and pg_get_function_result(p.oid) = 'integer')
 or (p.pronamespace = 'public'::regnamespace and p.proname = 'claim_owner_alerts' and pg_get_function_arguments(p.oid) = 'p_limit integer DEFAULT 20'
     and pg_get_function_result(p.oid) = 'TABLE(id uuid, venue_id uuid, to_email text, attempts smallint, venue_name text, venue_slug text, proofs_waiting integer, refunds_owed integer)')
 or (p.pronamespace = 'public'::regnamespace and p.proname = 'finish_owner_alert' and pg_get_function_arguments(p.oid) = 'p_id uuid, p_outcome text, p_error text DEFAULT NULL::text' and pg_get_function_result(p.oid) = 'email_status')) $$),
  '3', 'queue_owner_alerts, claim_owner_alerts and finish_owner_alert are security definer with the approved signatures');
select is(pg_temp.q($$ select concat_ws(',',
    has_function_privilege('anon', 'private.queue_owner_alerts(timestamptz)', 'execute')::text,
    has_function_privilege('authenticated', 'private.queue_owner_alerts(timestamptz)', 'execute')::text,
    has_function_privilege('service_role', 'private.queue_owner_alerts(timestamptz)', 'execute')::text) $$),
  'false,false,false', 'queue_owner_alerts: only the cron job (postgres) may execute it');
select is(pg_temp.q($$ select concat_ws(',',
    has_function_privilege('anon', 'public.claim_owner_alerts(integer)', 'execute')::text,
    has_function_privilege('authenticated', 'public.claim_owner_alerts(integer)', 'execute')::text,
    has_function_privilege('service_role', 'public.claim_owner_alerts(integer)', 'execute')::text) $$),
  'false,false,true', 'claim_owner_alerts: service_role only');
select is(pg_temp.q($$ select concat_ws(',',
    has_function_privilege('anon', 'public.finish_owner_alert(uuid, text, text)', 'execute')::text,
    has_function_privilege('authenticated', 'public.finish_owner_alert(uuid, text, text)', 'execute')::text,
    has_function_privilege('service_role', 'public.finish_owner_alert(uuid, text, text)', 'execute')::text) $$),
  'false,false,true', 'finish_owner_alert: service_role only');
set local role anon;
select is(pg_temp.hint_of($$ select private.queue_owner_alerts() $$), 'sqlstate 42501', 'anon cannot run the queue');
select is(pg_temp.hint_of($$ select * from public.claim_owner_alerts(1) $$), 'sqlstate 42501', 'anon cannot claim alerts');
select is(pg_temp.hint_of($$ select public.finish_owner_alert(gen_random_uuid(), 'sent') $$), 'sqlstate 42501', 'anon cannot finish an alert');
reset role;
select pg_temp.as_user('56000000-0000-0000-0000-000000000001');
set local role authenticated;
select is(pg_temp.hint_of($$ select private.queue_owner_alerts() $$), 'sqlstate 42501', 'an owner cannot run the queue');
select is(pg_temp.hint_of($$ select * from public.claim_owner_alerts(1) $$), 'sqlstate 42501', 'an owner cannot claim alerts');
select is(pg_temp.hint_of($$ select public.finish_owner_alert(gen_random_uuid(), 'sent') $$), 'sqlstate 42501', 'an owner cannot finish an alert');
reset role;
set local role service_role;
select is(pg_temp.hint_of($$ select private.queue_owner_alerts() $$), 'sqlstate 42501', 'service_role cannot run the queue either (it is private)');
reset role;

-- ---------------------------------------------------------------------------
-- 3. private.queue_owner_alerts
-- ---------------------------------------------------------------------------
-- Opening hours: V8 runs Friday 18:00 to Saturday 02:00 (end exclusive), checked on the venue's own clock.
select pg_temp.runq('2030-03-02 02:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a8'), 'rows=0 state=<none>',
  'closed at exactly the closing hour of an overnight period (Sat 02:00): nothing queued, state untouched');
select pg_temp.runq('2030-03-02 01:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a8'), 'rows=1 state=2030-03-02 01:00/2030-03-01 20:00',
  'open in the early hours after an overnight period (Sat 01:00 belongs to Friday): one alert, state updated');

-- V1 is closed: a Sunday, before opening, at the closing hour, late at night.
select pg_temp.runq('2030-03-03 10:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=0 state=<none>', 'closed day (Sunday 10:00): nothing queued, state untouched');
select pg_temp.runq('2030-03-04 05:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=0 state=<none>', 'before opening (Monday 05:00, Sunday 21:00 UTC): nothing queued');
select pg_temp.runq('2030-03-04 22:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=0 state=<none>', 'at exactly the closing hour (Monday 22:00): nothing queued');
select pg_temp.runq('2030-03-04 23:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=0 state=<none>', 'late at night (Monday 23:00): nothing queued');

-- The suppress setting wins even at an open hour.
select set_config('app.suppress_booking_emails', 'on', true);
select is(pg_temp.runq('2030-03-04 06:00+08'), 0, 'with app.suppress_booking_emails = on the queue returns 0');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=0 state=<none>', '... and queues nothing');
select set_config('app.suppress_booking_emails', 'off', true);

-- R1: Monday 06:00 Manila, exactly the opening hour, is inside.
create temp table r1 as select pg_temp.rund('2030-03-04 06:00+08') as consistent;
select ok((select consistent from r1), 'the run at the opening hour returns exactly the rows it inserted, and inserted some');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=2 state=2030-03-04 06:00/2030-03-03 20:00',
  'at the opening hour (Mon 06:00) V1 queues one alert per owner and records the newest proof');
select is(pg_temp.q($$ select string_agg(to_email, ',' order by to_email) from private.owner_alerts
  where venue_id = '56000000-0000-0000-0000-0000000000a1' $$), 'e2e-oa-o1@example.com,e2e-oa-o2@example.com',
  'each alert goes to that owner''s auth email, trimmed');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where venue_id = '56000000-0000-0000-0000-0000000000a1'
  and status = 'pending' and attempts = 0 and next_attempt_at <= now() $$), '2', 'new alerts are pending, unattempted and due');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts
  where user_id in ('56000000-0000-0000-0000-000000000003', '56000000-0000-0000-0000-000000000004') $$), '0',
  'staff and platform admins get no alert');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts a join public.venues v on v.id = a.venue_id
  where v.slug = 'claudex-courts' or a.venue_id in ('56000000-0000-0000-0000-0000000000a3', '56000000-0000-0000-0000-0000000000a7',
    '56000000-0000-0000-0000-0000000000a4', '56000000-0000-0000-0000-0000000000a5', '56000000-0000-0000-0000-0000000000a6') $$), '0',
  'no alert for the demo venue, a suspended or draft venue, a venue without owners, an owner with an unusable email, or no proof waiting');
select is(pg_temp.q($$ select count(*)::text from private.owner_alert_state s join public.venues v on v.id = s.venue_id
  where v.slug = 'claudex-courts' or s.venue_id in ('56000000-0000-0000-0000-0000000000a3', '56000000-0000-0000-0000-0000000000a7',
    '56000000-0000-0000-0000-0000000000a4', '56000000-0000-0000-0000-0000000000a5', '56000000-0000-0000-0000-0000000000a6') $$), '0',
  'the state of a venue that fails a condition is not updated');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a9'), 'rows=0 state=<none>',
  'opening hours are the venue''s own: Mon 06:00 Manila is Sunday in Pago Pago, which is closed');

-- V6 holds only an owed refund and a pending_payment hold (besides proofs that are not waiting): nothing to alert about.
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a6'), 'rows=0 state=<none>',
  'an owed refund alone, or a pending_payment hold, triggers no alert and writes no state');

-- Same proof again: nothing newer, so nothing changes (not even last_alert_at).
select pg_temp.runq('2030-03-04 10:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=2 state=2030-03-04 06:00/2030-03-03 20:00',
  'a run with no proof newer than the last alert changes nothing');

-- A newer proof while both alerts are still pending: no second row, but the state advances.
select pg_temp.proof('oa-v1-p2', '56000000-0000-0000-0000-0000000000a1', '2030-03-04 07:00+08');
select pg_temp.runq('2030-03-04 10:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=2 state=2030-03-04 10:00/2030-03-04 07:00',
  'a newer proof while an alert is pending queues no second alert per owner, yet the state advances');
select pg_temp.runq('2030-03-04 11:00+08');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=2 state=2030-03-04 10:00/2030-03-04 07:00',
  'once the state has advanced, the same proofs do not count again');

-- Finish the first owner's alert, keep the second owner's one in flight (sending), then add a third proof.
select pg_temp.ex($$ update private.owner_alerts set status = 'sent', sent_at = now()
  where venue_id = '56000000-0000-0000-0000-0000000000a1' and user_id = '56000000-0000-0000-0000-000000000001' $$);
select pg_temp.ex($$ update private.owner_alerts set status = 'sending', attempts = 1, locked_until = now() + interval '1 minute'
  where venue_id = '56000000-0000-0000-0000-0000000000a1' and user_id = '56000000-0000-0000-0000-000000000002' $$);
select pg_temp.proof('oa-v1-p3', '56000000-0000-0000-0000-0000000000a1', '2030-03-04 11:30+08');
create temp table r5 as select pg_temp.rund('2030-03-04 12:00+08') as consistent;
select ok((select consistent from r5), 'the run after a new proof returns exactly the rows it inserted');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=3 state=2030-03-04 12:00/2030-03-04 11:30',
  'an owner whose last alert is finished is alerted again for a newer proof');
select is(pg_temp.q($$ select string_agg(user_id::text || '=' || status::text, ',' order by user_id) from private.owner_alerts
  where venue_id = '56000000-0000-0000-0000-0000000000a1' and status in ('pending', 'sending') $$),
  '56000000-0000-0000-0000-000000000001=pending,56000000-0000-0000-0000-000000000002=sending',
  'the owner with an alert still sending gets no second one; the other gets a pending one');

-- Another timezone: Mon 20:00 UTC is Tue 04:00 in Manila (V1 closed) and Mon 09:00 in Pago Pago (V9 open).
select pg_temp.runq('2030-03-04 20:00+00');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a9'), 'rows=1 state=2030-03-05 04:00/2030-03-03 20:00',
  'a venue in Pago Pago is alerted when it is open in its own timezone');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a1'), 'rows=3 state=2030-03-04 12:00/2030-03-04 11:30',
  '... while the Manila venue, closed at the same instant, is left alone');

-- The proof comparison is against last_proof_at, not last_alert_at: V9's state is 2030-03-05 04:00 / 2030-03-03 20:00 (Manila);
-- a proof submitted in between (2030-03-04 12:00 UTC = 20:00 Manila) is new, so the next open run for V9 records it.
select pg_temp.proof('oa-v9-mid', '56000000-0000-0000-0000-0000000000a9', '2030-03-04 12:00+00');
select pg_temp.runq('2030-03-04 21:00+00');
select is(pg_temp.vs('56000000-0000-0000-0000-0000000000a9'), 'rows=1 state=2030-03-05 05:00/2030-03-04 20:00',
  'a proof newer than last_proof_at but older than last_alert_at still counts as new (compared with last_proof_at)');

-- ---------------------------------------------------------------------------
-- 4. public.claim_owner_alerts
-- ---------------------------------------------------------------------------
-- Alerts of other venues (leftovers in the shared local db, VC) are pushed out of the way.
select pg_temp.ex($$ update private.owner_alerts set next_attempt_at = now() + interval '1 day'
  where status = 'pending' and venue_id not in ('56000000-0000-0000-0000-0000000000a1') $$);
select pg_temp.ex($$ update private.owner_alerts set locked_until = now() + interval '1 hour'
  where status = 'sending' and venue_id not in ('56000000-0000-0000-0000-0000000000a1') $$);
-- Proofs reviewed in the app after the alerts were queued: one of V1's four waiting proofs (the 07:00 single), and all of V9's.
select pg_temp.review('56000000-0000-0000-0000-0000000000a1', 'Test oa-v1-p2');
select pg_temp.review('56000000-0000-0000-0000-0000000000a9');
-- V9's alert is due again so that the third claim picks it up with V1's first owner (V1's second owner is still sending).
select pg_temp.ex($$ update private.owner_alerts set next_attempt_at = now() - interval '1 minute'
  where venue_id = '56000000-0000-0000-0000-0000000000a9' and status = 'pending' $$);
-- VL (no settings row): L1 oldest pending, L2 not yet due, L3 live lease, L4 expired lease (2 attempts), L5 expired lease out of attempts
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000d001', '56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000011',
  'pending', 0, now() - interval '1 hour');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000d002', '56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000012',
  'pending', 0, now() + interval '1 hour');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000d003', '56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000013',
  'sending', 1, now() - interval '10 minutes', now() + interval '1 minute');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000d004', '56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000014',
  'sending', 2, now() - interval '30 minutes', now() - interval '1 second');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000d005', '56000000-0000-0000-0000-0000000000b1', '56000000-0000-0000-0000-000000000015',
  'sending', 5, now() - interval '40 minutes', now() - interval '1 second');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where venue_id = '56000000-0000-0000-0000-0000000000b1' $$), '5',
  'fixture: five lease-rule alerts on the venue without a settings row');

create temp table claimed (batch int, id uuid, venue_id uuid, to_email text, attempts smallint, venue_name text, venue_slug text,
  proofs_waiting integer, refunds_owed integer);
grant all on claimed to service_role;
set local role service_role;
select pg_temp.ex($$ insert into claimed select 1, * from public.claim_owner_alerts(1) $$);
reset role;
select is((select count(*)::int from claimed where batch = 1), 1, 'claim_owner_alerts(1) leases exactly one alert');
select is((select c.id::text from claimed c where batch = 1), '56000000-0000-0000-0000-00000000d001', '... the one due longest (ordered by next_attempt_at)');
select is((select concat_ws('|', c.venue_id, c.to_email, c.attempts, c.venue_name, c.venue_slug, c.proofs_waiting, c.refunds_owed)
  from claimed c where batch = 1),
  '56000000-0000-0000-0000-0000000000b1|e2e-oa-0011@example.com|1|e2e-oa-lease|e2e-oa-lease|0|0',
  'the claim returns venue, the stored email, the new attempt count, venue name (the slug without a settings row), slug and zero counts');
select is(pg_temp.q($$ select status::text || '/' || attempts || '/' || (locked_until = now() + interval '5 minutes')::text
  from private.owner_alerts where id = '56000000-0000-0000-0000-00000000d001' $$), 'sending/1/true',
  'a claimed alert is sending, attempts + 1, leased for 5 minutes');
select is(pg_temp.q($$ select status::text from private.owner_alerts where id = '56000000-0000-0000-0000-00000000d005' $$), 'failed',
  'an expired lease with 5 attempts is set to failed by the next claim');

set local role service_role;
select pg_temp.ex($$ insert into claimed select 2, * from public.claim_owner_alerts(0) $$);
reset role;
select is((select string_agg(c.id::text || '/' || c.attempts, ',') from claimed c where batch = 2), '56000000-0000-0000-0000-00000000d004/3',
  'p_limit 0 still claims one alert (at least 1); an expired lease is claimed again with attempts + 1');

set local role service_role;
select pg_temp.ex($$ insert into claimed select 3, * from public.claim_owner_alerts(null) $$);
reset role;
select is((select count(*)::int from claimed where batch = 3), 2,
  'the default limit claims what is left that is due (V1''s first owner, V9): not the future alert, not a live lease, not the failed one');
select is((select concat_ws('|', c.venue_id, c.to_email, c.attempts, c.venue_name, c.venue_slug, c.proofs_waiting, c.refunds_owed)
  from claimed c where batch = 3 and c.venue_id = '56000000-0000-0000-0000-0000000000a1'),
  '56000000-0000-0000-0000-0000000000a1|e2e-oa-o1@example.com|1|E2E OA e2e-oa-v1|e2e-oa-v1|3|2',
  'counts at claim time: 3 proofs waiting (4 were queued: single, checkout of 2 courts, 2 more singles; the 07:00 one was reviewed since) and 2 refunds owed (single, checkout of 2); name from venue_settings');
select is((select concat_ws('|', c.venue_id, c.attempts, c.proofs_waiting, c.refunds_owed)
  from claimed c where batch = 3 and c.venue_id = '56000000-0000-0000-0000-0000000000a9'),
  '56000000-0000-0000-0000-0000000000a9|1|0|0',
  'a proof reviewed after queueing lowers the count: V9''s only proofs were reviewed, so proofs_waiting is 0');
select is(pg_temp.q($$ select string_agg(id::text || '=' || status::text || '/' || attempts, ',' order by id) from private.owner_alerts
  where venue_id = '56000000-0000-0000-0000-0000000000b1' and id in ('56000000-0000-0000-0000-00000000d002', '56000000-0000-0000-0000-00000000d003') $$),
  '56000000-0000-0000-0000-00000000d002=pending/0,56000000-0000-0000-0000-00000000d003=sending/1',
  'a future alert and a live lease are left alone');
set local role service_role;
select pg_temp.ex($$ insert into claimed select 4, * from public.claim_owner_alerts(20) $$);
reset role;
select is((select count(*)::int from claimed where batch = 4) * 100 + (select count(*)::int from claimed where batch < 4), 4,
  'nothing is due once everything is leased (the first three claims returned four alerts in all)');

-- ---------------------------------------------------------------------------
-- 5. public.finish_owner_alert (alert d001 is walked through every outcome)
-- ---------------------------------------------------------------------------
create temp table fid as select '56000000-0000-0000-0000-00000000d001'::uuid as id;
grant select on fid to anon, authenticated, service_role;

-- The row as 'status/attempts/seconds-to-next/lock-cleared/has-sent_at/last_error' (reads past the caller's privileges).
create function pg_temp.rowof() returns text language plpgsql security definer as $$
declare r text;
begin
  select concat_ws('/', a.status::text, a.attempts, (extract(epoch from a.next_attempt_at - now()))::int, (a.locked_until is null)::text,
                   (a.sent_at is not null)::text, coalesce(a.last_error, '-')) into r
  from private.owner_alerts a where a.id = (select f.id from fid f);
  return r;
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- 'result|row' after finishing, or 'ERR <sqlstate> <hint>'.
create function pg_temp.fin2(p_id uuid, p_outcome text, p_error text default null) returns text language plpgsql as $$
declare v text; h text;
begin
  v := public.finish_owner_alert(p_id, p_outcome, p_error)::text;
  return v || '|' || pg_temp.rowof();
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || sqlstate || ' ' || coalesce(nullif(h, ''), '-');
end $$;

-- Puts d001 back to a lease with the given attempts.
create function pg_temp.rearm(p_attempts int) returns void language plpgsql as $$
begin
  update private.owner_alerts set status = 'sending', attempts = p_attempts, locked_until = now() + interval '5 minutes',
    sent_at = null, last_error = null, next_attempt_at = now()
  where id = (select f.id from fid f);
exception when others then
  null;
end $$;
grant execute on function pg_temp.fin2(uuid, text, text), pg_temp.rowof() to anon, authenticated, service_role;

select pg_temp.rearm(1);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'sent'), 'sent|sent/1/0/true/true/-', 'sent: status sent, sent_at set, lease cleared');
select is(pg_temp.fin2((select id from fid), 'sent'), 'ERR P0001 invalid_state', 'an alert that is not sending cannot be finished (invalid_state)');
reset role;
select pg_temp.rearm(1);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'skipped', 'No Resend key'), 'skipped|skipped/1/0/true/true/No Resend key',
  'skipped: status skipped, sent_at set, the reason kept');
reset role;
select pg_temp.rearm(1);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'failed', 'boom'), 'pending|pending/1/60/true/false/boom', 'failed after attempt 1: pending, retry in 1 minute');
select is(pg_temp.fin2((select id from fid), 'failed', 'boom'), 'ERR P0001 invalid_state', 'a retried (pending) alert is not sending any more: invalid_state');
reset role;
select pg_temp.rearm(2);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'failed', 'boom'), 'pending|pending/2/300/true/false/boom', 'failed after attempt 2: retry in 5 minutes');
reset role;
select pg_temp.rearm(3);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'failed', 'boom'), 'pending|pending/3/900/true/false/boom', 'failed after attempt 3: retry in 15 minutes');
reset role;
select pg_temp.rearm(4);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'failed', 'boom'), 'pending|pending/4/3600/true/false/boom', 'failed after attempt 4: retry in 60 minutes');
reset role;
select pg_temp.rearm(5);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'failed', 'boom'), 'failed|failed/5/0/true/false/boom', 'failed on attempt 5: the alert is failed for good');
reset role;
select pg_temp.rearm(1);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'failed'), 'pending|pending/1/60/true/false/Send failed.', 'failed without a message records "Send failed."');
reset role;
select pg_temp.rearm(3);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'deferred'), 'pending|pending/2/' ||
  (extract(epoch from ((date_trunc('day', now() at time zone 'utc') + interval '1 day 5 minutes') at time zone 'utc') - now()))::int::text ||
  '/true/false/Deferred: the email quota is used up.',
  'deferred: back to pending without spending the attempt, retried 5 minutes after the next UTC midnight');
reset role;
select pg_temp.rearm(0);
set local role service_role;
select is(pg_temp.fin2((select id from fid), 'deferred', 'quota'), 'pending|pending/0/' ||
  (extract(epoch from ((date_trunc('day', now() at time zone 'utc') + interval '1 day 5 minutes') at time zone 'utc') - now()))::int::text ||
  '/true/false/quota',
  'deferred never takes attempts below 0');
select is(pg_temp.fin2((select id from fid), 'bounced'), 'ERR P0001 invalid_input', 'an unknown outcome is refused (invalid_input)');
select is(pg_temp.fin2(gen_random_uuid(), 'bounced'), 'ERR P0001 invalid_input', 'the outcome is checked before the alert is looked up');
select is(pg_temp.fin2(gen_random_uuid(), 'sent'), 'ERR P0001 not_found', 'an unknown alert is not_found');
reset role;

-- ---------------------------------------------------------------------------
-- 6. Scheduling, waking the worker, retention
-- ---------------------------------------------------------------------------
select is(pg_temp.q($$ select schedule || '|' || command from cron.job where jobname = 'owner-alerts' $$),
  '0 * * * *|select private.queue_owner_alerts()', 'the owner-alerts cron job runs the queue at the top of every hour');

-- Nothing else is due: outbox mail and every alert of the shared db are pushed out; d001 sits in the future after the defer,
-- d002 is not due, d003/d004 and V1's alerts hold live leases.
update public.email_outbox set next_attempt_at = now() + interval '1 day' where status = 'pending';
update public.email_outbox set locked_until = now() + interval '1 hour' where status = 'sending';
select pg_temp.ex($$ update private.owner_alerts set next_attempt_at = now() + interval '1 day' where status = 'pending' and id <> '56000000-0000-0000-0000-00000000d002' $$);
select pg_temp.ex($$ update private.owner_alerts set locked_until = now() + interval '1 hour' where status = 'sending' $$);
select vault.create_secret('http://example.invalid/functions/v1/send-emails', 'email_worker_url');
select vault.create_secret('test-worker-secret', 'email_worker_secret');
select is(private.kick_email_worker(), null, 'with the secrets but no due mail or alert, the worker is not called');
select pg_temp.ex($$ update private.owner_alerts set next_attempt_at = now() - interval '1 second' where id = '56000000-0000-0000-0000-00000000d002' $$);
-- (in its own statement: the queued request is only visible to the next statement's snapshot)
create temp table kicked as select private.kick_email_worker() as id;
select ok(
  (select q.headers ->> 'x-worker-secret' = 'test-worker-secret' and q.body = convert_to('{}', 'UTF8')
   from kicked k join net.http_request_queue q on q.id = k.id),
  'a due pending alert wakes the worker');
select pg_temp.ex($$ update private.owner_alerts set next_attempt_at = now() + interval '1 day' where id = '56000000-0000-0000-0000-00000000d002' $$);
select pg_temp.ex($$ update private.owner_alerts set locked_until = now() - interval '1 second' where id = '56000000-0000-0000-0000-00000000d003' $$);
create temp table kicked2 as select private.kick_email_worker() as id;
select ok((select k.id is not null from kicked2 k), 'a sending alert whose lease has expired wakes the worker too');

-- Purge: finished alerts older than 30 days go, pending ones and newer ones stay.
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000e001', '56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021',
  'sent', 1, now(), null, now() - interval '31 days');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000e002', '56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021',
  'skipped', 1, now(), null, now() - interval '31 days');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000e003', '56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021',
  'failed', 5, now(), null, now() - interval '31 days');
select pg_temp.ins_alert('56000000-0000-0000-0000-00000000e004', '56000000-0000-0000-0000-0000000000b2', '56000000-0000-0000-0000-000000000021',
  'sent', 1, now(), null, now() - interval '29 days');
select pg_temp.ex($$ update private.owner_alerts set created_at = now() - interval '31 days'
  where venue_id = '56000000-0000-0000-0000-0000000000b2' and status = 'pending' $$);
create temp table purge_before as select
  (select count(*) from public.email_outbox) + pg_temp.tot() as n;
create temp table purged as select private.purge_email_outbox() as n;
select ok((select n from purged) >= 3, 'the purge returns at least the three old finished alerts it deleted');
select ok((select n from purged) >= 3 and (select n from purged)::bigint
  = (select b.n from purge_before b) - ((select count(*) from public.email_outbox) + pg_temp.tot()),
  'the purge returns outbox rows plus alert rows deleted');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where id in
  ('56000000-0000-0000-0000-00000000e001', '56000000-0000-0000-0000-00000000e002', '56000000-0000-0000-0000-00000000e003') $$), '0',
  'sent, skipped and failed alerts older than 30 days are deleted');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where id = '56000000-0000-0000-0000-00000000e004' $$), '1',
  'a finished alert younger than 30 days stays');
select is(pg_temp.q($$ select count(*)::text from private.owner_alerts where venue_id = '56000000-0000-0000-0000-0000000000b2'
  and status = 'pending' and created_at < now() - interval '30 days' $$), '1', 'a pending alert stays however old it is');

select * from finish();
rollback;
