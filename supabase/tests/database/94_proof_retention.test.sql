-- T36.1: payment proof retention (SPEC §10 2026-11-30).
--   payments.proof_deleted_at, private.proof_retention_days() = 60, public.list_proof_purge(p_limit),
--   public.finish_proof_purge(p_payment_ids), service_role only, private.kick_proof_purge(), cron 'purge-payment-proofs'.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- Runs a one-value query; a missing function or column becomes 'ERR <sqlstate>' so it fails as an assertion.
create function pg_temp.q(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;
grant execute on function pg_temp.q(text) to public;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'player@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'admin@test.local');
insert into public.venue_members (venue_id, user_id, role)
select id, '22222222-2222-2222-2222-222222222222', 'staff' from public.venues where slug = 'claudex-courts';
insert into public.courts (venue_id, id, name, sport, default_hourly_rate) values
  (private.default_venue_id(), 'c0000000-0000-0000-0000-000000000094', 'Retention Court', 'tennis', 500);

-- Bookings end N days before now (each on its own hour so nothing overlaps). Ids b0..0NN, payments d0..0NN.
--   01 ends 61d: approved proof                       -> expired
--   02 ends 59d: approved proof                       -> kept (inside 60 days)
--   03 ends 61d: pending proof (payment_submitted)    -> kept
--   04 ends 61d: approved, refund owed                -> kept
--   05 ends 61d: approved, refund settled             -> expired
--   06 ends 61d: approved, refund not_refunded        -> expired
--   07 ends 61d, group 1 lead; 08 ends 30d, group 1   -> kept (latest end counts)
--   09 ends 62d, group 2 lead; 10 ends 61d, group 2   -> expired (payment on 09)
--   11 ends 61d: rejected proof                       -> expired
--   12 cancelled, slot ended 61d: rejected proof      -> expired (counts from the slot end)
--   13 ends 61d: approved but storage_path already null (cash) -> never listed
create function pg_temp.mkb(n int, days numeric, st public.booking_status) returns void language plpgsql as $$
declare e timestamptz := date_trunc('hour', now()) - make_interval(secs => days * 86400) - make_interval(hours => n);
begin
  insert into public.bookings (id, reference_code, court_id, guest_name, during, total_amount, status, expires_at)
  values (('b0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
          'CB-RTK' || substr('ABCDEFGHJKLMNPQ', n, 1) || 'KK', 'c0000000-0000-0000-0000-000000000094', 'Pat',
          tstzrange(e - interval '1 hour', e), 500, st, case when st = 'pending_payment' then now() + interval '1 day' end);
end $$;
do $$ begin
  perform pg_temp.mkb(1, 61, 'confirmed'), pg_temp.mkb(2, 59, 'confirmed'), pg_temp.mkb(3, 61, 'payment_submitted'),
          pg_temp.mkb(4, 61, 'confirmed'), pg_temp.mkb(5, 61, 'confirmed'), pg_temp.mkb(6, 61, 'confirmed'),
          pg_temp.mkb(7, 61, 'confirmed'), pg_temp.mkb(8, 30, 'confirmed'), pg_temp.mkb(9, 62, 'confirmed'),
          pg_temp.mkb(10, 61, 'confirmed'), pg_temp.mkb(11, 61, 'payment_submitted'), pg_temp.mkb(12, 61, 'cancelled'),
          pg_temp.mkb(13, 61, 'confirmed');
end $$;

insert into public.booking_groups (id, venue_id) values
  ('a0000000-0000-0000-0000-000000000001', private.default_venue_id()),
  ('a0000000-0000-0000-0000-000000000002', private.default_venue_id());
update public.bookings set booking_group_id = 'a0000000-0000-0000-0000-000000000001'
  where id in ('b0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000008');
update public.bookings set booking_group_id = 'a0000000-0000-0000-0000-000000000002'
  where id in ('b0000000-0000-0000-0000-000000000009', 'b0000000-0000-0000-0000-000000000010');
update public.booking_groups set lead_booking_id = 'b0000000-0000-0000-0000-000000000007' where id = 'a0000000-0000-0000-0000-000000000001';
update public.booking_groups set lead_booking_id = 'b0000000-0000-0000-0000-000000000009' where id = 'a0000000-0000-0000-0000-000000000002';

create function pg_temp.mkp(n int, st public.payment_review_status, with_path boolean default true) returns void language plpgsql as $$
declare b text := 'b0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0');
begin
  insert into public.payments (id, booking_id, method, amount, reference_number, storage_path, review_status, review_note, paid_with)
  values (('d0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, b::uuid,
          (case when with_path then 'gcash' else 'cash' end)::public.payment_method, 500, 'REF' || n,
          case when with_path then b || '/e94-' || n || '.png' end, st,
          case when st = 'rejected' then 'blurry' end, null);
end $$;
do $$ begin
  perform pg_temp.mkp(1, 'approved'), pg_temp.mkp(2, 'approved'), pg_temp.mkp(3, 'pending'), pg_temp.mkp(4, 'approved'),
          pg_temp.mkp(5, 'approved'), pg_temp.mkp(6, 'approved'), pg_temp.mkp(7, 'approved'), pg_temp.mkp(9, 'approved'),
          pg_temp.mkp(11, 'rejected'), pg_temp.mkp(12, 'rejected'), pg_temp.mkp(13, 'approved', false);
end $$;

insert into public.refunds (venue_id, booking_id, payment_id, amount, status, method, settled_on, reason)
select p.venue_id, p.booking_id, p.id, 500, v.st::public.refund_status, v.m::public.payment_method, v.d::date, v.r
from public.payments p
join (values ('d0000000-0000-0000-0000-000000000004'::uuid, 'owed', null, null, null),
             ('d0000000-0000-0000-0000-000000000005'::uuid, 'settled', 'gcash', '2030-01-01', null),
             ('d0000000-0000-0000-0000-000000000006'::uuid, 'not_refunded', null, null, 'Player no-show')) v(pid, st, m, d, r)
  on v.pid = p.id;

-- Storage: one orphan older than 24h, one newer, one old proof object a payment points to.
insert into storage.objects (bucket_id, name, created_at) values
  ('payment-proofs', 'e94-orphan-old/a.png', now() - interval '25 hours'),
  ('payment-proofs', 'e94-orphan-new/b.png', now() - interval '23 hours'),
  ('payment-proofs', 'b0000000-0000-0000-0000-000000000001/e94-1.png', now() - interval '90 days');

-- Schema and constants
select is(pg_temp.q($$ select data_type || ' ' || is_nullable from information_schema.columns
  where table_schema = 'public' and table_name = 'payments' and column_name = 'proof_deleted_at' $$),
  'timestamp with time zone YES', 'payments.proof_deleted_at is a nullable timestamptz');
select is(pg_temp.q($$ select private.proof_retention_days()::text $$), '60', 'the retention window is 60 days');
select is(pg_temp.q($$ select schedule from cron.job where jobname = 'purge-payment-proofs' $$), '15 2 * * *',
  'cron job purge-payment-proofs runs daily at 02:15');
select is(pg_temp.q($$ select coalesce(private.kick_proof_purge()::text, 'null') $$), 'null',
  'kick_proof_purge returns null while the vault secrets are missing');

-- list_proof_purge: expired rows (as the postgres owner)
create function pg_temp.expired() returns text language sql as $$
  select pg_temp.q($f$ select coalesce(string_agg(right(payment_id::text, 2), ',' order by payment_id), '') from public.list_proof_purge(1000)
    where kind = 'expired' and payment_id::text like 'd0000000-0000-0000-0000-0000000000%' $f$) $$;
select is(pg_temp.expired(), '01,05,06,09,11,12',
  'listed: 61 days, settled and not_refunded refunds, a group whose latest end is 61 days, rejected, cancelled-booking rejected');
select is(pg_temp.q($$ select path from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000001' $$),
  'b0000000-0000-0000-0000-000000000001/e94-1.png', 'an expired row carries the payment''s storage_path');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000002' $$),
  '0', 'a booking that ended 59 days ago is not listed');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000003' $$),
  '0', 'a pending proof is not listed whatever its age');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000004' $$),
  '0', 'a proof with an owed refund is not listed');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000005' $$),
  '1', 'a proof with a settled refund is listed');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000006' $$),
  '1', 'a proof with a not_refunded refund is listed');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000007' $$),
  '0', 'a group with one court 61 days ago and another 30 days ago is not listed');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000009' $$),
  '1', 'a group with every court past 60 days is listed');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000013' $$),
  '0', 'a payment with no proof file is not listed');

-- Orphans
select is(pg_temp.q($$ select coalesce(string_agg(path, ',' order by path), '') from public.list_proof_purge(1000)
  where kind = 'orphan' and path like 'e94-%' $$), 'e94-orphan-old/a.png',
  'an unreferenced proof object older than 24 hours is an orphan; a newer one is not');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000)
  where kind = 'orphan' and path = 'b0000000-0000-0000-0000-000000000001/e94-1.png' $$), '0',
  'an object a payment points to is not an orphan');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000)
  where kind = 'orphan' and payment_id is not null $$), '0', 'orphan rows have no payment_id');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(2) $$), '2', 'p_limit caps the total rows');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1) $$), '1', 'p_limit 1 returns one row');

-- Access: service_role only
set local role anon;
select throws_ok($$ select * from public.list_proof_purge(10) $$, '42501', null, 'anon cannot list_proof_purge');
select throws_ok($$ select public.finish_proof_purge(array['d0000000-0000-0000-0000-000000000001']::uuid[]) $$, '42501', null, 'anon cannot finish_proof_purge');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
select throws_ok($$ select * from public.list_proof_purge(10) $$, '42501', null, 'a player cannot list_proof_purge');
select throws_ok($$ select public.finish_proof_purge(array['d0000000-0000-0000-0000-000000000001']::uuid[]) $$, '42501', null, 'a player cannot finish_proof_purge');
select set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
select throws_ok($$ select * from public.list_proof_purge(10) $$, '42501', null, 'a venue admin cannot list_proof_purge');
select throws_ok($$ select public.finish_proof_purge(array['d0000000-0000-0000-0000-000000000001']::uuid[]) $$, '42501', null, 'a venue admin cannot finish_proof_purge');
reset role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
set local role service_role;
select lives_ok($$ select * from public.list_proof_purge(10) $$, 'service_role can list_proof_purge');
select lives_ok($$ select public.finish_proof_purge(array[]::uuid[]) $$, 'service_role can finish_proof_purge');
reset role;

-- finish_proof_purge: only payments that still qualify are cleared
select is(pg_temp.q($$ select public.finish_proof_purge(array[
  'd0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000003',
  'd0000000-0000-0000-0000-000000000004', 'd0000000-0000-0000-0000-000000000007']::uuid[])::text $$), '1',
  'finish_proof_purge clears only the qualifying payment of a mixed list (within 60 days, pending, owed refund, group still active are left)');
select is(pg_temp.q($$ select (storage_path is null)::text || ' ' || (proof_deleted_at is not null)::text || ' '
  || (abs(extract(epoch from now() - proof_deleted_at)) < 60)::text from public.payments where id = 'd0000000-0000-0000-0000-000000000001' $$),
  'true true true', 'a cleared payment has storage_path null and proof_deleted_at = now()');
select is(pg_temp.q($$ select (storage_path is null)::text || '|' || method || '|' || amount || '|' || reference_number || '|' || review_status from public.payments
  where id = 'd0000000-0000-0000-0000-000000000001' $$), 'true|gcash|500.00|REF1|approved',
  'the payment keeps its method, amount, reference number and review status');
select is(pg_temp.q($$ select count(*)::text from public.payments where id in (
  'd0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000004',
  'd0000000-0000-0000-0000-000000000007') and storage_path is not null and proof_deleted_at is null $$), '4',
  'payments that do not qualify keep their proof');
select is(pg_temp.q($$ select public.finish_proof_purge(array['d0000000-0000-0000-0000-000000000001']::uuid[])::text $$), '0',
  'an already cleared payment is left alone (0 rows)');
select is(pg_temp.q($$ select count(*)::text from public.list_proof_purge(1000) where payment_id = 'd0000000-0000-0000-0000-000000000001' $$),
  '0', 'a cleared payment is no longer listed');

select * from finish();
rollback;
