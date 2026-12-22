-- T57.2: get_free_slot_counts, the free slots of each date and sport that /book shows under its date strip.
-- Counts are the 'free' rows of get_availability, so the number under a date and the grid can't disagree.
--
-- Venue e2e-fsc-main (Asia/Manila, window 30, schedule v2). Active courts: tennis T1 and T2, pickleball P1.
-- Archived: tennis T3, and badminton B1 (the only badminton court, so there is no badminton row at all).
-- d = today + 3. Hours by weekday, per court:
--   d     08:00-16:00  (8 slots)        again on d+7
--   d+1   18:00-02:00  (8 slots, overnight)  again on d+8
--   d+2   closed       (0)              again on d+9
--   d+3   08:00-12:00  (4 slots)
--   d+4, d+5, d+6  09:00-11:00 (2 slots)
-- Venue e2e-fsc-today is open 00:00-24:00 every day with one tennis court, so at any time of day some of today's
-- hours are past: free today = 23 - (current Manila hour).
-- Venue e2e-fsc-other (another active venue, tennis and basketball, open 24h) must never count for main.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- ---------------------------------------------------------------- helpers
-- 'SQLSTATE hint' of a statement, or null when it succeeds.
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return sqlstate || ' ' || coalesce(h, '');
end $$;

-- The RPC's rows as "date sport free_slots" lines ordered by date and sport name; 'ERR ...' when it raises, so a
-- missing function fails as an assertion instead of aborting the file.
create function pg_temp.counts(p_from date, p_to date, p_slug text) returns text language plpgsql as $$
declare r text; h text;
begin
  execute $q$
    select string_agg(format('%s %s %s', c.operating_date, c.sport, c.free_slots), E'\n'
                      order by c.operating_date, c.sport::text)
    from public.get_free_slot_counts($1, $2, $3) c
  $q$ into r using p_from, p_to, p_slug;
  return coalesce(r, '<no rows>');
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return 'ERR ' || coalesce(nullif(h, ''), sqlerrm);
end $$;

-- The same lines worked out from get_availability: every date in the range x every sport with an active court,
-- and the number of that sport's 'free' rows.
create function pg_temp.from_grid(p_from date, p_to date, p_slug text) returns text language sql as $$
  select string_agg(format('%s %s %s', g.day, s.sport,
           (select count(*) from public.get_availability(g.day, null, p_slug) a
            join public.courts c on c.id = a.court_id
            where c.sport = s.sport and a.status = 'free')), E'\n' order by g.day, s.sport::text)
  from (select x::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') x) g
  cross join (
    select distinct c.sport from public.courts c join public.venues v on v.id = c.venue_id
    where v.slug = p_slug and c.is_active
  ) s
$$;

-- The two expected lines of one date at venue main.
create function pg_temp.day_lines(p_day date, p_pickleball int, p_tennis int) returns text language sql as $$
  select format(E'%s pickleball %s\n%s tennis %s', p_day, p_pickleball, p_day, p_tennis)
$$;

create function pg_temp.at(p_day date, p_time time) returns timestamptz language sql as $$
  select (p_day + p_time) at time zone 'Asia/Manila'
$$;

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005702', 'e2e-fsc-player@example.com');

insert into public.venues (id, slug, status) values
  ('57020000-0000-0000-0000-00000000000a', 'e2e-fsc-main', 'active'),
  ('57020000-0000-0000-0000-00000000000b', 'e2e-fsc-today', 'active'),
  ('57020000-0000-0000-0000-00000000000c', 'e2e-fsc-other', 'active'),
  ('57020000-0000-0000-0000-00000000000d', 'e2e-fsc-suspended', 'suspended'),
  ('57020000-0000-0000-0000-00000000000e', 'e2e-fsc-draft', 'draft');
insert into public.venue_settings (venue_id, name, timezone, booking_window_days)
select id, slug, 'Asia/Manila', 30 from public.venues where slug like 'e2e-fsc-%';

insert into public.courts (id, venue_id, name, sport, default_hourly_rate, is_active) values
  ('57020000-0000-0000-0000-0000000000a1', '57020000-0000-0000-0000-00000000000a', 'E2E FSC T1', 'tennis', 300, true),
  ('57020000-0000-0000-0000-0000000000a2', '57020000-0000-0000-0000-00000000000a', 'E2E FSC T2', 'tennis', 300, true),
  ('57020000-0000-0000-0000-0000000000a3', '57020000-0000-0000-0000-00000000000a', 'E2E FSC T3 archived', 'tennis', 300, false),
  ('57020000-0000-0000-0000-0000000000a4', '57020000-0000-0000-0000-00000000000a', 'E2E FSC P1', 'pickleball', 300, true),
  ('57020000-0000-0000-0000-0000000000a5', '57020000-0000-0000-0000-00000000000a', 'E2E FSC B1 archived', 'badminton', 300, false),
  ('57020000-0000-0000-0000-0000000000b1', '57020000-0000-0000-0000-00000000000b', 'E2E FSC Today', 'tennis', 300, true),
  ('57020000-0000-0000-0000-0000000000c1', '57020000-0000-0000-0000-00000000000c', 'E2E FSC Other T', 'tennis', 300, true),
  ('57020000-0000-0000-0000-0000000000c2', '57020000-0000-0000-0000-00000000000c', 'E2E FSC Other BB', 'basketball', 300, true),
  ('57020000-0000-0000-0000-0000000000d1', '57020000-0000-0000-0000-00000000000d', 'E2E FSC Suspended', 'tennis', 300, true),
  ('57020000-0000-0000-0000-0000000000e1', '57020000-0000-0000-0000-00000000000e', 'E2E FSC Draft', 'tennis', 300, true);

create temp table fx as
select t as today, t + 3 as d from (select (now() at time zone 'Asia/Manila')::date as t) x;
grant select on fx to anon, authenticated;

insert into public.venue_open_periods (venue_id, day_of_week, start_minute, end_minute)
select '57020000-0000-0000-0000-00000000000a', extract(dow from fx.d + p.off)::smallint, p.s, p.e
from fx, (values (0, 480, 960), (1, 1080, 1560), (3, 480, 720), (4, 540, 660), (5, 540, 660), (6, 540, 660)) p(off, s, e);
insert into public.venue_open_periods (venue_id, day_of_week, start_minute, end_minute)
select v, dow::smallint, 0, 1440
from unnest(array['57020000-0000-0000-0000-00000000000b', '57020000-0000-0000-0000-00000000000c']::uuid[]) v,
     generate_series(0, 6) dow;

-- ---------------------------------------------------------------- shape and access
select is(
  pg_get_function_identity_arguments(to_regprocedure('public.get_free_slot_counts(date, date, text)')),
  'p_from date, p_to date, p_venue_slug text',
  'get_free_slot_counts(p_from, p_to, p_venue_slug) exists'
);
select is(
  pg_get_function_result(to_regprocedure('public.get_free_slot_counts(date, date, text)')),
  'TABLE(operating_date date, sport sport, free_slots integer)',
  'it returns numbers only: the date, the sport and the free slots (no names, ids or prices)'
);
select is(
  (select format('%s %s %s', p.provolatile, p.prosecdef, array_to_string(p.proconfig, ','))
   from pg_proc p where p.oid = to_regprocedure('public.get_free_slot_counts(date, date, text)')),
  's t search_path=""',
  'it is stable, security definer, with an empty search_path'
);
select ok(
  coalesce(not has_function_privilege('public', to_regprocedure('public.get_free_slot_counts(date, date, text)')::oid, 'EXECUTE'), false),
  'PUBLIC has no execute grant'
);
select ok(
  coalesce(has_function_privilege('anon', to_regprocedure('public.get_free_slot_counts(date, date, text)')::oid, 'EXECUTE'), false)
  and coalesce(has_function_privilege('authenticated', to_regprocedure('public.get_free_slot_counts(date, date, text)')::oid, 'EXECUTE'), false)
  and coalesce(has_function_privilege('service_role', to_regprocedure('public.get_free_slot_counts(date, date, text)')::oid, 'EXECUTE'), false),
  'anon, authenticated and service_role may execute it'
);

-- ---------------------------------------------------------------- each kind of taken hour, one at a time on day d
-- Start: tennis 2 courts x 8 = 16 (the archived T3 and the other venue's court don't count), pickleball 8.
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 16),
  'an open day with nothing booked: one row per sport with an active court; archived courts, an archived-only sport and another venue''s courts never count');

insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, expires_at)
select 'CB-FSCAAA', '57020000-0000-0000-0000-0000000000a1', 'Fixture',
       tstzrange(pg_temp.at(d, '09:00'), pg_temp.at(d, '10:00')), 300, 'confirmed', null from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 15), 'a booked hour is not free');

insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, expires_at)
select 'CB-FSCBBB', '57020000-0000-0000-0000-0000000000a1', 'Fixture',
       tstzrange(pg_temp.at(d, '10:00'), pg_temp.at(d, '11:00')), 300, 'pending_payment', now() + interval '1 hour' from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 14), 'a held hour (unexpired pending payment) is not free');

insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, expires_at)
select 'CB-FSCCCC', '57020000-0000-0000-0000-0000000000a1', 'Fixture',
       tstzrange(pg_temp.at(d, '11:00'), pg_temp.at(d, '12:00')), 300, 'pending_payment', now() - interval '1 minute' from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 14), 'an expired hold is still free');

insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, expires_at)
select 'CB-FSCDDD', '57020000-0000-0000-0000-0000000000a1', 'Fixture',
       tstzrange(pg_temp.at(d, '12:00'), pg_temp.at(d, '13:00')), 300, 'payment_submitted', null from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 13), 'an hour with a payment submitted is not free');

insert into public.blackouts (venue_id, court_id, starts_at, ends_at, reason)
select '57020000-0000-0000-0000-00000000000a', '57020000-0000-0000-0000-0000000000a2',
       pg_temp.at(d, '08:00'), pg_temp.at(d, '09:00'), 'E2E FSC court' from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 12), 'an hour blacked out on one court is not free on that court');

insert into public.open_play_sessions (id, venue_id, title, starts_at, ends_at)
select '57020000-0000-0000-0000-0000000000f1', '57020000-0000-0000-0000-00000000000a', 'E2E FSC open play',
       pg_temp.at(d, '09:00'), pg_temp.at(d, '11:00') from fx;
insert into public.open_play_courts (session_id, court_id, during)
select '57020000-0000-0000-0000-0000000000f1', '57020000-0000-0000-0000-0000000000a2',
       tstzrange(pg_temp.at(d, '09:00'), pg_temp.at(d, '11:00')) from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 8, 10), 'open play hours are not free');

insert into public.blackouts (venue_id, court_id, starts_at, ends_at, reason)
select '57020000-0000-0000-0000-00000000000a', null,
       pg_temp.at(d, '14:00'), pg_temp.at(d, '15:00'), 'E2E FSC venue' from fx;
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 7, 8), 'a venue-wide blackout takes that hour from every court');

-- ---------------------------------------------------------------- overnight, fully booked, closed, window
select is(pg_temp.counts((select d + 1 from fx), (select d + 2 from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d + 1 from fx), 8, 16) || E'\n' || pg_temp.day_lines((select d + 2 from fx), 0, 0),
  'an overnight day (18:00 to 02:00) counts its after-midnight hours, and the closed day after it is 0');

-- 1 AM on d+2 belongs to the d+1 operating day.
insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, expires_at)
select 'CB-FSCEEE', '57020000-0000-0000-0000-0000000000a4', 'Fixture',
       tstzrange(pg_temp.at(d + 2, '01:00'), pg_temp.at(d + 2, '02:00')), 300, 'confirmed', null from fx;
select is(pg_temp.counts((select d + 1 from fx), (select d + 2 from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d + 1 from fx), 7, 16) || E'\n' || pg_temp.day_lines((select d + 2 from fx), 0, 0),
  'an after-midnight booking is taken from the date the period opened on');

insert into public.bookings (reference_code, court_id, guest_name, during, total_amount, status, expires_at)
select 'CB-FSCFFF', '57020000-0000-0000-0000-0000000000a4', 'Fixture',
       tstzrange(pg_temp.at(d + 3, '08:00'), pg_temp.at(d + 3, '12:00')), 1200, 'confirmed', null from fx;
select is(pg_temp.counts((select d + 3 from fx), (select d + 3 from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d + 3 from fx), 0, 8), 'a fully booked sport is listed with 0');

select is(pg_temp.counts((select d + 2 from fx), (select d + 2 from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d + 2 from fx), 0, 0), 'a closed day alone still returns a 0 row per sport');

-- d + 35 is the same weekday as d (open), but past the 30-day window.
select is(pg_temp.counts((select d + 35 from fx), (select d + 35 from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d + 35 from fx), 0, 0), 'a date outside the booking window is 0');

-- ---------------------------------------------------------------- the whole 10-date range against the grid
-- Pickleball: 7+7+0+0+2+2+2+8+8+0 = 36. Tennis: 8+16+0+8+4+4+4+16+16+0 = 76. Total 112.
select is(
  (select count(*)::int from fx, generate_series(0, 9) i,
     lateral public.get_availability(fx.d + i, null, 'e2e-fsc-main') a
   where a.status = 'free'),
  112, 'control: the grid itself has 112 free slots over d to d+9, so the comparison below is not empty');
select is(pg_temp.counts((select d from fx), (select d + 9 from fx), 'e2e-fsc-main'),
  pg_temp.from_grid((select d from fx), (select d + 9 from fx), 'e2e-fsc-main'),
  'the counts equal the free rows of get_availability for every date and sport in the range');
select is(pg_temp.counts((select d from fx), (select d + 9 from fx), 'e2e-fsc-main'),
  (select string_agg(pg_temp.day_lines(fx.d + v.off, v.p, v.t), E'\n' order by v.off)
   from fx, (values (0, 7, 8), (1, 7, 16), (2, 0, 0), (3, 0, 8), (4, 2, 4), (5, 2, 4), (6, 2, 4),
                    (7, 8, 16), (8, 8, 16), (9, 0, 0)) v(off, p, t)),
  '10 dates pass: exactly one row per date and sport, with the exact numbers');

-- ---------------------------------------------------------------- today, with hours already past
select is(
  (select count(*)::int from fx, lateral public.get_availability(fx.today, null, 'e2e-fsc-today') a
   where a.status = 'past'),
  extract(hour from now() at time zone 'Asia/Manila')::int + 1,
  'control: today at the 24-hour venue has at least one past hour, whatever the time');
select is(pg_temp.counts((select today from fx), (select today from fx), 'e2e-fsc-today'),
  format('%s tennis %s', (select today from fx), 23 - extract(hour from now() at time zone 'Asia/Manila')::int),
  'today counts only the hours that have not started');
select is(pg_temp.counts((select today from fx), (select today + 1 from fx), 'e2e-fsc-today'),
  pg_temp.from_grid((select today from fx), (select today + 1 from fx), 'e2e-fsc-today'),
  'today and tomorrow equal the free rows of get_availability');
select is(pg_temp.counts((select today - 1 from fx), (select today - 1 from fx), 'e2e-fsc-today'),
  format('%s tennis 0', (select today - 1 from fx)), 'a past date is 0');
select is(pg_temp.counts((select today + 30 from fx), (select today + 31 from fx), 'e2e-fsc-today'),
  format(E'%s tennis 24\n%s tennis 0', (select today + 30 from fx), (select today + 31 from fx)),
  'the last day of the booking window counts and the day after it is 0');

-- ---------------------------------------------------------------- bad ranges
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L, %L, %L)',
    (select d from fx), (select d + 10 from fx), 'e2e-fsc-main')),
  'P0001 invalid_input', '11 dates fail');
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L, %L, %L)',
    (select d + 1 from fx), (select d from fx), 'e2e-fsc-main')),
  'P0001 invalid_input', 'a reversed range fails');
select is(pg_temp.err(format('select * from public.get_free_slot_counts(null::date, %L::date, %L)',
    (select d from fx), 'e2e-fsc-main')),
  'P0001 invalid_input', 'a null p_from fails');
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L::date, null::date, %L)',
    (select d from fx), 'e2e-fsc-main')),
  'P0001 invalid_input', 'a null p_to fails');
select is(pg_temp.err($$ select * from public.get_free_slot_counts(null::date, null::date, 'e2e-fsc-main') $$),
  'P0001 invalid_input', 'a null range fails');

-- ---------------------------------------------------------------- venue
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L, %L, null::text)',
    (select d from fx), (select d from fx))),
  'P0001 venue_required', 'no slug fails venue_required');
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L, %L, %L)',
    (select d from fx), (select d from fx), 'e2e-fsc-nowhere')),
  'P0001 venue_not_found', 'an unknown slug fails venue_not_found');
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L, %L, %L)',
    (select d from fx), (select d from fx), 'e2e-fsc-suspended')),
  'P0001 venue_unavailable', 'a suspended venue fails venue_unavailable');
select is(pg_temp.err(format('select * from public.get_free_slot_counts(%L, %L, %L)',
    (select d from fx), (select d from fx), 'e2e-fsc-draft')),
  'P0001 venue_unavailable', 'a draft venue fails venue_unavailable');

-- ---------------------------------------------------------------- callers
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 7, 8), 'anon can call it and gets the same counts, holds and bookings included');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000005702","role":"authenticated"}';
select is(pg_temp.counts((select d from fx), (select d from fx), 'e2e-fsc-main'),
  pg_temp.day_lines((select d from fx), 7, 8), 'a signed-in player can call it and gets the same counts');
reset role;

select * from finish();
rollback;
