-- T38.2: the checkout RPCs refuse a booking without a phone (SPEC: required mobile number at checkout).
--   * create_booking and create_booking_group raise P0001 / hint phone_required when the resolved phone is null or blank
--     (resolved = the argument, else the signed-in player's profile phone); a bad format is still invalid_phone
--   * a signed-in player with a profile phone books without passing one, and the booking stores the profile's number
--   * create_walk_in still works without a phone; refused calls write nothing (no booking, no booking_extras)
--   * execute grants are unchanged
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

create function pg_temp.hint_of(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return coalesce(nullif(h, ''), 'sqlstate ' || sqlstate);
end $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role": "anon"}', true)
$$;
-- 1111... has a profile phone, 3333... has none.
create function pg_temp.as_player() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true)
$$;
create function pg_temp.as_nophone() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}', true)
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true)
$$;
grant execute on function pg_temp.as_anon() to anon, authenticated, service_role;
grant execute on function pg_temp.as_player() to anon, authenticated, service_role;
grant execute on function pg_temp.as_nophone() to anon, authenticated, service_role;
grant execute on function pg_temp.as_admin() to anon, authenticated, service_role;

update public.operating_hours set open_time = '06:00', close_time = '22:00', is_closed = false;
update public.venue_settings set walk_ins_enabled = true;
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'pat@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'admin@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'nora@test.local');
insert into public.venue_members (venue_id, user_id, role)
select id, '22222222-2222-2222-2222-222222222222', 'staff' from public.venues where slug = 'claudex-courts';
insert into public.courts (venue_id, id, name, sport, default_hourly_rate) values
  (private.default_venue_id(), 'c0000000-0000-0000-0000-0000000038a1', 'Phone Req A', 'tennis', 300),
  (private.default_venue_id(), 'c0000000-0000-0000-0000-0000000038a2', 'Phone Req B', 'tennis', 300);
update public.profiles set phone = '0918 000 1111' where id = '11111111-1111-1111-1111-111111111111';
insert into public.venue_extras (id, venue_id, name, price, price_unit)
values ('e0000000-0000-0000-0000-0000000038e1', private.default_venue_id(), 'Phone Req Paddle', 50, 'per_booking');

-- 4 days ahead at 07:00 venue-local; each successful booking uses its own hour (+0..+5 h) on both courts.
create temp table fx as
select (private.local_today(private.default_venue_id()) + 4 + time '07:00') at time zone 'Asia/Manila' as t07;
grant select on fx to anon, authenticated, service_role;
-- Two courts at hour offset h, as a create_booking_group items array.
create function pg_temp.items(h integer) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('court_id', 'c0000000-0000-0000-0000-0000000038a1', 'start', (select t07 + h * interval '1 hour' from fx), 'slots', 1),
    jsonb_build_object('court_id', 'c0000000-0000-0000-0000-0000000038a2', 'start', (select t07 + h * interval '1 hour' from fx), 'slots', 1))
$$;
grant execute on function pg_temp.items(integer) to anon, authenticated, service_role;
create temp table snap as
select (select count(*) from public.bookings)::int as b, (select count(*) from public.booking_extras)::int as x;
grant select on snap to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Grants unchanged
-- ---------------------------------------------------------------------------
select ok(has_function_privilege('anon', 'public.create_booking(uuid, timestamptz, integer, text, text, text, boolean, text, jsonb)', 'execute'), 'anon can execute create_booking');
select ok(has_function_privilege('authenticated', 'public.create_booking(uuid, timestamptz, integer, text, text, text, boolean, text, jsonb)', 'execute'), 'authenticated can execute create_booking');
select ok(has_function_privilege('anon', 'public.create_booking_group(jsonb, text, text, text, boolean, jsonb)', 'execute'), 'anon can execute create_booking_group');
select ok(has_function_privilege('authenticated', 'public.create_booking_group(jsonb, text, text, text, boolean, jsonb)', 'execute'), 'authenticated can execute create_booking_group');
select ok(has_function_privilege('service_role', 'public.create_booking_group(jsonb, text, text, text, boolean, jsonb)', 'execute'), 'service_role can execute create_booking_group');

-- ---------------------------------------------------------------------------
-- Guest: missing or blank phone is refused; a bad format is still invalid_phone
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 from fx), 1, 'Gina Guest', 'gina@example.com') $$),
  'phone_required', 'create_booking: a guest without a phone is refused with phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 from fx), 1, 'Gina Guest', 'gina@example.com', '') $$),
  'phone_required', 'create_booking: an empty phone is refused with phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 from fx), 1, 'Gina Guest', 'gina@example.com', '   ') $$),
  'phone_required', 'create_booking: a whitespace-only phone is refused with phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 from fx), 1, 'Gina Guest', 'gina@example.com', '12345') $$),
  'invalid_phone', 'create_booking: an invalid phone is still invalid_phone');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(pg_temp.items(0), 'Gina Guest', 'gina@example.com') $$),
  'phone_required', 'create_booking_group: a guest without a phone is refused with phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(pg_temp.items(0), 'Gina Guest', 'gina@example.com', '') $$),
  'phone_required', 'create_booking_group: an empty phone is refused with phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(pg_temp.items(0), 'Gina Guest', 'gina@example.com', '   ') $$),
  'phone_required', 'create_booking_group: a whitespace-only phone is refused with phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(pg_temp.items(0), 'Gina Guest', 'gina@example.com', '12345') $$),
  'invalid_phone', 'create_booking_group: an invalid phone is still invalid_phone');
-- A refused call that carries extras writes nothing either.
select is(pg_temp.hint_of($$ select * from public.create_booking(p_court_id => 'c0000000-0000-0000-0000-0000000038a1', p_start => (select t07 from fx), p_slots => 1,
  p_guest_name => 'Gina Guest', p_guest_email => 'gina@example.com', p_extras => '[{"extra_id": "e0000000-0000-0000-0000-0000000038e1", "quantity": 1}]'::jsonb) $$),
  'phone_required', 'create_booking: a refused call with extras is still phone_required');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(p_items => pg_temp.items(0), p_guest_name => 'Gina Guest', p_guest_email => 'gina@example.com',
  p_extras => '[{"extra_id": "e0000000-0000-0000-0000-0000000038e1", "quantity": 1}]'::jsonb) $$),
  'phone_required', 'create_booking_group: a refused call with extras is still phone_required');
reset role;
select is((select count(*)::int from public.bookings), (select b from snap), 'refused calls left no booking row');
select is((select count(*)::int from public.booking_extras), (select x from snap), 'refused calls left no booking_extras row');

-- ---------------------------------------------------------------------------
-- Guest with a valid phone books, stored as 09...
-- ---------------------------------------------------------------------------
set local role anon;
select pg_temp.as_anon();
select lives_ok(
  $$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 + interval '1 hour' from fx), 1, 'Gus Guest', 'gus@example.com', '+63 917 123 4567') $$,
  'create_booking: a guest with a valid phone books');
select lives_ok(
  $$ select * from public.create_booking_group(pg_temp.items(2), 'Gia Guest', 'gia@example.com', '0917 222 3333') $$,
  'create_booking_group: a guest with a valid phone books');
reset role;
select is((select guest_phone from public.bookings where guest_email = 'gus@example.com'), '09171234567', 'the guest phone is stored as 09171234567');
select is((select array_agg(guest_phone) from public.bookings where guest_email = 'gia@example.com'), array['09172223333', '09172223333'],
  'both courts of the guest group store 09172223333');

-- ---------------------------------------------------------------------------
-- Signed-in player without a profile phone
-- ---------------------------------------------------------------------------
select is((select phone from public.profiles where id = '33333333-3333-3333-3333-333333333333'), null, 'fixture: player 3333 has no profile phone');
set local role authenticated;
select pg_temp.as_nophone();
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 + interval '3 hours' from fx), 1) $$),
  'phone_required', 'create_booking: a player with no profile phone and no argument is refused');
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 + interval '3 hours' from fx), 1, null, null, '  ') $$),
  'phone_required', 'create_booking: a blank argument and no profile phone is refused');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(pg_temp.items(3)) $$),
  'phone_required', 'create_booking_group: a player with no profile phone and no argument is refused');
select is(pg_temp.hint_of($$ select * from public.create_booking_group(pg_temp.items(3), null, null, '  ') $$),
  'phone_required', 'create_booking_group: a blank argument and no profile phone is refused');
select is(pg_temp.hint_of($$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 + interval '3 hours' from fx), 1, null, null, '12345') $$),
  'invalid_phone', 'create_booking: a player with an invalid argument gets invalid_phone');
select lives_ok(
  $$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 + interval '4 hours' from fx), 1, null, null, '917 555 0000') $$,
  'create_booking: a player with no profile phone books with a valid argument');
reset role;
select is((select guest_phone from public.bookings where user_id = '33333333-3333-3333-3333-333333333333'
    and lower(during) = (select t07 + interval '4 hours' from fx)), '09175550000',
  'the argument phone is stored normalized for that player');

-- ---------------------------------------------------------------------------
-- Signed-in player with a profile phone books without an argument
-- ---------------------------------------------------------------------------
select is((select phone from public.profiles where id = '11111111-1111-1111-1111-111111111111'), '09180001111', 'fixture: player 1111 has profile phone 09180001111');
set local role authenticated;
select pg_temp.as_player();
select lives_ok(
  $$ select * from public.create_booking('c0000000-0000-0000-0000-0000000038a1', (select t07 + interval '5 hours' from fx), 1) $$,
  'create_booking: a player with a profile phone books without passing one');
select lives_ok(
  $$ select * from public.create_booking_group(pg_temp.items(6)) $$,
  'create_booking_group: a player with a profile phone books without passing one');
reset role;
select is((select guest_phone from public.bookings where user_id = '11111111-1111-1111-1111-111111111111' and court_id = 'c0000000-0000-0000-0000-0000000038a1'
    and lower(during) = (select t07 + interval '5 hours' from fx)), '09180001111', 'create_booking stores the profile phone');
select is((select array_agg(guest_phone) from public.bookings where user_id = '11111111-1111-1111-1111-111111111111'
    and lower(during) = (select t07 + interval '6 hours' from fx)), array['09180001111', '09180001111'], 'create_booking_group stores the profile phone on both courts');

-- ---------------------------------------------------------------------------
-- Walk-ins still need no phone
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_admin();
select lives_ok(
  $$ select * from public.create_walk_in('c0000000-0000-0000-0000-0000000038a2', (select t07 + interval '1 hour' from fx), 1, 'Walker Nophone') $$,
  'create_walk_in without a phone still works');
reset role;
select is((select guest_phone from public.bookings where guest_name = 'Walker Nophone'), null, 'the walk-in keeps a null guest_phone');
select is((select count(*)::int from public.bookings where guest_name = 'Walker Nophone'), 1, 'exactly one walk-in row was written');

select * from finish();
rollback;
