-- T51.1: venues start with Plotline's default payment instructions. The text is the column default of
-- venue_settings.payment_instructions, so create_venue and a bare insert both get it; an explicit value (even '')
-- is kept; blank instructions no longer appear in venue_setup_status or block publish_venue.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare s text; h text; d text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics s = returned_sqlstate, h = pg_exception_hint, d = pg_exception_detail;
  return s || '|' || coalesce(h, '') || '|' || coalesce(d, '');
end $$;
grant execute on function pg_temp.err(text) to authenticated;

create temp table made (id uuid);
grant all on made to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005111', 'e2e-t511-platform@example.com'),
  ('00000000-0000-0000-0000-000000005112', 'e2e-t511-owner@example.com');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-000000005111');

-- A bare insert (no payment_instructions) and an explicit empty one.
insert into public.venues (id, slug, status) values
  ('a0000000-0000-0000-0000-000000005111', 'e2e-t511-bare', 'draft'),
  ('a0000000-0000-0000-0000-000000005112', 'e2e-t511-blank', 'draft');
insert into public.venue_settings (venue_id, name) values ('a0000000-0000-0000-0000-000000005111', 'E2E T511 Bare');
insert into public.venue_settings (venue_id, name, payment_instructions)
values ('a0000000-0000-0000-0000-000000005112', 'E2E T511 Blank', '');

select is((select payment_instructions from public.venue_settings where venue_id = 'a0000000-0000-0000-0000-000000005111'),
  'Send your payment to one of the accounts above, then upload a screenshot of your receipt below.',
  'a venue_settings row inserted without instructions holds the default text');
select is((select payment_instructions from public.venue_settings where venue_id = 'a0000000-0000-0000-0000-000000005112'),
  '', 'an explicit empty value is kept, not replaced by the default');

-- create_venue
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000005111","role":"authenticated"}';
insert into made select public.create_venue('e2e-t511-made', 'E2E T511 Made', 'Asia/Manila');
reset role;
select is((select payment_instructions from public.venue_settings where venue_id = (select id from made)),
  'Send your payment to one of the accounts above, then upload a screenshot of your receipt below.',
  'a venue made by create_venue starts with the default instructions');

insert into public.venue_members (venue_id, user_id, role)
select id, '00000000-0000-0000-0000-000000005112', 'owner' from made;

-- the checklist
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000005112","role":"authenticated"}';
select is(
  (select array_agg(i ->> 'key' order by o) from jsonb_array_elements(public.venue_setup_status((select id from made)) -> 'items') with ordinality t(i, o)),
  array['courts', 'rates', 'hours', 'payment', 'photos'], 'the setup checklist has no payment_instructions item');
select is(
  (select array_agg(i ->> 'key' order by o) from jsonb_array_elements(public.venue_setup_status((select id from made)) -> 'items') with ordinality t(i, o) where (i ->> 'required')::boolean),
  array['courts', 'rates', 'hours', 'payment'], 'four items are required');
select is(pg_temp.err($$select public.publish_venue((select id from made))$$),
  'P0001|setup_incomplete|courts,rates,hours,payment', 'a fresh venue (schedule v2, no court) is missing courts, rates, hours and payment, not instructions');

-- the owner may save blank instructions, and the venue still publishes once the rest is done
update public.venue_settings set payment_instructions = '' where venue_id = (select id from made);
reset role;
select is((select payment_instructions from public.venue_settings where venue_id = (select id from made)), '',
  'the owner can save blank instructions');
insert into public.courts (venue_id, name, sport, default_hourly_rate, is_active)
select id, 'E2E T511 Court', 'tennis', 100, true from made;
insert into public.venue_payment_accounts (venue_id, label, account_name, account_number)
select id, 'GCash', 'E2E', '0917 000 0000' from made;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000005112","role":"authenticated"}';
select is(public.venue_setup_status((select id from made)) ->> 'ready', 'true',
  'a venue with blank instructions and everything else done is ready');
select lives_ok($$select public.publish_venue((select id from made))$$, 'and it publishes');
reset role;

select * from finish();
rollback;
