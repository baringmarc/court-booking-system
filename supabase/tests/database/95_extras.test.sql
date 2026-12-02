-- T37.1: venue extras and booking extras (TASKS M37 / T37.1, SPEC §9 item 37 and §10 2026-12-01). Written from the approved plan, not from the code.
--   * public.venue_extras (RLS: anyone reads the active rows of a visible venue, venue admins read and write all of theirs)
--   * public.booking_extras (RLS: a player reads the rows of their own bookings, venue admins their venue's, anon nothing; no client writes)
--   * bookings.extras_amount; bookings.amount_due (still generated) = total_amount + extras_amount + booking_fee
--   * create_booking(..., p_extras) and create_booking_group(..., p_extras): ONE function of each name, extras checked and priced on the server
--     (per_hour = price x quantity x hours played, per_booking = price x quantity), the lead carries the checkout's extras, stock per hour
--   * get_guest_booking gains extras_amount and extras (and the booking_group jsonb gains both), reschedule_booking re-checks stock,
--     record_paymongo_payment and record_payment_proof use the new amount_due, deleting a used extra is refused (extra_in_use)
-- Fixtures: venue A (active; tennis courts T1..T3 at 100/200/300 an hour, badminton court Bd at 400), venue B (active, another venue's admin,
-- tennis court B1), venue S (suspended, one extra), venue C (no courts: the constraints and the 20-per-venue cap). The booking fee is set to 10
-- (the local one is 0). Every booking made through an RPC uses its own (day, hour, court) cell, so nothing collides; days are the venue-local
-- today plus k (pg_temp.at(k, hour)), so the file holds at any weekday and hour. Asia/Manila is UTC+8: 06:00 local is 22:00 UTC the day before.
-- Everything that touches an object this task adds goes through dynamic SQL or a catching helper, so a missing object fails its own assertion
-- instead of aborting the transaction. Assertions that read state after a role-switched call keep the answer in res and read it as postgres.
begin;
create extension if not exists pgtap with schema extensions;
select plan(110);

-- ---------------------------------------------------------------------------
-- Temp tables
-- ---------------------------------------------------------------------------
create temp table fxd (d date);
create temp table ct (label text primary key, id uuid, name text);
create temp table xt (label text primary key, id uuid);
create temp table gr (label text, pos integer, booking_group_id uuid, id uuid, reference_code text, court_id uuid, guest_token text);
create temp table msgs (label text, hint text, msg text);
create temp table res (label text primary key, v text);
create temp table resj (label text primary key, v jsonb);
create temp table pm (label text, payment_id uuid, outcome text);
create temp table pp (label text, payment_id uuid);
create temp table snap (label text, v text);
grant all on all tables in schema pg_temp to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- First column of the first row as text ('<null>' for null, 'ERR <hint or sqlstate>' on any error).
create function pg_temp.r(p_sql text) returns text language plpgsql as $$
declare v text; h text;
begin
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
create function pg_temp.rec(p_label text, p_sql text) returns void language plpgsql as $$
begin
  insert into res values (p_label, pg_temp.r(p_sql));
end $$;
-- 'ok' or 'sqlstate/hint' for a statement that returns nothing useful.
create function pg_temp.e(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return sqlstate || '/' || case when sqlstate = 'P0001' then coalesce(h, '') else '' end;
end $$;
create function pg_temp.rece(p_label text, p_sql text) returns void language plpgsql as $$
begin
  insert into res values (p_label, pg_temp.e(p_sql));
end $$;
-- 'hint|message' of any error (whatever its sqlstate), 'ok' when the statement works.
create function pg_temp.hm(p_sql text) returns text language plpgsql as $$
declare h text; m text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics h = pg_exception_hint, m = message_text;
  return coalesce(h, '') || '|' || m;
end $$;
create function pg_temp.rech(p_label text, p_sql text) returns void language plpgsql as $$
begin
  insert into res values (p_label, pg_temp.hm(p_sql));
end $$;

create function pg_temp.as_anon() returns void language sql as $$ select set_config('request.jwt.claims', '{"role": "anon"}', true) $$;
create function pg_temp.as_p1() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true) $$;
create function pg_temp.as_p2() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true) $$;
create function pg_temp.as_staff_a() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true) $$;
create function pg_temp.as_staff_b() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "77777777-7777-7777-7777-777777777777", "role": "authenticated"}', true) $$;
create function pg_temp.as_service() returns void language sql as $$ select set_config('request.jwt.claims', '{"role": "service_role"}', true) $$;

-- Venue-local today + k days at hh:mm on the Manila wall clock, as an instant.
create function pg_temp.at(p_k integer, p_hh integer, p_mm integer default 0) returns timestamptz language sql stable as $$
  select (((select d from fxd) + p_k) + make_interval(hours => p_hh, mins => p_mm)) at time zone 'Asia/Manila'
$$;
create function pg_temp.cid(p text) returns uuid language sql stable as $$ select id from ct where label = p $$;
create function pg_temp.xid(p text) returns uuid language sql stable as $$ select id from xt where label = p $$;
create function pg_temp.it(p_court text, p_k integer, p_hh integer, p_slots integer default 1) returns jsonb language sql stable as $$
  select jsonb_build_object('court_id', pg_temp.cid(p_court), 'start', pg_temp.at(p_k, p_hh), 'slots', p_slots)
$$;
-- An extras list from 'paddle:2,balls:1' (labels in xt); '' gives the empty array.
create function pg_temp.xj(p_spec text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('extra_id', pg_temp.xid(split_part(s, ':', 1)), 'quantity', split_part(s, ':', 2)::int)), '[]'::jsonb)
  from unnest(string_to_array(p_spec, ',')) s where s <> ''
$$;

create function pg_temp.nth(p_label text, p_pos integer) returns uuid language sql stable as $$ select id from gr where label = p_label and pos = p_pos $$;
create function pg_temp.ref(p_label text, p_pos integer default 1) returns text language sql stable as $$ select reference_code from gr where label = p_label and pos = p_pos $$;
create function pg_temp.tok(p_label text) returns text language sql stable as $$ select guest_token from gr where label = p_label and pos = 1 $$;

-- create_booking as the current role with p_extras (named notation); the row goes to gr. 'done' or 'ERR <hint>'; the message goes to msgs.
create function pg_temp.cbx(p_label text, p_court text, p_k integer, p_hh integer, p_extras jsonb default null, p_slots integer default 1)
returns text language plpgsql as $$
declare h text; m text; v_guest boolean := auth.uid() is null;
begin
  execute 'insert into gr select $1, 1, null::uuid, r.id, r.reference_code, $2, r.guest_token
           from public.create_booking(p_court_id => $2, p_start => $3, p_slots => $4, p_guest_name => $5, p_guest_email => $6,
             p_guest_phone => case when $6 is not null then ''0917 000 0000'' end, p_extras => $7) r'
    using p_label, pg_temp.cid(p_court), pg_temp.at(p_k, p_hh), p_slots,
          case when v_guest then 'Gina Guest' end, case when v_guest then 'gina@example.com' end, p_extras;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint, m = message_text;
  insert into msgs values (p_label, h, m);
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
-- create_booking_group as the current role with p_extras; the rows go to gr (the lead is pos 1).
create function pg_temp.cgx(p_label text, p_items jsonb, p_extras jsonb default null) returns text language plpgsql as $$
declare h text; m text; v_guest boolean := auth.uid() is null;
begin
  execute 'insert into gr select $1, (row_number() over ())::int, r.booking_group_id, r.id, r.reference_code, r.court_id, r.guest_token
           from public.create_booking_group(p_items => $2, p_guest_name => $3, p_guest_email => $4,
             p_guest_phone => case when $4 is not null then ''0917 000 0000'' end, p_extras => $5) r'
    using p_label, p_items, case when v_guest then 'Gina Guest' end, case when v_guest then 'gina@example.com' end, p_extras;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint, m = message_text;
  insert into msgs values (p_label, h, m);
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;

-- 'total|extras|fee|due;...' of a gr label's bookings by pos; 'ERR <sqlstate>' while a column is missing.
create function pg_temp.dg(p text) returns text language plpgsql as $$
declare v text;
begin
  execute $q$ select coalesce(string_agg(bk.total_amount::numeric(12, 2)::text || '|' || bk.extras_amount::numeric(12, 2)::text || '|'
                    || bk.booking_fee::numeric(12, 2)::text || '|' || bk.amount_due::numeric(12, 2)::text, ';' order by g.pos), '<none>')
              from gr g join public.bookings bk on bk.id = g.id where g.label = $1 $q$ into v using p;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;
-- 'name:quantity:price:unit:amount,...' (by name) of each booking's booking_extras rows, '-' for none, joined by ';' in pos order.
create function pg_temp.bxd(p text) returns text language plpgsql as $$
declare v text;
begin
  execute $q$ select string_agg(coalesce((select string_agg(x.name || ':' || x.quantity || ':' || x.price || ':' || x.price_unit || ':' || x.amount, ',' order by x.name)
                    from public.booking_extras x where x.booking_id = g.id), '-'), ';' order by g.pos)
              from gr g where g.label = $1 $q$ into v using p;
  return coalesce(v, '<none>');
exception when others then
  return 'ERR ' || sqlstate;
end $$;
create function pg_temp.pst(p text) returns text language sql stable as $$
  select coalesce(string_agg(bk.status::text, ',' order by g.pos), '<none>') from gr g join public.bookings bk on bk.id = g.id where g.label = p
$$;
create function pg_temp.amts(p text) returns text language sql stable as $$
  select coalesce(string_agg(x.amount::text, ',' order by x.pos, x.method, x.review_status), '<none>')
  from (select g.pos, pa.method::text as method, pa.review_status::text as review_status, pa.amount
        from gr g join public.payments pa on pa.booking_id = g.id where g.label = p) x
$$;
create function pg_temp.pays(p text) returns text language sql stable as $$
  select coalesce(string_agg(x.method || '/' || x.review_status, ',' order by x.pos, x.method, x.review_status), '<none>')
  from (select g.pos, pa.method::text as method, pa.review_status::text as review_status
        from gr g join public.payments pa on pa.booking_id = g.id where g.label = p) x
$$;

-- A column of get_guest_booking as jsonb ('null' for SQL null, {"_error": ...} on an error); recj keeps it for the current role.
create function pg_temp.gj(p_ref text, p_token text, p_col text) returns jsonb language plpgsql as $$
declare v jsonb; h text;
begin
  execute format('select to_jsonb(g.%I) from public.get_guest_booking($1, $2) g', p_col) into v using p_ref, p_token;
  return coalesce(v, 'null'::jsonb);
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return jsonb_build_object('_error', case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end);
end $$;
create function pg_temp.recj(p_label text, p_gr_label text, p_pos integer, p_col text) returns void language plpgsql as $$
begin
  insert into resj values (p_label, pg_temp.gj(pg_temp.ref(p_gr_label, p_pos), pg_temp.tok(p_gr_label), p_col));
end $$;

-- Marks a gr label's bookings confirmed (as postgres), the way an approved payment would.
create function pg_temp.conf(p text) returns void language sql as $$
  update public.bookings set status = 'confirmed', expires_at = null where id in (select id from gr where label = p)
$$;
-- A venue extra written as postgres; the id goes to xt. 'done' or 'ERR ...'.
create function pg_temp.mx(p_label text, p_venue uuid, p_name text, p_price numeric, p_unit text, p_stock integer, p_sports text,
                           p_active boolean default true) returns text language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  execute 'insert into public.venue_extras (id, venue_id, name, price, price_unit, stock, sports, active, sort_order)
           values ($1, $2, $3, $4, $5, $6, $7::public.sport[], $8, 0)' using v, p_venue, p_name, p_price, p_unit, p_stock, p_sports, p_active;
  insert into xt values (p_label, v);
  return 'done';
exception when others then
  return 'ERR ' || sqlstate || ' ' || sqlerrm;
end $$;
-- An insert into venue C (the constraints venue) for the refusal tests: 'ok' or 'sqlstate/'.
create function pg_temp.ic(p_name text, p_price numeric default 10, p_unit text default 'per_hour', p_stock integer default null,
                           p_sports text default null) returns text language sql as $$
  select pg_temp.e(format($f$ insert into public.venue_extras (venue_id, name, price, price_unit, stock, sports, active, sort_order)
    values ('a0000000-0000-0000-0000-0000000095c2', %L, %L, %L, %L, %L::public.sport[], true, 0) $f$, p_name, p_price, p_unit, p_stock, p_sports))
$$;
-- A stored PayMongo session for a gr label (the lead's booking, and the group id for a group), amount in centavos.
create function pg_temp.pck(p_label text, p_checkout text, p_centavos bigint) returns text language plpgsql as $$
begin
  execute $q$ insert into public.paymongo_checkouts (booking_id, booking_group_id, checkout_id, checkout_url, amount_centavos)
    select g.id, g.booking_group_id, $2, 'https://checkout.paymongo.test/' || $2, $3 from gr g where g.label = $1 and g.pos = 1 $q$
    using p_label, p_checkout, p_centavos;
  return 'done';
exception when others then
  return 'ERR ' || sqlstate;
end $$;
create function pg_temp.pay_online(p_label text, p_checkout text, p_payment text, p_event text, p_centavos bigint,
                                   p_currency text default 'PHP', p_meta uuid default null) returns text language plpgsql as $$
declare h text;
begin
  insert into pm select p_label, r.payment_id, r.outcome
  from public.record_paymongo_payment(p_checkout, p_payment, p_event, p_centavos, p_currency, 'gcash', p_meta) r;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;
create function pg_temp.proof_raw(p_label text, p_booking uuid, p_amount numeric, p_ref text default 'REF-1') returns text language plpgsql as $$
declare h text;
begin
  insert into pp select p_label, r.payment_id
  from public.record_payment_proof(p_booking, p_booking::text || '/proof.png', 'gcash', p_amount, p_ref, null) r;
  return 'done';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || case when sqlstate = 'P0001' then coalesce(nullif(h, ''), sqlstate) else sqlstate end;
end $$;

-- ---------------------------------------------------------------------------
-- Fixtures: users, venues, courts, extras, the booking fee
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'e2e-ex-p1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'e2e-ex-staff-a@example.com'),
  ('33333333-3333-3333-3333-333333333333', 'e2e-ex-p2@example.com'),
  ('77777777-7777-7777-7777-777777777777', 'e2e-ex-staff-b@example.com');
-- T38.2: checkout needs a mobile number; these users book with the one on their profile.
update public.profiles set phone = '0917 000 1111' where phone is null and id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333', '77777777-7777-7777-7777-777777777777');

insert into public.venues (id, slug, status) values
  ('a0000000-0000-0000-0000-0000000095a1', 'e2e-ex-a', 'active'),
  ('b0000000-0000-0000-0000-0000000095b1', 'e2e-ex-b', 'active'),
  ('a0000000-0000-0000-0000-0000000095c1', 'e2e-ex-s', 'suspended'),
  ('a0000000-0000-0000-0000-0000000095c2', 'e2e-ex-c', 'active');
insert into public.venue_members (venue_id, user_id, role) values
  ('a0000000-0000-0000-0000-0000000095a1', '22222222-2222-2222-2222-222222222222', 'staff'),
  ('b0000000-0000-0000-0000-0000000095b1', '77777777-7777-7777-7777-777777777777', 'staff');
insert into public.venue_settings (venue_id, name, timezone, waiver_text) values
  ('a0000000-0000-0000-0000-0000000095a1', 'E2E EX A', 'Asia/Manila', ''),
  ('b0000000-0000-0000-0000-0000000095b1', 'E2E EX B', 'Asia/Manila', ''),
  ('a0000000-0000-0000-0000-0000000095c1', 'E2E EX S', 'Asia/Manila', ''),
  ('a0000000-0000-0000-0000-0000000095c2', 'E2E EX C', 'Asia/Manila', '');
update public.venue_settings set payment_hold_minutes = 45, cancel_cutoff_hours = 1, max_rejections = 2, booking_window_days = 30
  where venue_id = 'a0000000-0000-0000-0000-0000000095a1';
insert into public.operating_hours (venue_id, day_of_week, open_time, close_time)
select v.id, d, time '06:00', time '22:00'
from (values ('a0000000-0000-0000-0000-0000000095a1'::uuid), ('b0000000-0000-0000-0000-0000000095b1'::uuid)) v(id), generate_series(0, 6) d;
insert into public.courts (id, venue_id, name, sport, default_hourly_rate, is_active) values
  ('c0000000-0000-0000-0000-0000000095a1', 'a0000000-0000-0000-0000-0000000095a1', 'E2E EX T1', 'tennis', 100, true),
  ('c0000000-0000-0000-0000-0000000095a2', 'a0000000-0000-0000-0000-0000000095a1', 'E2E EX T2', 'tennis', 200, true),
  ('c0000000-0000-0000-0000-0000000095a3', 'a0000000-0000-0000-0000-0000000095a1', 'E2E EX T3', 'tennis', 300, true),
  ('c0000000-0000-0000-0000-0000000095a4', 'a0000000-0000-0000-0000-0000000095a1', 'E2E EX Bd', 'badminton', 400, true),
  ('c0000000-0000-0000-0000-0000000095b1', 'b0000000-0000-0000-0000-0000000095b1', 'E2E EX B1', 'tennis', 150, true);
insert into ct select substr(c.name, 8), c.id, c.name from public.courts c where c.name like 'E2E EX %';
insert into fxd select private.local_today('a0000000-0000-0000-0000-0000000095a1');
update public.platform_pricing set booking_fee = 10;

-- Venue A: 5 active extras and one inactive. Venue B: one active, one inactive. Venue S (suspended): one active. Venue C: the constraints.
select pg_temp.mx('paddle', 'a0000000-0000-0000-0000-0000000095a1', 'Paddle', 50, 'per_hour', null, null);
select pg_temp.mx('balls', 'a0000000-0000-0000-0000-0000000095a1', 'Balls', 30, 'per_booking', null, null);
select pg_temp.mx('trainer', 'a0000000-0000-0000-0000-0000000095a1', 'Trainer', 300, 'per_hour', 1, '{tennis}');
select pg_temp.mx('shuttle', 'a0000000-0000-0000-0000-0000000095a1', 'Shuttles', 10, 'per_booking', 2, null);
select pg_temp.mx('racket', 'a0000000-0000-0000-0000-0000000095a1', 'Racket', 20, 'per_hour', null, '{badminton}');
select pg_temp.mx('off', 'a0000000-0000-0000-0000-0000000095a1', 'Old gear', 5, 'per_booking', null, null, false);
select pg_temp.mx('bx', 'b0000000-0000-0000-0000-0000000095b1', 'Bee extra', 5, 'per_booking', null, null);
select pg_temp.mx('bxoff', 'b0000000-0000-0000-0000-0000000095b1', 'Bee old', 5, 'per_booking', null, null, false);
select pg_temp.mx('sx', 'a0000000-0000-0000-0000-0000000095c1', 'Suspended extra', 5, 'per_booking', null, null);
select pg_temp.mx('alpha', 'a0000000-0000-0000-0000-0000000095c2', 'Alpha', 5, 'per_booking', null, null);
grant all on all tables in schema pg_temp to anon, authenticated, service_role;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Schema, signatures
-- ---------------------------------------------------------------------------
select ok(to_regclass('public.venue_extras') is not null, 'venue_extras exists');
select ok(to_regclass('public.booking_extras') is not null, 'booking_extras exists');
select is(pg_temp.r($$ select relrowsecurity::text from pg_class where oid = to_regclass('public.venue_extras') $$), 'true', 'RLS is enabled on venue_extras');
select is(pg_temp.r($$ select relrowsecurity::text from pg_class where oid = to_regclass('public.booking_extras') $$), 'true', 'RLS is enabled on booking_extras');
select is((select data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '-') from information_schema.columns
  where table_schema = 'public' and table_name = 'bookings' and column_name = 'extras_amount'), 'numeric NO 0',
  'bookings.extras_amount is numeric, not null, default 0');
select is((select data_type || ' ' || is_generated from information_schema.columns
  where table_schema = 'public' and table_name = 'bookings' and column_name = 'amount_due'), 'numeric ALWAYS',
  'bookings.amount_due is still a generated numeric column');
select is(pg_temp.r($$ select count(*)::text from pg_proc where pronamespace = 'public'::regnamespace and proname = 'create_booking' $$), '1',
  'exactly one create_booking exists (no overload: PostgREST PGRST203)');
select is(pg_temp.r($$ select count(*)::text from pg_proc where pronamespace = 'public'::regnamespace and proname = 'create_booking_group' $$), '1',
  'exactly one create_booking_group exists (no overload)');
select is(pg_temp.r($$ select concat_ws(',',
    has_function_privilege('anon', 'public.create_booking(uuid, timestamp with time zone, integer, text, text, text, boolean, text, jsonb)', 'execute')::text,
    has_function_privilege('authenticated', 'public.create_booking(uuid, timestamp with time zone, integer, text, text, text, boolean, text, jsonb)', 'execute')::text) $$),
  'true,true', 'create_booking(..., p_extras jsonb) is executable by anon and authenticated');
select is(pg_temp.r($$ select concat_ws(',',
    has_function_privilege('anon', 'public.create_booking_group(jsonb, text, text, text, boolean, jsonb)', 'execute')::text,
    has_function_privilege('authenticated', 'public.create_booking_group(jsonb, text, text, text, boolean, jsonb)', 'execute')::text) $$),
  'true,true', 'create_booking_group(..., p_extras jsonb) is executable by anon and authenticated');
select ok(coalesce(pg_temp.r($$ select pg_get_function_result('public.get_guest_booking(text, text)'::regprocedure) $$)
    like '%booking_group jsonb, extras_amount numeric, extras jsonb)', false),
  'get_guest_booking ends with booking_group, extras_amount numeric, extras jsonb');
select is(pg_temp.r($$ select has_table_privilege('anon', 'public.venue_extras', 'insert,update,delete')::text $$), 'false',
  'anon has no write privilege on venue_extras');

-- ---------------------------------------------------------------------------
-- Constraints (venue C; as postgres)
-- ---------------------------------------------------------------------------
select is(pg_temp.ic('ALPHA'), '23505/', 'a venue cannot have two extras whose names differ only by case (23505)');
select is(pg_temp.ic('Paddle'), 'ok', 'another venue may reuse a name (unique per venue)');
select is(pg_temp.ic('   '), '23514/', 'a blank name is refused (check)');
select is(pg_temp.ic(repeat('x', 41)), '23514/', 'a name over 40 characters is refused (check)');
select is(pg_temp.ic('Neg price', -1), '23514/', 'a negative price is refused (check)');
select is(pg_temp.ic('Bad unit', 10, 'per_day'), '23514/', 'price_unit other than per_hour / per_booking is refused (check)');
select is(pg_temp.ic('Stock zero', 10, 'per_hour', 0), '23514/', 'stock 0 is refused (check): stock is null or 1..999');
select is(pg_temp.ic('Stock big', 10, 'per_hour', 1000), '23514/', 'stock 1000 is refused (check)');
select is(pg_temp.ic('No sports', 10, 'per_hour', null, '{}'), '23514/', 'an empty sports list is refused (null means every sport)');
select is(pg_temp.ic(repeat('y', 40), 0, 'per_booking', 999, '{tennis,badminton}'), 'ok',
  'the boundaries work: a 40-character name, price 0, stock 999, two sports');
select is(pg_temp.e($$ insert into public.venue_extras (venue_id, name, price, price_unit, sort_order)
    select 'a0000000-0000-0000-0000-0000000095c2', 'Cap ' || g, 1, 'per_booking', 0 from generate_series(1, 17) g $$), 'ok',
  'filling venue C up to 20 extras works');
select is(pg_temp.r($$ select count(*)::text from public.venue_extras where venue_id = 'a0000000-0000-0000-0000-0000000095c2' $$), '20',
  'venue C now has exactly 20 extras');
select ok(pg_temp.ic('Number 21') <> 'ok' and pg_temp.r($$ select count(*)::text from public.venue_extras where venue_id = 'a0000000-0000-0000-0000-0000000095c2' $$) = '20',
  'the 21st extra of a venue is refused (and the venue still has 20)');

-- ---------------------------------------------------------------------------
-- RLS on venue_extras
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('anon_a', $$ select count(*)::text || '/' || (count(*) filter (where active))::text from public.venue_extras
  where venue_id = 'a0000000-0000-0000-0000-0000000095a1' $$);
select pg_temp.rec('anon_s', $$ select count(*)::text from public.venue_extras where venue_id = 'a0000000-0000-0000-0000-0000000095c1' $$);
select pg_temp.rece('anon_ins', $$ insert into public.venue_extras (venue_id, name, price, price_unit, sort_order)
  values ('a0000000-0000-0000-0000-0000000095a1', 'Anon extra', 1, 'per_booking', 0) $$);
reset role;
select is((select v from res where label = 'anon_a'), '5/5', 'anon reads the 5 active extras of venue A and not its inactive one');
select is((select v from res where label = 'anon_s'), '0', 'anon reads nothing of a suspended (not visible) venue');
select is((select v from res where label = 'anon_ins'), '42501/', 'anon cannot insert a venue extra');

set local role authenticated;
select pg_temp.as_p1();
select pg_temp.rec('p1_a', $$ select count(*)::text || '/' || (count(*) filter (where active))::text from public.venue_extras
  where venue_id = 'a0000000-0000-0000-0000-0000000095a1' $$);
select pg_temp.rece('p1_ins', $$ insert into public.venue_extras (venue_id, name, price, price_unit, sort_order)
  values ('a0000000-0000-0000-0000-0000000095a1', 'Player extra', 1, 'per_booking', 0) $$);
select pg_temp.rec('p1_upd', format($f$ with u as (update public.venue_extras set price = 1 where id = %L returning 1) select count(*)::text from u $f$, pg_temp.xid('paddle')));
reset role;
select is((select v from res where label = 'p1_a'), '5/5', 'a signed-in player reads only the 5 active extras of venue A');
select is((select v from res where label = 'p1_ins'), '42501/', 'a player cannot insert a venue extra');
select is((select v from res where label = 'p1_upd'), '0', 'a player updates 0 venue extras');

set local role authenticated;
select pg_temp.as_staff_a();
select pg_temp.rec('sa_own', $$ select count(*)::text from public.venue_extras where venue_id = 'a0000000-0000-0000-0000-0000000095a1' $$);
select pg_temp.rec('sa_other_off', $$ select count(*)::text from public.venue_extras where venue_id = 'b0000000-0000-0000-0000-0000000095b1' and not active $$);
select pg_temp.rece('sa_ins', $$ insert into public.venue_extras (venue_id, name, price, price_unit, sort_order)
  values ('a0000000-0000-0000-0000-0000000095a1', 'Towel', 5, 'per_booking', 0) $$);
select pg_temp.rec('sa_upd', $$ with u as (update public.venue_extras set price = 6 where venue_id = 'a0000000-0000-0000-0000-0000000095a1' and name = 'Towel' returning 1) select count(*)::text from u $$);
select pg_temp.rec('sa_del', $$ with d as (delete from public.venue_extras where venue_id = 'a0000000-0000-0000-0000-0000000095a1' and name = 'Towel' returning 1) select count(*)::text from d $$);
reset role;
select is((select v from res where label = 'sa_own'), '6', 'a venue admin reads all 6 extras of their venue, the inactive one too');
select is((select v from res where label = 'sa_other_off'), '0', 'a venue admin does not read another venue''s inactive extras');
select is((select v from res where label = 'sa_ins'), 'ok', 'a venue admin inserts an extra directly (RLS, no RPC)');
select is((select v from res where label = 'sa_upd'), '1', 'a venue admin updates their extra');
select is((select v from res where label = 'sa_del'), '1', 'a venue admin deletes an unused extra');

set local role authenticated;
select pg_temp.as_staff_b();
select pg_temp.rec('sb_off', $$ select count(*)::text from public.venue_extras where venue_id = 'a0000000-0000-0000-0000-0000000095a1' and not active $$);
select pg_temp.rece('sb_ins', $$ insert into public.venue_extras (venue_id, name, price, price_unit, sort_order)
  values ('a0000000-0000-0000-0000-0000000095a1', 'Other venue extra', 1, 'per_booking', 0) $$);
select pg_temp.rec('sb_upd', format($f$ with u as (update public.venue_extras set price = 1 where id = %L returning 1) select count(*)::text from u $f$, pg_temp.xid('paddle')));
select pg_temp.rec('sb_del', format($f$ with d as (delete from public.venue_extras where id = %L returning 1) select count(*)::text from d $f$, pg_temp.xid('off')));
reset role;
select is((select v from res where label = 'sb_off'), '0', 'another venue''s admin does not read venue A''s inactive extras');
select is((select v from res where label = 'sb_ins'), '42501/', 'another venue''s admin cannot insert an extra into venue A');
select is((select v from res where label = 'sb_upd'), '0', 'another venue''s admin updates 0 of venue A''s extras');
select is((select v from res where label = 'sb_del'), '0', 'another venue''s admin deletes 0 of venue A''s extras');

-- ---------------------------------------------------------------------------
-- Pricing: single bookings (anon guest)
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select pg_temp.cbx('pr1', 'T1', 1, 10, pg_temp.xj('paddle:2'), 2);
select pg_temp.cbx('pr2', 'T1', 1, 14, pg_temp.xj('balls:3'), 2);
select pg_temp.cbx('pr3', 'T2', 1, 10, pg_temp.xj('balls:1,paddle:1'));
select pg_temp.cbx('pr4', 'T2', 1, 12);
select pg_temp.cbx('pr5', 'T2', 1, 14, '[]'::jsonb);
select pg_temp.cbx('pq20', 'T3', 4, 12, pg_temp.xj('paddle:20'));
reset role;
select is(pg_temp.dg('pr1') || ' ' || pg_temp.bxd('pr1'), '200.00|200.00|10.00|410.00 Paddle:2:50.00:per_hour:200.00',
  'per_hour: 50 x 2 x 2 hours played = 200 on top of the 200 court price and the 10 fee; one booking_extras row holds the copies');
select pg_temp.rece('x_p99', format($f$ update public.venue_extras set price = 99 where id = %L $f$, pg_temp.xid('paddle')));
select is(pg_temp.dg('pr1') || ' ' || pg_temp.bxd('pr1'), '200.00|200.00|10.00|410.00 Paddle:2:50.00:per_hour:200.00',
  'a later price change leaves the booked extras and amounts alone (copies)');
select pg_temp.rece('x_p50', format($f$ update public.venue_extras set price = 50 where id = %L $f$, pg_temp.xid('paddle')));
select is(pg_temp.dg('pr2') || ' ' || pg_temp.bxd('pr2'), '200.00|90.00|10.00|300.00 Balls:3:30.00:per_booking:90.00',
  'per_booking: 30 x 3 = 90 whatever the hours; amount_due = court price + extras + fee');
select is(pg_temp.dg('pr3') || ' ' || pg_temp.bxd('pr3'),
  '200.00|80.00|10.00|290.00 Balls:1:30.00:per_booking:30.00,Paddle:1:50.00:per_hour:50.00',
  'two extras on one booking: 30 + 50 = 80, one row each');
select is(pg_temp.dg('pr4') || ' ' || pg_temp.bxd('pr4'), '200.00|0.00|10.00|210.00 -', 'no extras (null): extras_amount 0, no rows, amount_due as before');
select is(pg_temp.dg('pr5') || ' ' || pg_temp.bxd('pr5'), '200.00|0.00|10.00|210.00 -', 'an empty extras array behaves exactly like none');
select is(pg_temp.dg('pq20') || ' ' || pg_temp.bxd('pq20'), '300.00|1000.00|10.00|1310.00 Paddle:20:50.00:per_hour:1000.00',
  'quantity 20 is allowed: 50 x 20 x 1 hour = 1000');

-- ---------------------------------------------------------------------------
-- Pricing: groups (one extras list per checkout, the lead carries the fee and every extra)
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
-- g1: T1 3-5 PM + T2 3-4 PM = 2 hours played (overlapping hour counted once). g2: T1 3-4 PM + T2 6-7 PM = 2 hours.
select pg_temp.cgx('g1', jsonb_build_array(pg_temp.it('T1', 2, 15, 2), pg_temp.it('T2', 2, 15, 1)), pg_temp.xj('paddle:1'));
select pg_temp.cgx('g2', jsonb_build_array(pg_temp.it('T1', 3, 15, 1), pg_temp.it('T2', 3, 18, 1)), pg_temp.xj('paddle:2'));
-- g3: two courts at the same hour, a per_booking and a per_hour extra. g0: no extras. g4: a tennis + a badminton court, a badminton-only extra.
select pg_temp.cgx('g3', jsonb_build_array(pg_temp.it('T1', 3, 10, 1), pg_temp.it('T2', 3, 10, 1)), pg_temp.xj('balls:2,paddle:1'));
select pg_temp.cgx('g0', jsonb_build_array(pg_temp.it('T1', 3, 20, 1), pg_temp.it('T2', 3, 20, 1)));
select pg_temp.cgx('g4', jsonb_build_array(pg_temp.it('T1', 4, 10, 1), pg_temp.it('Bd', 4, 10, 1)), pg_temp.xj('racket:1'));
reset role;
select is(pg_temp.dg('g1') || ' ' || pg_temp.bxd('g1'), '200.00|100.00|10.00|310.00;200.00|0.00|0.00|200.00 Paddle:1:50.00:per_hour:100.00;-',
  'group 3-5 PM + 3-4 PM charges 2 hours: the lead carries the fee and the extras, the other booking has extras_amount 0 and no rows');
select is(pg_temp.dg('g2') || ' ' || pg_temp.bxd('g2'), '100.00|200.00|10.00|310.00;200.00|0.00|0.00|200.00 Paddle:2:50.00:per_hour:200.00;-',
  'group 3-4 PM + 6-7 PM charges 2 hours: 50 x 2 x 2 = 200 on the lead');
select is(pg_temp.dg('g3') || ' ' || pg_temp.bxd('g3'),
  '100.00|110.00|10.00|220.00;200.00|0.00|0.00|200.00 Balls:2:30.00:per_booking:60.00,Paddle:1:50.00:per_hour:50.00;-',
  'group, same hour on two courts: per_booking 60 once + per_hour 50 x 1 x 1 hour = 110, all on the lead');
select is(pg_temp.dg('g0') || ' ' || pg_temp.bxd('g0'), '100.00|0.00|10.00|110.00;200.00|0.00|0.00|200.00 -;-',
  'a group without extras behaves as before: the fee on the lead only, no extras rows');
select is(pg_temp.dg('g4') || ' ' || pg_temp.bxd('g4'), '100.00|20.00|10.00|130.00;400.00|0.00|0.00|400.00 Racket:1:20.00:per_hour:20.00;-',
  'an extra offered for the sport of only one court of the checkout is accepted and priced for the hours played');

-- ---------------------------------------------------------------------------
-- Refusals (all invalid_input); nothing is booked
-- ---------------------------------------------------------------------------
insert into snap select 'before_refusals', count(*)::text from public.bookings;
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('rf_unknown', format($f$ select pg_temp.cbx('rf_unknown', 'T2', 4, 6, jsonb_build_array(jsonb_build_object('extra_id', %L::uuid, 'quantity', 1))) $f$, gen_random_uuid()));
select pg_temp.rec('rf_other', $$ select pg_temp.cbx('rf_other', 'T2', 4, 7, pg_temp.xj('bx:1')) $$);
select pg_temp.rec('rf_off', $$ select pg_temp.cbx('rf_off', 'T2', 4, 8, pg_temp.xj('off:1')) $$);
select pg_temp.rec('rf_sport', $$ select pg_temp.cbx('rf_sport', 'Bd', 4, 14, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('rf_sport2', $$ select pg_temp.cbx('rf_sport2', 'T2', 4, 9, pg_temp.xj('racket:1')) $$);
select pg_temp.rec('rf_q0', $$ select pg_temp.cbx('rf_q0', 'T2', 4, 10, pg_temp.xj('paddle:0')) $$);
select pg_temp.rec('rf_q21', $$ select pg_temp.cbx('rf_q21', 'T2', 4, 11, pg_temp.xj('paddle:21')) $$);
select pg_temp.rec('rf_dup', $$ select pg_temp.cbx('rf_dup', 'T2', 4, 12, pg_temp.xj('paddle:1,paddle:2')) $$);
select pg_temp.rec('rf_obj', format($f$ select pg_temp.cbx('rf_obj', 'T2', 4, 13, jsonb_build_object('extra_id', %L::uuid, 'quantity', 1)) $f$, pg_temp.xid('paddle')));
select pg_temp.rec('rf_gbad', $$ select pg_temp.cgx('rf_gbad', jsonb_build_array(pg_temp.it('T1', 4, 16, 1), pg_temp.it('T2', 4, 16, 1)), pg_temp.xj('off:1')) $$);
select pg_temp.rec('rf_gdup', $$ select pg_temp.cgx('rf_gdup', jsonb_build_array(pg_temp.it('T1', 4, 18, 1), pg_temp.it('T2', 4, 18, 1)), pg_temp.xj('paddle:1,paddle:1')) $$);
reset role;
select is((select v from res where label = 'rf_unknown'), 'ERR invalid_input', 'an unknown extra id is refused: invalid_input');
select is((select v from res where label = 'rf_other'), 'ERR invalid_input', 'another venue''s extra is refused: invalid_input');
select is((select v from res where label = 'rf_off'), 'ERR invalid_input', 'an inactive extra is refused: invalid_input');
select is((select v from res where label = 'rf_sport'), 'ERR invalid_input', 'a tennis-only extra on a badminton court is refused: invalid_input');
select is((select v from res where label = 'rf_sport2'), 'ERR invalid_input', 'a badminton-only extra on a tennis court is refused: invalid_input');
select is((select v from res where label = 'rf_q0'), 'ERR invalid_input', 'quantity 0 is refused: invalid_input');
select is((select v from res where label = 'rf_q21'), 'ERR invalid_input', 'quantity 21 is refused: invalid_input');
select is((select v from res where label = 'rf_dup'), 'ERR invalid_input', 'the same extra twice in one list is refused: invalid_input');
select is((select v from res where label = 'rf_obj'), 'ERR invalid_input', 'a p_extras that is not an array is refused: invalid_input');
select is((select v from res where label = 'rf_gbad'), 'ERR invalid_input', 'a group with an inactive extra is refused: invalid_input');
select is((select v from res where label = 'rf_gdup'), 'ERR invalid_input', 'a group with the same extra twice is refused: invalid_input');
select ok((select count(*)::text from public.bookings) = (select v from snap where label = 'before_refusals')
  and (select count(*) from res where label like 'rf\_%' and v = 'ERR invalid_input') = 11, 'all 11 refused calls book nothing');

-- ---------------------------------------------------------------------------
-- Stock (trainer: stock 1, tennis, per_hour; shuttles: stock 2, per_booking)
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('s1', $$ select pg_temp.cbx('s1', 'T1', 5, 10, pg_temp.xj('trainer:1'), 2) $$);
select pg_temp.rec('s2', $$ select pg_temp.cbx('s2', 'T2', 5, 11, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('s3', $$ select pg_temp.cbx('s3', 'T2', 5, 12, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('sh1', $$ select pg_temp.cbx('sh1', 'T1', 5, 14, pg_temp.xj('shuttle:2')) $$);
select pg_temp.rec('sh2', $$ select pg_temp.cbx('sh2', 'T2', 5, 14, pg_temp.xj('shuttle:1')) $$);
select pg_temp.rec('sh3', $$ select pg_temp.cbx('sh3', 'T3', 5, 16, pg_temp.xj('shuttle:3')) $$);
select pg_temp.rec('sp1', $$ select pg_temp.cbx('sp1', 'T1', 6, 10, pg_temp.xj('shuttle:1')) $$);
select pg_temp.rec('sp2', $$ select pg_temp.cbx('sp2', 'T2', 6, 10, pg_temp.xj('shuttle:1')) $$);
select pg_temp.rec('sp3', $$ select pg_temp.cbx('sp3', 'T3', 6, 10, pg_temp.xj('shuttle:1')) $$);
-- A group of two courts at one hour with shuttles x2 counts 2, not 4.
select pg_temp.rec('gq', $$ select pg_temp.cgx('gq', jsonb_build_array(pg_temp.it('T1', 6, 16, 1), pg_temp.it('T2', 6, 16, 1)), pg_temp.xj('shuttle:2')) $$);
select pg_temp.rec('gq2', $$ select pg_temp.cbx('gq2', 'T3', 6, 16, pg_temp.xj('shuttle:1')) $$);
-- Hold that lapses, confirmed carrier, staff cancel of a single carrier.
select pg_temp.rec('h1', $$ select pg_temp.cbx('h1', 'T1', 7, 10, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('cf1', $$ select pg_temp.cbx('cf1', 'T1', 7, 12, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('cs1', $$ select pg_temp.cbx('cs1', 'T1', 7, 14, pg_temp.xj('trainer:1')) $$);
reset role;
select is((select v from res where label = 's1'), 'done', 'stock: the first checkout takes the only trainer for 10-12');
select is((select v from res where label = 's2'), 'ERR extra_unavailable', 'stock: a second checkout overlapping at 11 is refused: extra_unavailable');
select ok((select msg from msgs where label = 's2') ilike '%Trainer%', 'the extra_unavailable message names the extra');
select is((select v from res where label = 's3'), 'done', 'stock: a checkout at 12-13, right after 10-12, does not overlap and is allowed');
select is((select v from res where label = 'sh1') || ' ' || (select v from res where label = 'sh2'), 'done ERR extra_unavailable',
  'stock 2: quantity 2 taken, one more at the same hour is refused');
select is((select v from res where label = 'sh3'), 'ERR extra_unavailable', 'a quantity over the stock on its own is refused');
select is((select v from res where label = 'sp1') || ' ' || (select v from res where label = 'sp2') || ' ' || (select v from res where label = 'sp3'),
  'done done ERR extra_unavailable', 'stock 2: 1 + 1 fit, a third at the same hour is refused (quantities are added up)');
select is((select v from res where label = 'gq') || ' ' || (select v from res where label = 'gq2'), 'done ERR extra_unavailable',
  'a group''s extras count once per hour, not once per court: shuttles x2 on two courts fit stock 2, and nothing is left for another checkout');

-- The hold of h1 lapses; cf1 and cs1 are paid.
select pg_temp.rece('x_h1', format($f$ update public.bookings set expires_at = now() - interval '1 minute' where id = %L $f$, pg_temp.nth('h1', 1)));
select pg_temp.conf('cf1');
select pg_temp.conf('cs1');
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('h2', $$ select pg_temp.cbx('h2', 'T2', 7, 10, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('cf2', $$ select pg_temp.cbx('cf2', 'T2', 7, 12, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('cs2', $$ select pg_temp.cbx('cs2', 'T2', 7, 14, pg_temp.xj('trainer:1')) $$);
reset role;
select is((select v from res where label = 'h2'), 'done', 'an expired hold frees its extras as it frees its slot');
select is((select v from res where label = 'cf2'), 'ERR extra_unavailable', 'a confirmed booking keeps its extras in use');
select is((select v from res where label = 'cs2'), 'ERR extra_unavailable', 'before the cancel, the paid carrier still holds the trainer');

-- Staff cancel of the single carrier frees its extras.
set local role authenticated;
select pg_temp.as_staff_a();
select pg_temp.rec('cs_cancel', format($f$ select public.cancel_booking(p_booking_id => %L, p_reason => 'Rain')::text $f$, pg_temp.nth('cs1', 1)));
reset role;
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('cs3', $$ select pg_temp.cbx('cs3', 'T2', 7, 14, pg_temp.xj('trainer:1')) $$);
reset role;
select is((select v from res where label = 'cs_cancel') || ' ' || (select v from res where label = 'cs3'), 'cancelled done',
  'a staff cancel of the carrier frees its extras: the same trainer can be booked again');

-- A group: staff cancel of the lead frees all of it (gy); staff cancel of a non-lead court frees only that court's hours (gz).
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('gy', $$ select pg_temp.cgx('gy', jsonb_build_array(pg_temp.it('T1', 8, 10, 1), pg_temp.it('T2', 8, 11, 1)), pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('gz', $$ select pg_temp.cgx('gz', jsonb_build_array(pg_temp.it('T1', 9, 10, 1), pg_temp.it('T2', 9, 11, 1)), pg_temp.xj('trainer:1')) $$);
reset role;
select pg_temp.conf('gy');
select pg_temp.conf('gz');
set local role authenticated;
select pg_temp.as_staff_a();
select pg_temp.rec('gy_cancel', format($f$ select public.cancel_booking(p_booking_id => %L, p_reason => 'Rain')::text $f$, pg_temp.nth('gy', 1)));
select pg_temp.rec('gz_cancel', format($f$ select public.cancel_booking(p_booking_id => %L, p_reason => 'Rain')::text $f$, pg_temp.nth('gz', 2)));
reset role;
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('gy2', $$ select pg_temp.cbx('gy2', 'T3', 8, 11, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('gy3', $$ select pg_temp.cbx('gy3', 'T3', 8, 10, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('gz2', $$ select pg_temp.cbx('gz2', 'T3', 9, 11, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('gz3', $$ select pg_temp.cbx('gz3', 'T3', 9, 10, pg_temp.xj('trainer:1')) $$);
reset role;
select is((select v from res where label = 'gy') || ' ' || (select v from res where label = 'gz'), 'done done', 'groups with the trainer at two different hours are created');
select is((select v from res where label = 'gy_cancel') || ' ' || (select v from res where label = 'gy2') || ' ' || (select v from res where label = 'gy3'),
  'cancelled done done', 'a staff cancel of the group''s lead frees all of the extras, the other court''s hour too');
select is((select v from res where label = 'gz_cancel') || ' ' || (select v from res where label = 'gz2'), 'cancelled done',
  'a staff cancel of a non-lead court frees that court''s hour (11)');
select is((select v from res where label = 'gz3'), 'ERR extra_unavailable',
  'and the lead''s hour (10) stays in use: hours played = the hours of the active bookings');

-- ---------------------------------------------------------------------------
-- reschedule_booking re-checks stock on a whole move
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('rx', $$ select pg_temp.cbx('rx', 'T1', 10, 10, pg_temp.xj('trainer:1')) $$);
select pg_temp.rec('ry', $$ select pg_temp.cbx('ry', 'T2', 10, 14, pg_temp.xj('trainer:1')) $$);
reset role;
select pg_temp.conf('rx');
select pg_temp.conf('ry');
set local role authenticated;
select pg_temp.as_staff_a();
select pg_temp.rec('rs_taken', format($f$ select change_id::text from public.reschedule_booking(%L, %L::timestamptz, %L, %L::timestamptz, 'Rain') $f$,
  pg_temp.nth('ry', 1), pg_temp.at(10, 14), pg_temp.cid('T3'), pg_temp.at(10, 10)));
select pg_temp.rec('rs_free', format($f$ select change_id::text from public.reschedule_booking(%L, %L::timestamptz, %L, %L::timestamptz, 'Rain') $f$,
  pg_temp.nth('ry', 1), pg_temp.at(10, 14), pg_temp.cid('T3'), pg_temp.at(10, 16)));
reset role;
select is((select v from res where label = 'rx'), 'done', 'reschedule fixtures: the carrier of the trainer at 10 is created');
select is((select v from res where label = 'rs_taken'), 'ERR extra_unavailable',
  'a whole move into hours where another checkout holds the extra''s stock is refused: extra_unavailable');
select ok((select v from res where label = 'rs_free') ~ '^[0-9a-f-]{36}$', 'a whole move into free hours succeeds and returns the change id');

-- ---------------------------------------------------------------------------
-- booking_extras RLS and extra_in_use
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_p1();
select pg_temp.rec('q1', $$ select pg_temp.cbx('q1', 'T1', 11, 10, pg_temp.xj('paddle:1')) $$);
select pg_temp.as_p2();
select pg_temp.rec('q2', $$ select pg_temp.cbx('q2', 'T2', 11, 10, pg_temp.xj('balls:1')) $$);
reset role;
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('qb', $$ select pg_temp.cbx('qb', 'B1', 11, 10, pg_temp.xj('bx:1')) $$);
reset role;
select is((select v from res where label = 'q1') || ' ' || (select v from res where label = 'q2') || ' ' || (select v from res where label = 'qb'),
  'done done done', 'RLS fixtures: a booking with extras for player 1, player 2 and a venue B guest');

set local role authenticated;
select pg_temp.as_p1();
select pg_temp.rec('be_p1', $$ select string_agg(name, ',') from public.booking_extras $$);
select pg_temp.rece('be_p1_ins', format($f$ insert into public.booking_extras (venue_id, booking_id, extra_id, name, price, price_unit, quantity, amount)
  values ('a0000000-0000-0000-0000-0000000095a1', %L, %L, 'Paddle', 1, 'per_booking', 1, 1) $f$, pg_temp.nth('q1', 1), pg_temp.xid('paddle')));
select pg_temp.rec('be_p1_upd', $$ with u as (update public.booking_extras set quantity = 2 returning 1) select count(*)::text from u $$);
select pg_temp.as_p2();
select pg_temp.rec('be_p2', $$ select string_agg(name, ',') from public.booking_extras $$);
select pg_temp.as_staff_a();
select pg_temp.rec('be_sa', $$ select count(*)::text from public.booking_extras $$);
select pg_temp.rec('be_sa_b', $$ select count(*)::text from public.booking_extras where venue_id = 'b0000000-0000-0000-0000-0000000095b1' $$);
select pg_temp.rece('be_sa_ins', format($f$ insert into public.booking_extras (venue_id, booking_id, extra_id, name, price, price_unit, quantity, amount)
  values ('a0000000-0000-0000-0000-0000000095a1', %L, %L, 'Paddle', 1, 'per_booking', 1, 1) $f$, pg_temp.nth('q1', 1), pg_temp.xid('paddle')));
select pg_temp.rec('be_sa_del', $$ with d as (delete from public.booking_extras returning 1) select count(*)::text from d $$);
select pg_temp.as_staff_b();
select pg_temp.rec('be_sb', $$ select string_agg(name, ',') from public.booking_extras $$);
reset role;
set local role anon;
select pg_temp.as_anon();
select pg_temp.rec('be_anon', $$ select count(*)::text from public.booking_extras $$);
reset role;
select is((select v from res where label = 'be_p1'), 'Paddle', 'a player reads only the extras of their own bookings');
select is((select v from res where label = 'be_p2'), 'Balls', 'another player reads only their own extras');
select ok((select v from res where label = 'be_anon') in ('0', 'ERR 42501'), 'anon reads no booking_extras');
select ok((select v from res where label = 'be_sa') = pg_temp.r($$ select count(*)::text from public.booking_extras where venue_id = 'a0000000-0000-0000-0000-0000000095a1' $$)
  and (select v from res where label = 'be_sa') ~ '^[1-9][0-9]*$', 'a venue admin reads all the booking_extras of their venue');
select is((select v from res where label = 'be_sa_b'), '0', 'a venue admin reads none of another venue''s booking_extras');
select is((select v from res where label = 'be_sb'), 'Bee extra', 'the other venue''s admin reads only their own venue''s booking_extras');
select is((select v from res where label = 'be_p1_ins'), '42501/', 'a player cannot insert booking_extras');
select is((select v from res where label = 'be_sa_ins'), '42501/', 'a venue admin cannot insert booking_extras either (only the booking RPCs write)');
select ok((select v from res where label = 'be_p1_upd') in ('0', 'ERR 42501'), 'a player cannot update booking_extras');
select ok((select v from res where label = 'be_sa_del') in ('0', 'ERR 42501'), 'a venue admin cannot delete booking_extras');

set local role authenticated;
select pg_temp.as_staff_a();
select pg_temp.rech('in_use', format($f$ delete from public.venue_extras where id = %L $f$, pg_temp.xid('paddle')));
reset role;
select is((select v from res where label = 'in_use'), 'extra_in_use|Turn it off instead.', 'deleting an extra a booking used is refused: hint extra_in_use, "Turn it off instead."');
select is(pg_temp.r(format($f$ select count(*)::text from public.venue_extras where id = %L $f$, pg_temp.xid('paddle'))), '1', 'the used extra is still there');

-- ---------------------------------------------------------------------------
-- get_guest_booking
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select pg_temp.recj('gg_p1_amt', 'pr1', 1, 'extras_amount');
select pg_temp.recj('gg_p1_ex', 'pr1', 1, 'extras');
select pg_temp.recj('gg_p4_amt', 'pr4', 1, 'extras_amount');
select pg_temp.recj('gg_p4_ex', 'pr4', 1, 'extras');
select pg_temp.recj('gg_g3_amt', 'g3', 1, 'extras_amount');
select pg_temp.recj('gg_g3_ex', 'g3', 1, 'extras');
select pg_temp.recj('gg_g3_o_amt', 'g3', 2, 'extras_amount');
select pg_temp.recj('gg_g3_o_ex', 'g3', 2, 'extras');
select pg_temp.recj('gg_g3_bg', 'g3', 1, 'booking_group');
select pg_temp.recj('gg_g3_o_bg', 'g3', 2, 'booking_group');
reset role;
select is((select v from resj where label = 'gg_p1_amt'), '200'::jsonb, 'get_guest_booking returns extras_amount for the booking that carries the extras');
select is((select v from resj where label = 'gg_p1_ex'), '[{"name": "Paddle", "quantity": 2, "price": 50, "price_unit": "per_hour", "amount": 200}]'::jsonb,
  'get_guest_booking returns extras as [{name, quantity, price, price_unit, amount}] (the copies)');
select is(jsonb_build_array((select v from resj where label = 'gg_p4_amt'), (select v from resj where label = 'gg_p4_ex')), '[0, []]'::jsonb,
  'a booking without extras returns extras_amount 0 and extras []');
select is((select v from resj where label = 'gg_g3_amt'), '110'::jsonb, 'a group''s lead returns the checkout''s extras_amount');
select ok(coalesce((select v from resj where label = 'gg_g3_ex') @> '[{"name": "Balls", "quantity": 2, "price": 30, "price_unit": "per_booking", "amount": 60},
    {"name": "Paddle", "quantity": 1, "price": 50, "price_unit": "per_hour", "amount": 50}]'::jsonb
  and jsonb_array_length((select v from resj where label = 'gg_g3_ex')) = 2, false), 'and its two extras');
select is(jsonb_build_array((select v from resj where label = 'gg_g3_o_amt'), (select v from resj where label = 'gg_g3_o_ex')), '[0, []]'::jsonb,
  'a non-lead booking of the group returns extras_amount 0 and extras []');
select is((select v from resj where label = 'gg_g3_bg') -> 'extras_amount', '110'::jsonb, 'booking_group.extras_amount is the checkout''s extras');
select is((select v from resj where label = 'gg_g3_bg') -> 'amount_due', '420'::jsonb, 'booking_group.amount_due includes the extras: 220 + 200');
select ok(coalesce((select v from resj where label = 'gg_g3_bg') -> 'extras' @> '[{"name": "Balls", "quantity": 2, "price": 30, "price_unit": "per_booking", "amount": 60},
    {"name": "Paddle", "quantity": 1, "price": 50, "price_unit": "per_hour", "amount": 50}]'::jsonb
  and jsonb_array_length((select v from resj where label = 'gg_g3_bg') -> 'extras') = 2, false), 'booking_group.extras lists the checkout''s extras');
select is((select v from resj where label = 'gg_g3_o_bg') -> 'extras_amount', '110'::jsonb, 'booking_group.extras_amount reads the same from the other booking of the group');

-- ---------------------------------------------------------------------------
-- Payments use the new amount_due
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
-- pb: court 100 + extras 100 + fee 10 = 210. pa: court 200 + extras 100 + fee 10 = 310, so 210 is "court price plus fee without extras".
select pg_temp.cbx('pb', 'T1', 12, 10, pg_temp.xj('paddle:2'));
select pg_temp.cbx('pa', 'T2', 12, 10, pg_temp.xj('paddle:2'));
-- g5: lead 100 + 30 + 10 = 140 and 200 = 340. g6: lead 100 + 50 + 10 = 160 and 200 = 360.
select pg_temp.cgx('g5', jsonb_build_array(pg_temp.it('T1', 12, 14, 1), pg_temp.it('T2', 12, 14, 1)), pg_temp.xj('balls:1'));
select pg_temp.cgx('g6', jsonb_build_array(pg_temp.it('T1', 12, 18, 1), pg_temp.it('T2', 12, 18, 1)), pg_temp.xj('paddle:1'));
reset role;
select pg_temp.pck('pb', 'cs_ex_pb', 21000);
select pg_temp.pck('pa', 'cs_ex_pa', 31000);
select pg_temp.pck('g5', 'cs_ex_g5', 34000);
set local role service_role;
select pg_temp.as_service();
select pg_temp.pay_online('pb', 'cs_ex_pb', 'pay_ex_pb', 'evt_ex_pb', 21000);
select pg_temp.pay_online('pa', 'cs_ex_pa', 'pay_ex_pa', 'evt_ex_pa', 21000);
select pg_temp.pay_online('g5', 'cs_ex_g5', 'pay_ex_g5', 'evt_ex_g5', 34000, 'PHP', pg_temp.nth('g5', 1));
select pg_temp.rec('g6_proof', $$ select pg_temp.proof_raw('g6', (select id from gr where label = 'g6' and pos = 2), 360) $$);
reset role;
select is((select outcome from pm where label = 'pb') || ' ' || pg_temp.pst('pb'), 'confirmed confirmed',
  'record_paymongo_payment accepts exactly the new amount_due (210 = court 100 + extras 100 + fee 10)');
select is((select outcome from pm where label = 'pa') || ' ' || pg_temp.pst('pa'), 'late pending_payment',
  'record_paymongo_payment refuses the court-price-plus-fee amount (210) when the booking has 100 of extras (amount_due 310)');
select is((select outcome from pm where label = 'g5') || ' ' || pg_temp.pst('g5'), 'confirmed confirmed,confirmed',
  'a group''s PayMongo payment of the whole amount_due incl. the extras (340) confirms every booking');
select is((select v from res where label = 'g6_proof') || ' ' || pg_temp.amts('g6') || ' ' || pg_temp.pays('g6'),
  'done 160.00,200.00 gcash/pending,gcash/pending', 'record_payment_proof splits the group''s 360 proof by amount_due: 160 on the lead (with the extras), 200 on the other');

select * from finish();
rollback;
