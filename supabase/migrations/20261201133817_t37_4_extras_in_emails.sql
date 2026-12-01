-- T37.4: extras in the booking emails (TASKS M37 / T37.4, SPEC §8 and §10 2026-12-01).
--   1. private.booking_extras_snapshot(ids): {extras_amount, extras} over the booking_extras of the given bookings.
--   2. private.booking_email_data gains extras_amount and extras (the booking's own rows; [] and 0 when none).
--      private.group_email_data takes both over its booking ids (in practice the lead's: T37.1 puts a checkout's extras
--      on its lead). Every email built from them (created, confirmed, rejected, cancelled, reminder, rescheduled) gets them.
--   3. create_booking inserts the booking (whose trigger queues booking_created) before its booking_extras rows, so an
--      AFTER INSERT trigger on booking_extras merges the extras into that booking's still pending booking_created row.
--      Same transaction, so the worker never sees the row without them. A group's booking_created is queued after its
--      extras (create_booking_group), so the trigger finds it already right; a sent row is never touched.
--   4. T37.1's follow-ups: the venue_extras comment cites rule 11, and booking_extras (venue_id) is indexed for the admin
--      RLS policy.
-- Additive only: emails queued before this migration have no extras keys, and the templates read that as none.

-- ---------------------------------------------------------------------------
-- 1. The extras snapshot
-- ---------------------------------------------------------------------------
create function private.booking_extras_snapshot(p_ids uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'extras_amount', coalesce(sum(be.amount), 0),
    'extras', coalesce(jsonb_agg(jsonb_build_object(
        'name',       be.name,
        'quantity',   be.quantity,
        'price',      be.price,
        'price_unit', be.price_unit,
        'amount',     be.amount
      ) order by be.created_at, be.name) filter (where be.id is not null), '[]'::jsonb)
  )
  from public.booking_extras be
  where be.booking_id = any (p_ids);
$$;
revoke all on function private.booking_extras_snapshot(uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The email snapshots: 20261120080043's booking_email_data plus the extras; 20261125052908's group_email_data
--    with the extras over the group's ids
-- ---------------------------------------------------------------------------
create or replace function private.booking_email_data(p_booking public.bookings)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'reference_code', p_booking.reference_code,
    'venue_name',     vs.name,
    'timezone',       vs.timezone,
    'court_name',     c.name,
    'sport',          c.sport,
    'starts_at',      lower(p_booking.during),
    'ends_at',        upper(p_booking.during),
    'total_amount',   p_booking.total_amount,
    'booking_fee',    p_booking.booking_fee,
    'amount_due',     p_booking.amount_due,
    'status',         p_booking.status,
    'expires_at',     p_booking.expires_at,
    'name',           p_booking.guest_name,
    'waiver_text',    p_booking.waiver_text,
    'waiver_accepted_at', p_booking.waiver_accepted_at,
    'court_id',       p_booking.court_id,
    'slots',          round(extract(epoch from upper(p_booking.during) - lower(p_booking.during)) / 3600)::integer,
    'address',        vs.address,
    'maps_url',       vs.maps_url
  ) || private.booking_extras_snapshot(array[p_booking.id])
  from public.courts c
  join public.venue_settings vs on vs.venue_id = p_booking.venue_id
  where c.id = p_booking.court_id;
$$;

create or replace function private.group_email_data(p_base public.bookings, p_ids uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.booking_email_data(p_base) || jsonb_build_object(
    'total_amount', sum(b.total_amount),
    'booking_fee',  sum(b.booking_fee),
    'amount_due',   sum(b.amount_due),
    'courts', jsonb_agg(jsonb_build_object(
        'booking_id',     b.id,
        'reference_code', b.reference_code,
        'court_name',     c.name,
        'sport',          c.sport,
        'starts_at',      lower(b.during),
        'ends_at',        upper(b.during),
        'total_amount',   b.total_amount
      ) order by lower(b.during), b.court_id)
  ) || private.booking_extras_snapshot(p_ids)
  from public.bookings b
  join public.courts c on c.id = b.court_id
  where b.id = any (p_ids);
$$;
revoke all on function private.group_email_data(public.bookings, uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Extras inserted after the booking reach its pending booking_created
-- ---------------------------------------------------------------------------
create function private.merge_extras_into_created_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.email_outbox o
  set data = o.data || private.booking_extras_snapshot(array[o.booking_id])
  where o.booking_id in (select distinct n.booking_id from new_rows n)
    and o.kind = 'booking_created'
    and o.status = 'pending';
  return null;
end;
$$;
revoke all on function private.merge_extras_into_created_email() from public, anon, authenticated, service_role;

create trigger booking_extras_merge_created_email
  after insert on public.booking_extras
  referencing new table as new_rows
  for each statement execute function private.merge_extras_into_created_email();

-- ---------------------------------------------------------------------------
-- 4. T37.1 follow-ups
-- ---------------------------------------------------------------------------
comment on table public.venue_extras is
  'Extras a venue rents or sells with a booking (T37.1, SPEC §5 rule 11). stock null = no limit; sports null = every sport.';

create index booking_extras_venue_id_idx on public.booking_extras (venue_id);
