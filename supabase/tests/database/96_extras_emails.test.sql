-- T37.4: extras in emails (TASKS M37 / T37.4, SPEC §5 rule 11, §8). Written from the approved plan, not from the code.
--   * private.booking_email_data gains extras_amount (number, 0 when none) and extras ([] when none) of {name, quantity, price, price_unit, amount}
--     read from public.booking_extras, ordered by created_at, name
--   * private.group_email_data: the same keys, the sum and the list over the group's bookings (the lead holds them all)
--   * create_booking inserts the booking (booking_created is queued) BEFORE its booking_extras rows, so an AFTER INSERT trigger on
--     booking_extras merges the two keys into the booking's still pending booking_created row; a sent row is never touched
--   * create_booking_group queues booking_created after its extras insert, so it has them already
--   * payment_confirmed and booking_reminder carry them too (single and group; a group's emails are one row at the lead)
--   * comment on venue_extras says "rule 11"; an index on booking_extras (venue_id) exists
-- Fixtures: venue X (active, courts XE T1 at 100 and XE T2 at 200 an hour, extras Paddle 50 per_hour and Balls 30 per_booking), one staff member.
-- The booking fee is set to 10 (the local one is 0). Days are the venue-local today plus k (pg_temp.at(k, hour)), so the file holds at any
-- weekday and hour. Asia/Manila is UTC+8. Everything that touches a missing object goes through a catching helper.
-- Outbox rows are read as postgres (anon and authenticated have no grants on email_outbox).
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

create temp table fxd (d date);
create temp table gr (label text, pos integer, booking_group_id uuid, id uuid, reference_code text, court_id uuid, guest_token text);
create temp table pp (label text, payment_id uuid);
create temp table snap (label text, v text);
create temp table xt (label text primary key, id uuid);

create function pg_temp.r(p_sql text) returns text language plpgsql as $$
declare v text; h text;
begin
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
create function pg_temp.e(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
create function pg_temp.as_anon() returns void language sql as $$ select set_config('request.jwt.claims', '{"role": "anon"}', true) $$;
create function pg_temp.as_staff() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true) $$;
create function pg_temp.as_service() returns void language sql as $$ select set_config('request.jwt.claims', '{"role": "service_role"}', true) $$;
create function pg_temp.at(p_k integer, p_hh integer, p_mm integer default 0) returns timestamptz language sql stable as $$
  select (((select d from fxd) + p_k) + make_interval(hours => p_hh, mins => p_mm)) at time zone 'Asia/Manila'
$$;
create function pg_temp.cid(p text) returns uuid language sql stable as $$ select id from public.courts where name = 'E2E XE ' || p $$;
create function pg_temp.xid(p text) returns uuid language sql stable as $$ select id from xt where label = p $$;
create function pg_temp.it(p_court text, p_k integer, p_hh integer, p_slots integer default 1) returns jsonb language sql stable as $$
  select jsonb_build_object('court_id', pg_temp.cid(p_court), 'start', pg_temp.at(p_k, p_hh), 'slots', p_slots)
$$;
create function pg_temp.xj(p_spec text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('extra_id', pg_temp.xid(split_part(s, ':', 1)), 'quantity', split_part(s, ':', 2)::int)), '[]'::jsonb)
  from unnest(string_to_array(p_spec, ',')) s where s <> ''
$$;
create function pg_temp.nth(p_label text, p_pos integer) returns uuid language sql stable as $$ select id from gr where label = p_label and pos = p_pos $$;

-- create_booking as a guest with p_extras; the row goes to gr. 'done' or 'ERR <hint>'.
create function pg_temp.cbx(p_label text, p_court text, p_k integer, p_hh integer, p_extras jsonb default null, p_slots integer default 1)
returns text language plpgsql as $$
declare h text;
begin
  execute 'insert into gr select $1, 1, null::uuid, r.id, r.reference_code, $2, r.guest_token
           from public.create_booking(p_court_id => $2, p_start => $3, p_slots => $4, p_guest_name => $5, p_guest_email => $6,
             p_guest_phone => case when $6 is not null then ''0917 000 0000'' end, p_extras => $7) r'
    using p_label, pg_temp.cid(p_court), pg_temp.at(p_k, p_hh), p_slots, 'Gina Guest', 'gina@example.com', p_extras;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
create function pg_temp.cgx(p_label text, p_items jsonb, p_extras jsonb default null) returns text language plpgsql as $$
declare h text;
begin
  execute 'insert into gr select $1, (row_number() over ())::int, r.booking_group_id, r.id, r.reference_code, r.court_id, r.guest_token
           from public.create_booking_group(p_items => $2, p_guest_name => $3, p_guest_email => $4,
             p_guest_phone => case when $4 is not null then ''0917 000 0000'' end, p_extras => $5) r'
    using p_label, p_items, 'Gina Guest', 'gina@example.com', p_extras;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
-- record_payment_proof as service_role on the label's pos-th booking, for the label's total amount_due.
create function pg_temp.proof(p_label text, p_pos integer default 1) returns text language plpgsql as $$
declare h text; v_id uuid := (select g.id from gr g where g.label = p_label and g.pos = p_pos);
begin
  insert into pp select p_label, r.payment_id
  from public.record_payment_proof(v_id, v_id::text || '/proof.png', 'gcash',
    (select sum(bk.amount_due) from gr g join public.bookings bk on bk.id = g.id where g.label = p_label), 'REF-1', null) r;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
create function pg_temp.rj(p_now timestamptz) returns text language plpgsql as $$
begin
  execute 'select private.queue_booking_reminders($1)' using p_now;
  return 'ok';
exception when others then
  return 'ERR ' || sqlerrm;
end $$;

-- Outbox digests (read as postgres).
create function pg_temp.ob(p_label text, p_kind text) returns integer language sql stable as $$
  select count(*)::int from public.email_outbox o where o.booking_id in (select g.id from gr g where g.label = p_label) and o.kind::text = p_kind
$$;
create function pg_temp.obl(p_label text, p_kind text) returns integer language sql stable as $$
  select count(*)::int from public.email_outbox o where o.booking_id = pg_temp.nth(p_label, 1) and o.kind::text = p_kind
$$;
create function pg_temp.od(p_label text, p_kind text) returns jsonb language sql stable as $$
  select o.data from public.email_outbox o
  where o.booking_id in (select g.id from gr g where g.label = p_label) and o.kind::text = p_kind
  order by o.created_at, o.id limit 1
$$;
-- 'name:quantity:price:unit:amount,...' in array order; '<empty>' for [], '<no extras>' when the key is missing or not an array.
create function pg_temp.xs(p_data jsonb) returns text language sql stable as $$
  select case when jsonb_typeof(p_data -> 'extras') = 'array'
    then coalesce((select string_agg((e ->> 'name') || ':' || (e ->> 'quantity') || ':' || (e ->> 'price')::numeric(12, 2)::text || ':' || (e ->> 'price_unit')
                                     || ':' || (e ->> 'amount')::numeric(12, 2)::text, ',' order by n)
                   from jsonb_array_elements(p_data -> 'extras') with ordinality t(e, n)), '<empty>')
    else '<no extras>' end
$$;
create function pg_temp.xa(p_data jsonb) returns text language sql stable as $$
  select coalesce(((p_data ->> 'extras_amount')::numeric(12, 2))::text, '<none>')
$$;
create function pg_temp.due(p_data jsonb) returns text language sql stable as $$
  select coalesce(((p_data ->> 'amount_due')::numeric(12, 2))::text, '<none>')
$$;
create function pg_temp.cn(p_data jsonb) returns text language sql stable as $$
  select case when jsonb_typeof(p_data -> 'courts') = 'array'
    then coalesce((select string_agg(e ->> 'court_name', ',' order by n) from jsonb_array_elements(p_data -> 'courts') with ordinality t(e, n)), '<empty>')
    else '<no courts>' end
$$;

-- Fixtures
insert into auth.users (id, email) values ('22222222-2222-2222-2222-222222222222', 'e2e-xe-staff@example.com');
insert into public.venues (id, slug, status) values ('a0000000-0000-0000-0000-0000000096a1', 'e2e-xe-a', 'active');
insert into public.venue_members (venue_id, user_id, role) values ('a0000000-0000-0000-0000-0000000096a1', '22222222-2222-2222-2222-222222222222', 'staff');
insert into public.venue_settings (venue_id, name, timezone, waiver_text) values ('a0000000-0000-0000-0000-0000000096a1', 'E2E XE A', 'Asia/Manila', '');
update public.venue_settings set payment_hold_minutes = 45, cancel_cutoff_hours = 1, max_rejections = 2, booking_window_days = 30
  where venue_id = 'a0000000-0000-0000-0000-0000000096a1';
insert into public.operating_hours (venue_id, day_of_week, open_time, close_time)
select 'a0000000-0000-0000-0000-0000000096a1', d, time '06:00', time '22:00' from generate_series(0, 6) d;
insert into public.courts (id, venue_id, name, sport, default_hourly_rate, is_active) values
  ('c0000000-0000-0000-0000-0000000096a1', 'a0000000-0000-0000-0000-0000000096a1', 'E2E XE T1', 'tennis', 100, true),
  ('c0000000-0000-0000-0000-0000000096a2', 'a0000000-0000-0000-0000-0000000096a1', 'E2E XE T2', 'tennis', 200, true);
insert into fxd select private.local_today('a0000000-0000-0000-0000-0000000096a1');
update public.platform_pricing set booking_fee = 10;
insert into public.venue_extras (id, venue_id, name, price, price_unit, sort_order) values
  ('e0000000-0000-0000-0000-0000000096e1', 'a0000000-0000-0000-0000-0000000096a1', 'Paddle', 50, 'per_hour', 0),
  ('e0000000-0000-0000-0000-0000000096e2', 'a0000000-0000-0000-0000-0000000096a1', 'Balls', 30, 'per_booking', 0);
insert into xt values ('paddle', 'e0000000-0000-0000-0000-0000000096e1'), ('balls', 'e0000000-0000-0000-0000-0000000096e2');
grant all on all tables in schema pg_temp to anon, authenticated, service_role;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Comment and index
-- ---------------------------------------------------------------------------
select ok(coalesce(obj_description('public.venue_extras'::regclass, 'pg_class') like '%rule 11%'
    and obj_description('public.venue_extras'::regclass, 'pg_class') not like '%rule 13%', false),
  'the venue_extras comment cites SPEC §5 rule 11, not rule 13');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'booking_extras' and indexdef like '%(venue_id)%'),
  'an index on booking_extras (venue_id) exists');

-- ---------------------------------------------------------------------------
-- Single booking with extras, and one without (guest, anon)
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
-- s1: T1 tomorrow 10-12 (2 hours, 200), paddle x2 per hour = 50 x 2 x 2 = 200, balls x1 = 30: extras 230, fee 10, due 440.
select is(pg_temp.cbx('s1', 'T1', 1, 10, pg_temp.xj('paddle:2,balls:1'), 2), 'done', 's1: a guest books 2 hours with paddle x2 and balls x1');
-- s0: T2 tomorrow 18:00, no extras.
select is(pg_temp.cbx('s0', 'T2', 1, 18), 'done', 's0: a guest books without extras');
reset role;
select is(pg_temp.xs(pg_temp.od('s1', 'booking_created')), 'Balls:1:30.00:per_booking:30.00,Paddle:2:50.00:per_hour:200.00',
  'single booking_created lists both extras with their amounts, ordered by name');
select is(pg_temp.xa(pg_temp.od('s1', 'booking_created')), '230.00', 'single booking_created extras_amount is the sum (230)');
select is(pg_temp.due(pg_temp.od('s1', 'booking_created')), '440.00', 'single booking_created amount_due = court 200 + extras 230 + fee 10');
select is(pg_temp.ob('s1', 'booking_created'), 1, 's1: exactly one booking_created row (the trigger patches, it does not duplicate)');
select is(pg_temp.ob('s0', 'booking_created'), 1, 's0: the booking without extras has its one booking_created row');
select is(pg_temp.xs(pg_temp.od('s0', 'booking_created')), '<empty>', 's0: extras is [] when the booking has none');
select is(pg_temp.xa(pg_temp.od('s0', 'booking_created')), '0.00', 's0: extras_amount is 0 when the booking has none');

-- ---------------------------------------------------------------------------
-- Group with extras: g1 = T1 + T2 tomorrow 14:00 (1 hour each): paddle x1 = 50 x 1 hour, balls x2 = 60: extras 110, courts 300, fee 10
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select is(pg_temp.cgx('g1', jsonb_build_array(pg_temp.it('T1', 1, 14), pg_temp.it('T2', 1, 14)), pg_temp.xj('paddle:1,balls:2')), 'done',
  'g1: a guest books two courts with paddle x1 and balls x2');
reset role;
select is(pg_temp.ob('g1', 'booking_created') || '|' || pg_temp.obl('g1', 'booking_created'), '1|1', 'g1: ONE booking_created, at the lead');
select is(pg_temp.xs(pg_temp.od('g1', 'booking_created')), 'Balls:2:30.00:per_booking:60.00,Paddle:1:50.00:per_hour:50.00',
  'group booking_created lists the extras once, not per court');
select is(pg_temp.xa(pg_temp.od('g1', 'booking_created')), '110.00', 'group booking_created extras_amount is the sum (110)');
select is(pg_temp.due(pg_temp.od('g1', 'booking_created')), '420.00', 'group booking_created amount_due = courts 300 + extras 110 + fee 10');
select is(pg_temp.cn(pg_temp.od('g1', 'booking_created')), 'E2E XE T1,E2E XE T2', 'group booking_created still lists both courts');

-- ---------------------------------------------------------------------------
-- payment_confirmed: proofs by service_role, approval by staff
-- ---------------------------------------------------------------------------
set local role service_role;
select pg_temp.as_service();
select is(pg_temp.proof('s1') || ',' || pg_temp.proof('g1', 2), 'done,done', 'proofs for s1 and for g1 (from its second court)');
reset role;
set local role authenticated;
select pg_temp.as_staff();
select is(pg_temp.r(format($f$ select status::text from public.review_payment(%L, true, null) $f$, pg_temp.nth('s1', 1)))
  || ',' || pg_temp.r(format($f$ select status::text from public.review_payment(%L, true, null) $f$, pg_temp.nth('g1', 2))),
  'confirmed,confirmed', 'staff approve s1 and g1');
reset role;
select is(pg_temp.ob('s1', 'payment_confirmed'), 1, 's1: one payment_confirmed');
select is(pg_temp.xs(pg_temp.od('s1', 'payment_confirmed')), 'Balls:1:30.00:per_booking:30.00,Paddle:2:50.00:per_hour:200.00',
  'single payment_confirmed carries the extras');
select is(pg_temp.xa(pg_temp.od('s1', 'payment_confirmed')), '230.00', 'single payment_confirmed carries extras_amount');
select is(pg_temp.ob('g1', 'payment_confirmed') || '|' || pg_temp.obl('g1', 'payment_confirmed'), '1|1', 'g1: ONE payment_confirmed, at the lead');
select is(pg_temp.xs(pg_temp.od('g1', 'payment_confirmed')), 'Balls:2:30.00:per_booking:60.00,Paddle:1:50.00:per_hour:50.00',
  'group payment_confirmed carries the extras once');
select is(pg_temp.xa(pg_temp.od('g1', 'payment_confirmed')), '110.00', 'group payment_confirmed carries extras_amount (the sum)');
select is(pg_temp.cn(pg_temp.od('g1', 'payment_confirmed')), 'E2E XE T1,E2E XE T2', 'group payment_confirmed still lists both courts');

-- ---------------------------------------------------------------------------
-- booking_reminder: tomorrow's confirmed bookings, job at 18:30 local today
-- ---------------------------------------------------------------------------
update public.bookings set confirmed_at = pg_temp.at(0, 9)
where id in (select g.id from gr g where g.label in ('s1', 'g1')) and status = 'confirmed';
select is(pg_temp.rj(pg_temp.at(0, 18, 30)), 'ok', 'the reminder job runs at 18:30 local');
select is(pg_temp.xs(pg_temp.od('s1', 'booking_reminder')), 'Balls:1:30.00:per_booking:30.00,Paddle:2:50.00:per_hour:200.00',
  'single booking_reminder carries the extras');
select is(pg_temp.xa(pg_temp.od('s1', 'booking_reminder')), '230.00', 'single booking_reminder carries extras_amount');
select is(pg_temp.ob('g1', 'booking_reminder') || '|' || pg_temp.obl('g1', 'booking_reminder'), '1|1', 'g1: ONE booking_reminder, at the lead');
select is(pg_temp.xs(pg_temp.od('g1', 'booking_reminder')), 'Balls:2:30.00:per_booking:60.00,Paddle:1:50.00:per_hour:50.00',
  'group booking_reminder carries the extras once');
select is(pg_temp.xa(pg_temp.od('g1', 'booking_reminder')), '110.00', 'group booking_reminder carries extras_amount (the sum)');

-- ---------------------------------------------------------------------------
-- The trigger on booking_extras patches a pending booking_created, never duplicates, never touches a sent one
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select is(pg_temp.cbx('pb', 'T1', 3, 10), 'done', 'pb: a guest books without extras (booking_created pending)');
select is(pg_temp.cbx('sk', 'T1', 3, 12), 'done', 'sk: a guest books without extras (booking_created will be marked sent)');
reset role;
-- pb gets a booking_extras row written the way create_booking does (after the booking and its email).
select is(pg_temp.e(format($f$ update public.bookings set extras_amount = 25 where id = %L $f$, pg_temp.nth('pb', 1))), 'ok', 'pb: extras_amount set to 25');
select is(pg_temp.e(format($f$ insert into public.booking_extras (venue_id, booking_id, extra_id, name, price, price_unit, quantity, amount)
  values ('a0000000-0000-0000-0000-0000000096a1', %L, %L, 'Balls', 25, 'per_booking', 1, 25) $f$, pg_temp.nth('pb', 1), pg_temp.xid('balls'))), 'ok',
  'pb: a booking_extras row is inserted');
select is(pg_temp.xs(pg_temp.od('pb', 'booking_created')), 'Balls:1:25.00:per_booking:25.00',
  'the pending booking_created now lists the new extra (merged by the trigger)');
select is(pg_temp.xa(pg_temp.od('pb', 'booking_created')), '25.00', 'and carries extras_amount 25');
select is(pg_temp.ob('pb', 'booking_created'), 1, 'still exactly one booking_created row for pb');
select is(pg_temp.od('pb', 'booking_created') ->> 'reference_code', (select reference_code from gr where label = 'pb'),
  'the merge keeps the rest of the snapshot (reference_code)');
-- sk: the row is already sent, then an extras row arrives: the snapshot stays as it was.
select is(pg_temp.e(format($f$ update public.email_outbox set status = 'sent', sent_at = now() where booking_id = %L and kind = 'booking_created' $f$, pg_temp.nth('sk', 1))),
  'ok', 'sk: its booking_created is marked sent');
insert into snap select 'sk_before', pg_temp.od('sk', 'booking_created')::text;
select is(pg_temp.e(format($f$ insert into public.booking_extras (venue_id, booking_id, extra_id, name, price, price_unit, quantity, amount)
  values ('a0000000-0000-0000-0000-0000000096a1', %L, %L, 'Balls', 25, 'per_booking', 1, 25) $f$, pg_temp.nth('sk', 1), pg_temp.xid('balls'))), 'ok',
  'sk: a booking_extras row is inserted after the email was sent');
select is(pg_temp.od('sk', 'booking_created')::text, (select v from snap where label = 'sk_before'), 'a sent booking_created is not modified');
select is(pg_temp.ob('sk', 'booking_created'), 1, 'sk: still exactly one booking_created row');

select * from finish();
rollback;
