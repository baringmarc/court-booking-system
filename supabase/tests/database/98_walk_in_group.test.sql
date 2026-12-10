-- T49.1: public.create_walk_in_group(p_items, p_name, p_phone, p_method, p_amount, p_reference_number). Written from the approved plan, not the code.
--   * staff only (forbidden for a signed-in non-staff, for staff of another venue; anon has no execute), then walk_ins_off, then the items
--     (invalid_input, too_many_courts), then each item through validate_booking_slot(..., true) (message starts with the court's name),
--     then name / phone / reference / method / amount checks; all or nothing
--   * one booking_groups row (lead = earliest start, ties by court id), confirmed walk_in bookings with no fee and no email,
--     one approved payment per booking, the typed amount split in proportion to each price with the remainder on the lead
-- Fixtures: venue A (active, walk-ins on, open 00:00-24:00 every day so the hour in progress exists whatever the time; courts A1..A7 at
-- 100..700 an hour), venue B (walk-ins on, its own staff), venue O (walk-ins OFF, staff A is a member). The booking fee is set to 10 so a fee of 0
-- on the walk-ins is a real assertion. Every call to the new function goes through dynamic SQL (pg_temp.wg, pg_temp.hint_of, ...) so a missing
-- function fails its own assertion. Dates are the venue-local today plus k days, so the file holds at any weekday and hour.
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

create temp table fxd (d date);
-- Rows returned by create_walk_in_group: pos 1 is the lead.
create temp table wr (label text, pos integer, booking_group_id uuid, id uuid, reference_code text, court_id uuid);
create temp table ct (label text primary key, id uuid, name text);
grant all on all tables in schema pg_temp to anon, authenticated, service_role;

create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- 'ok', or the hint of a P0001 (sqlstate otherwise).
create function pg_temp.hint_of(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return case when sqlstate = 'P0001' then coalesce(nullif(h, ''), 'P0001') else sqlstate end;
end $$;
-- 'sqlstate|hint|named|detail': does the message start with the court's name, and is the detail that court's id.
create function pg_temp.errx(p_sql text, p_court text) returns text language plpgsql as $$
declare h text; m text; d text; s text; n text; i uuid;
begin
  select c.name, c.id into n, i from ct c where c.label = p_court;
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics h = pg_exception_hint, m = message_text, d = pg_exception_detail;
  s := sqlstate;
  return s || '|' || case when s = 'P0001' then coalesce(h, '') else '' end || '|' || case when m like n || '%' then 'named' else 'unnamed[' || m || ']' end
    || '|' || case when d = i::text then 'detail_ok' else 'detail[' || coalesce(d, '') || ']' end;
end $$;
create function pg_temp.as_anon() returns void language sql as $$ select set_config('request.jwt.claims', '{"role": "anon"}', true) $$;
create function pg_temp.as_player() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true) $$;
create function pg_temp.as_staff_a() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true) $$;
create function pg_temp.as_staff_b() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "77777777-7777-7777-7777-777777777777", "role": "authenticated"}', true) $$;

create function pg_temp.at(p_k integer, p_hh integer) returns timestamptz language sql stable as $$
  select (((select d from fxd) + p_k) + make_interval(hours => p_hh)) at time zone 'Asia/Manila'
$$;
create function pg_temp.cid(p text) returns uuid language sql stable as $$ select id from ct where label = p $$;
create function pg_temp.it(p_court text, p_k integer, p_hh integer, p_slots integer default 1) returns jsonb language sql stable as $$
  select jsonb_build_object('court_id', pg_temp.cid(p_court), 'start', pg_temp.at(p_k, p_hh), 'slots', p_slots)
$$;
-- An items array from several items.
create function pg_temp.arr(variadic p_items jsonb[]) returns jsonb language sql stable as $$ select to_jsonb(p_items) $$;

-- create_walk_in_group as the current role; the rows go to wr. 'done' or 'ERR <hint or sqlstate>'.
create function pg_temp.wg(p_label text, p_items jsonb, p_name text default 'Walker Wendy', p_phone text default '0917 555 0000',
                           p_method text default 'cash', p_amount numeric default null, p_ref text default null) returns text language plpgsql as $$
declare h text;
begin
  execute 'insert into wr select $1, (row_number() over ())::int, r.booking_group_id, r.id, r.reference_code, r.court_id
           from public.create_walk_in_group($2, $3, $4, $5::public.payment_method, $6, $7) r'
    using p_label, p_items, p_name, p_phone, p_method, p_amount, p_ref;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
-- The hint of a refused call with the default name; a different name, phone, method, amount or reference goes through the arguments.
create function pg_temp.wh(p_items jsonb, p_name text default 'Walker Wendy', p_phone text default '0917 555 0000',
                           p_method text default 'cash', p_amount numeric default null, p_ref text default null) returns text language plpgsql as $$
declare h text;
begin
  execute 'select * from public.create_walk_in_group($1, $2, $3, $4::public.payment_method, $5, $6)'
    using p_items, p_name, p_phone, p_method, p_amount, p_ref;
  return 'ok';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return case when sqlstate = 'P0001' then coalesce(nullif(h, ''), 'P0001') else sqlstate end;
end $$;
create function pg_temp.lead(p text) returns uuid language sql stable as $$ select id from wr where label = p and pos = 1 $$;
-- Bookings, groups and payments of venue A: the same before and after a refused call.
create function pg_temp.cnt() returns text language sql stable as $$
  select (select count(*) from public.bookings bk join public.courts c on c.id = bk.court_id where c.venue_id = 'a0000000-0000-0000-0000-0000000098a1')::text
    || '|' || (select count(*) from public.booking_groups where venue_id = 'a0000000-0000-0000-0000-0000000098a1')::text
    || '|' || (select count(*) from public.payments p join public.bookings bk on bk.id = p.booking_id join public.courts c on c.id = bk.court_id
               where c.venue_id = 'a0000000-0000-0000-0000-0000000098a1')::text
$$;
create temp table snap (label text primary key, v text);
grant all on all tables in schema pg_temp to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'e2e-wg-p1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'e2e-wg-staff-a@example.com'),
  ('77777777-7777-7777-7777-777777777777', 'e2e-wg-staff-b@example.com');
insert into public.venues (id, slug, status) values
  ('a0000000-0000-0000-0000-0000000098a1', 'e2e-wg-a', 'active'),
  ('b0000000-0000-0000-0000-0000000098b1', 'e2e-wg-b', 'active'),
  ('a0000000-0000-0000-0000-0000000098d1', 'e2e-wg-off', 'active');
insert into public.venue_members (venue_id, user_id, role) values
  ('a0000000-0000-0000-0000-0000000098a1', '22222222-2222-2222-2222-222222222222', 'staff'),
  ('a0000000-0000-0000-0000-0000000098d1', '22222222-2222-2222-2222-222222222222', 'staff'),
  ('b0000000-0000-0000-0000-0000000098b1', '77777777-7777-7777-7777-777777777777', 'staff');
insert into public.venue_settings (venue_id, name, timezone, waiver_text) values
  ('a0000000-0000-0000-0000-0000000098a1', 'E2E WG A', 'Asia/Manila', ''),
  ('b0000000-0000-0000-0000-0000000098b1', 'E2E WG B', 'Asia/Manila', ''),
  ('a0000000-0000-0000-0000-0000000098d1', 'E2E WG Off', 'Asia/Manila', '');
update public.venue_settings set walk_ins_enabled = true
  where venue_id in ('a0000000-0000-0000-0000-0000000098a1', 'b0000000-0000-0000-0000-0000000098b1');
insert into public.operating_hours (venue_id, day_of_week, open_time, close_time)
select v.id, d, time '00:00', time '24:00'
from (values ('a0000000-0000-0000-0000-0000000098a1'::uuid), ('b0000000-0000-0000-0000-0000000098b1'::uuid),
             ('a0000000-0000-0000-0000-0000000098d1'::uuid)) v(id), generate_series(0, 6) d;
insert into public.courts (id, venue_id, name, sport, default_hourly_rate, is_active) values
  ('c0000000-0000-0000-0000-0000000098a1', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A1', 'tennis', 100, true),
  ('c0000000-0000-0000-0000-0000000098a2', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A2', 'tennis', 200, true),
  ('c0000000-0000-0000-0000-0000000098a3', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A3', 'tennis', 300, true),
  ('c0000000-0000-0000-0000-0000000098a4', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A4', 'tennis', 400, true),
  ('c0000000-0000-0000-0000-0000000098a5', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A5', 'tennis', 500, true),
  ('c0000000-0000-0000-0000-0000000098a6', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A6', 'tennis', 600, true),
  ('c0000000-0000-0000-0000-0000000098a7', 'a0000000-0000-0000-0000-0000000098a1', 'E2E WG A7', 'tennis', 700, true),
  ('c0000000-0000-0000-0000-0000000098b1', 'b0000000-0000-0000-0000-0000000098b1', 'E2E WG B1', 'tennis', 150, true),
  ('c0000000-0000-0000-0000-0000000098d1', 'a0000000-0000-0000-0000-0000000098d1', 'E2E WG O1', 'tennis', 100, true),
  ('c0000000-0000-0000-0000-0000000098d2', 'a0000000-0000-0000-0000-0000000098d1', 'E2E WG O2', 'tennis', 100, true);
insert into ct select substr(c.name, 8), c.id, c.name from public.courts c where c.name like 'E2E WG %';
insert into fxd select private.local_today('a0000000-0000-0000-0000-0000000098a1');
grant all on all tables in schema pg_temp to anon, authenticated, service_role;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;
update public.platform_pricing set booking_fee = 10;
-- A confirmed booking on A2 at day 4, 10:00 (the occupied slot).
insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status)
values ('CB-WGXXQ2', 'c0000000-0000-0000-0000-0000000098a2', 'Occupant', tstzrange(pg_temp.at(4, 10), pg_temp.at(4, 11)), 200, 'confirmed');

-- ---------------------------------------------------------------------------
-- Function shape and grants
-- ---------------------------------------------------------------------------
select ok(to_regprocedure('public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)') is not null,
  'create_walk_in_group(jsonb, text, text, payment_method, numeric, text) exists');
select is((select coalesce(p.prosecdef, false) from pg_proc p where p.oid = to_regprocedure('public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)')),
  true, 'it is security definer');
select is(coalesce((select 'search_path=""' = any (p.proconfig) from pg_proc p
  where p.oid = to_regprocedure('public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)')), false),
  true, 'its search_path is empty');
select is(case when to_regprocedure('public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)') is null then 'missing'
  else has_function_privilege('anon', 'public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)', 'execute')::text end,
  'false', 'anon cannot execute it');
select is(case when to_regprocedure('public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)') is null then 'missing'
  else has_function_privilege('authenticated', 'public.create_walk_in_group(jsonb,text,text,public.payment_method,numeric,text)', 'execute')::text end,
  'true', 'authenticated can execute it');

-- ---------------------------------------------------------------------------
-- Who may call it, and the order of the first checks
-- ---------------------------------------------------------------------------
insert into snap values ('start', pg_temp.cnt());
set local role anon;
select pg_temp.as_anon();
select is(pg_temp.sqlstate_of($$ select * from public.create_walk_in_group(pg_temp.arr(pg_temp.it('A1', 6, 10), pg_temp.it('A2', 6, 10)), 'Walker') $$),
  '42501', 'anon is refused with a permission error (42501)');
set local role authenticated;
select pg_temp.as_player();
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), pg_temp.it('A2', 6, 10))), 'forbidden', 'a signed-in player with no venue membership gets forbidden');
select pg_temp.as_staff_b();
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), pg_temp.it('A2', 6, 10))), 'forbidden', 'staff of another venue get forbidden for these courts');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('O1', 6, 10), pg_temp.it('O2', 6, 10))), 'forbidden',
  'forbidden comes before walk_ins_off (staff B at the walk-ins-off venue)');
select pg_temp.as_player();
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10))), 'forbidden', 'the staff check comes before the items check (a player with one item)');
select pg_temp.as_staff_a();
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('O1', 6, 10), pg_temp.it('O2', 6, 10))), 'walk_ins_off', 'staff are refused with walk_ins_off while the venue has walk-ins off');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('O1', 6, 10))), 'walk_ins_off', 'walk_ins_off comes before the items check (one item)');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('O1', -3, 10), pg_temp.it('O2', 6, 10))), 'walk_ins_off', 'walk_ins_off comes before the slot checks (a past start)');

-- ---------------------------------------------------------------------------
-- Items
-- ---------------------------------------------------------------------------
select is(pg_temp.wh('{"court_id": "x"}'::jsonb), 'invalid_input', 'items that are not an array: invalid_input');
select is(pg_temp.wh('[]'::jsonb), 'invalid_input', 'an empty array: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10))), 'invalid_input', 'one item: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), '{"court_id": "c0000000-0000-0000-0000-0000000098a2", "start": "2030-01-01T10:00:00+08:00"}'::jsonb)),
  'invalid_input', 'an item without slots: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), '"nonsense"'::jsonb)), 'invalid_input', 'an item that is not an object: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10),
    jsonb_build_object('court_id', 'c0000000-0000-0000-0000-0000000098ff', 'start', pg_temp.at(6, 10), 'slots', 1))),
  'invalid_input', 'an unknown court: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), pg_temp.it('B1', 6, 10))), 'invalid_input', 'a court of another venue in the group: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), pg_temp.it('A2', 6, 10), pg_temp.it('A3', 6, 10), pg_temp.it('A4', 6, 10), pg_temp.it('A5', 6, 10),
    pg_temp.it('A6', 6, 10), pg_temp.it('A7', 6, 10))), 'too_many_courts', 'seven items: too_many_courts');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10), pg_temp.it('A2', 7, 10))), 'invalid_input', 'two items on different operating dates: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 10, 2), pg_temp.it('A1', 6, 11))), 'invalid_input', 'two items overlapping on one court: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 8, 10, 2), pg_temp.it('A2', 8, 10)), 'Walker', null, 'cash', null, null), 'ok'
  , 'a two-slot item beside another court is accepted (control: the refusals above are about the items, not the shape)');

-- ---------------------------------------------------------------------------
-- Slot refusals name the court and write nothing
-- ---------------------------------------------------------------------------
insert into snap values ('before_slots', pg_temp.cnt());
select is(pg_temp.errx($$ select * from public.create_walk_in_group(pg_temp.arr(pg_temp.it('A1', 4, 10), pg_temp.it('A2', 4, 10)), 'Walker') $$, 'A2'),
  'P0001|slot_unavailable|named|detail_ok', 'an occupied slot on A2 fails the whole group, the message starts with the court name and the detail is the court id');
select is(pg_temp.errx($$ select * from public.create_walk_in_group(pg_temp.arr(pg_temp.it('A2', 4, 10), pg_temp.it('A1', 4, 10)), 'Walker') $$, 'A2'),
  'P0001|slot_unavailable|named|detail_ok', 'the same when the occupied court is listed first');
select is(pg_temp.errx($$ select * from public.create_walk_in_group(pg_temp.arr(pg_temp.it('A1', -2, 10), pg_temp.it('A3', -2, 10)), 'Walker') $$, 'A1'),
  'P0001|slot_started|named|detail_ok', 'a start in the past is refused with slot_started, naming the court');
select is(pg_temp.errx(format($f$ select * from public.create_walk_in_group(pg_temp.arr(pg_temp.it('A1', 6, 10), jsonb_build_object('court_id', %L, 'start', %L::timestamptz + interval '30 minutes', 'slots', 1)), 'Walker') $f$,
    pg_temp.cid('A3'), pg_temp.at(6, 10)), 'A3'), 'P0001|not_aligned|named|detail_ok', 'a start off the hour is refused with not_aligned, naming A3');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 4, 10), pg_temp.it('A2', 4, 10)), '   '), 'slot_unavailable', 'the slot check comes before the name check (occupied slot, blank name)');
select is(pg_temp.cnt(), (select v from snap where label = 'before_slots'), 'the refused slot checks wrote no booking, group or payment');

-- ---------------------------------------------------------------------------
-- Name, phone, reference, method, amount (valid items at day 6)
-- ---------------------------------------------------------------------------
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), '   '), 'invalid_input', 'a blank name: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), null), 'invalid_input', 'a null name: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), repeat('n', 101)), 'invalid_input', 'a 101-character name: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), 'Walker', repeat('9', 31)), 'invalid_input', 'a 31-character phone: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), 'Walker', '0917 555 0000', 'cash', null, repeat('r', 101)),
  'invalid_input', 'a 101-character reference: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), 'Walker', '0917 555 0000', null), 'invalid_input', 'a null method: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), 'Walker', '0917 555 0000', 'cash', -1), 'invalid_input', 'a negative amount: invalid_input');
select is(pg_temp.wh(pg_temp.arr(pg_temp.it('A1', 6, 14), pg_temp.it('A2', 6, 14)), 'Walker', '0917 555 0000', 'cash', 1000000.01), 'invalid_input',
  'an amount over 1,000,000: invalid_input');
select is(pg_temp.cnt(), (select v from snap where label = 'before_slots'), 'the refused name, phone, method and amount checks wrote nothing');
-- (the control call above, "a two-slot item beside another court is accepted", wrote one group: it is read back below)

-- ---------------------------------------------------------------------------
-- A group with an amount that does not divide evenly: A3, A1, A2 (100 + 200 + 300) for 100.01, paid by GCash
-- ---------------------------------------------------------------------------
select is(pg_temp.wg('g1', pg_temp.arr(pg_temp.it('A3', 2, 10), pg_temp.it('A1', 2, 10), pg_temp.it('A2', 2, 10)), '  Walker Wendy  ', '0917 555 0000', 'gcash', 100.01, 'GC-123'),
  'done', 'staff record a three-court walk-in');
reset role;
select is((select count(*)::int from wr where label = 'g1'), 3, 'one returned row per booking (3)');
select is((select c.name from wr join public.courts c on c.id = wr.court_id where wr.label = 'g1' and wr.pos = 1), 'E2E WG A1',
  'the lead comes first: the earliest start, ties by court id (A1)');
select is((select count(distinct booking_group_id)::int from wr where label = 'g1' and booking_group_id is not null), 1, 'every returned row carries the same group id');
select is((select count(*)::int from wr where label = 'g1' and reference_code ~ '^CB-[A-HJ-NP-Z2-9]{6}$'), 3, 'every returned row has a reference code');
select results_eq(
  $$ select bg.venue_id::text, (bg.lead_booking_id = (select id from wr where label = 'g1' and pos = 1)) from public.booking_groups bg
     where bg.id = (select booking_group_id from wr where label = 'g1' and pos = 1) $$,
  $$ values ('a0000000-0000-0000-0000-0000000098a1', true) $$,
  'one booking_groups row: the courts'' venue, lead_booking_id is the lead booking');
select results_eq(
  $$ select c.name, bk.status::text, bk.source::text, (bk.created_by = '22222222-2222-2222-2222-222222222222'), bk.user_id is null,
            bk.guest_name, bk.guest_phone, (bk.booking_group_id = wr.booking_group_id), bk.booking_fee::numeric, bk.total_amount::numeric
     from wr join public.bookings bk on bk.id = wr.id join public.courts c on c.id = bk.court_id where wr.label = 'g1' order by c.name $$,
  $$ values ('E2E WG A1', 'confirmed', 'walk_in', true, true, 'Walker Wendy', '09175550000', true, 0::numeric, 100::numeric),
            ('E2E WG A2', 'confirmed', 'walk_in', true, true, 'Walker Wendy', '09175550000', true, 0::numeric, 200::numeric),
            ('E2E WG A3', 'confirmed', 'walk_in', true, true, 'Walker Wendy', '09175550000', true, 0::numeric, 300::numeric) $$,
  'confirmed walk_in bookings: staff as created_by, no user, trimmed name, phone normalized, in the group, fee 0 (fee is 10 online), price per court');
select results_eq(
  $$ select c.name, p.review_status::text, p.method::text, (p.recorded_by = '22222222-2222-2222-2222-222222222222'),
            (p.reviewed_by = '22222222-2222-2222-2222-222222222222'), p.reviewed_at is not null, p.reference_number, p.amount::numeric
     from wr join public.payments p on p.booking_id = wr.id join public.courts c on c.id = wr.court_id where wr.label = 'g1' order by c.name $$,
  $$ values ('E2E WG A1', 'approved', 'gcash', true, true, true, 'GC-123', 16.66::numeric),
            ('E2E WG A2', 'approved', 'gcash', true, true, true, 'GC-123', 33.34::numeric),
            ('E2E WG A3', 'approved', 'gcash', true, true, true, 'GC-123', 50.01::numeric) $$,
  'one approved payment per booking; 100.01 split by price (33.34, 50.01) with the remainder 16.66 on the lead');
select is((select sum(p.amount)::numeric from wr join public.payments p on p.booking_id = wr.id where wr.label = 'g1'), 100.01::numeric, 'the payments add up to exactly the typed amount');
select is((select count(*)::int from public.payments p join wr on wr.id = p.booking_id where wr.label = 'g1'), 3, 'exactly three payments');
select is((select count(*)::int from public.email_outbox o join wr on wr.id = o.booking_id where wr.label = 'g1'), 0, 'no email_outbox row for the group''s bookings');

-- ---------------------------------------------------------------------------
-- Lead is the earliest start, not the smallest court id; amount null = the server prices; phone null
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_staff_a();
select is(pg_temp.wg('g2', pg_temp.arr(pg_temp.it('A4', 3, 12), pg_temp.it('A6', 3, 9)), 'Walker Wendy', null, 'cash', null, null), 'done',
  'staff record a two-court walk-in whose lead starts earlier on the larger court id');
reset role;
select is((select c.name from wr join public.courts c on c.id = wr.court_id where wr.label = 'g2' and wr.pos = 1), 'E2E WG A6', 'the lead is the earliest start (A6 at 09:00), not A4');
select is((select (bg.lead_booking_id = (select id from wr where label = 'g2' and pos = 1)) from public.booking_groups bg
  where bg.id = (select booking_group_id from wr where label = 'g2' and pos = 1)), true, 'lead_booking_id is the earliest-start booking');
select results_eq(
  $$ select c.name, p.amount::numeric, p.method::text, p.reference_number, bk.guest_phone from wr
     join public.bookings bk on bk.id = wr.id join public.payments p on p.booking_id = wr.id join public.courts c on c.id = wr.court_id
     where wr.label = 'g2' order by c.name $$,
  $$ values ('E2E WG A4', 400::numeric, 'cash', null::text, null::text), ('E2E WG A6', 600::numeric, 'cash', null::text, null::text) $$,
  'with no amount typed each payment equals its booking''s price (cash, no reference, no phone)');

-- A two-hour run on one court beside another court: prices 200 + 200
set local role authenticated;
select pg_temp.as_staff_a();
select is(pg_temp.wg('g3', pg_temp.arr(pg_temp.it('A1', 5, 14, 2), pg_temp.it('A2', 5, 14, 1)), 'Walker Wendy', null, 'cash', null, null), 'done',
  'staff record a group with a two-slot run');
reset role;
select results_eq(
  $$ select c.name, bk.total_amount::numeric, p.amount::numeric from wr join public.bookings bk on bk.id = wr.id
     join public.payments p on p.booking_id = wr.id join public.courts c on c.id = wr.court_id where wr.label = 'g3' order by c.name $$,
  $$ values ('E2E WG A1', 200::numeric, 200::numeric), ('E2E WG A2', 200::numeric, 200::numeric) $$,
  'a two-slot run is priced for both hours and paid in full');

-- ---------------------------------------------------------------------------
-- The hour in progress is accepted (walk-in rules); no booking window
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_staff_a();
select is(pg_temp.wg('g4', pg_temp.arr(
    jsonb_build_object('court_id', pg_temp.cid('A5'), 'start', date_trunc('hour', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila', 'slots', 1),
    jsonb_build_object('court_id', pg_temp.cid('A7'), 'start', date_trunc('hour', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila', 'slots', 1)),
  'Walker Wendy', null, 'cash', null, null), 'done', 'a start in the hour in progress is accepted');
select is(pg_temp.wg('g5', pg_temp.arr(pg_temp.it('A5', 90, 10), pg_temp.it('A6', 90, 10)), 'Walker Wendy', null, 'cash', null, null), 'done',
  'a walk-in 90 days ahead is accepted (no booking window)');
reset role;
select is((select count(*)::int from wr join public.bookings bk on bk.id = wr.id where wr.label in ('g4', 'g5') and bk.status = 'confirmed' and bk.source = 'walk_in'), 4,
  'both extra groups are confirmed walk-in bookings');
select is((select count(*)::int from public.booking_groups where venue_id = 'a0000000-0000-0000-0000-0000000098a1'), 6,
  'venue A holds six groups: the control call, g1 to g5 (the refusals added none)');
select is((select count(*)::int from public.email_outbox o join wr on wr.id = o.booking_id), 0, 'no email_outbox row for any walk-in group');

select * from finish();
rollback;
