-- T36.1: payment proof retention (SPEC §5, §6, §10 2026-11-30; TASKS M36).
-- Proof files are deleted 60 days after the booking ends (the latest end of its checkout group), unless the proof
-- still awaits review or the payment has an owed refund. Orphan files in the payment-proofs bucket (no payment points
-- to them; the nightly demo reset leaves these behind) are deleted once over 24 hours old. Files are never deleted in
-- SQL: the purge-payment-proofs Edge Function (T36.2) lists them here, removes them through the Storage API and records
-- the expired-proof deletions back here. This migration only reads storage.objects.
--   1. payments.proof_deleted_at
--   2. private.proof_retention_days() (the one place the 60 lives) and private.proof_expired(payment id)
--   3. public.list_proof_purge(p_limit) and public.finish_proof_purge(p_payment_ids): service_role only
--   4. private.kick_proof_purge() and a nightly cron job at 02:15 UTC (clear of demo-reset 00:30 and monthly-invoices 01:00)

-- 1. When the proof file was deleted. storage_path becomes null at the same time; the rest of the payment stays.
alter table public.payments add column proof_deleted_at timestamptz;
comment on column public.payments.proof_deleted_at is
  'When the proof file was deleted by the retention purge (T36.1); storage_path is null from then on.';

-- 2. Retention rule.
create function private.proof_retention_days()
returns integer
language sql
immutable
set search_path = ''
as $$ select 60 $$;
revoke all on function private.proof_retention_days() from public, anon, authenticated;

-- A payment whose proof file is due for deletion. A booking in a checkout group counts from the group's latest end.
-- Cancelled and expired bookings count from the end of the slot they had.
create function private.proof_expired(p_payment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.payments p
    join public.bookings b on b.id = p.booking_id
    where p.id = p_payment_id
      and p.storage_path is not null
      and p.review_status <> 'pending'
      and not exists (select 1 from public.refunds r where r.payment_id = p.id and r.status = 'owed')
      and coalesce(
            (select max(upper(g.during)) from public.bookings g
              where b.booking_group_id is not null and g.booking_group_id = b.booking_group_id),
            upper(b.during)
          ) < now() - make_interval(days => private.proof_retention_days())
  )
$$;
revoke all on function private.proof_expired(uuid) from public, anon, authenticated;

-- 3a. One page of files to delete: expired proofs first (oldest payment first), then orphans (oldest object first).
create function public.list_proof_purge(p_limit integer)
returns table (kind text, payment_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.kind, x.payment_id, x.path
  from (
    select 'expired'::text as kind, p.id as payment_id, p.storage_path as path, 1 as ord, p.submitted_at as at
    from public.payments p
    where p.storage_path is not null
      and p.review_status <> 'pending'
      and private.proof_expired(p.id)
    union all
    select 'orphan'::text, null::uuid, o.name, 2, o.created_at
    from storage.objects o
    where o.bucket_id = 'payment-proofs'
      and o.created_at < now() - interval '24 hours'
      and not exists (select 1 from public.payments p where p.storage_path = o.name)
  ) x
  order by x.ord, x.at, x.path
  limit greatest(coalesce(p_limit, 0), 0)
$$;
revoke all on function public.list_proof_purge(integer) from public, anon, authenticated;
grant execute on function public.list_proof_purge(integer) to service_role;

-- 3b. Records deleted proof files. Only payments that still qualify change, so a payment that went back to review,
-- gained an owed refund or was already cleared meanwhile is left alone; two overlapping runs are both safe.
create function public.finish_proof_purge(p_payment_ids uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.payments p
     set storage_path = null,
         proof_deleted_at = now()
   where p.id = any (coalesce(p_payment_ids, '{}'::uuid[]))
     and p.storage_path is not null
     and private.proof_expired(p.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.finish_proof_purge(uuid[]) from public, anon, authenticated;
grant execute on function public.finish_proof_purge(uuid[]) to service_role;

-- 4. Nightly kick of the purge-payment-proofs Edge Function. Without both vault secrets (local, e2e, any project not
-- set up yet) it does nothing and returns null.
create function private.kick_proof_purge()
returns bigint
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'proof_purge_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'proof_purge_secret';
  if nullif(v_url, '') is null or nullif(v_secret, '') is null then
    return null;
  end if;

  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', v_secret),
    timeout_milliseconds := 60000
  );
end;
$$;
revoke all on function private.kick_proof_purge() from public, anon, authenticated;

select cron.schedule('purge-payment-proofs', '15 2 * * *', 'select private.kick_proof_purge()');
