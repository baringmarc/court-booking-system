-- T37.1: venue extras and booking extras (TASKS M37 / T37.1, SPEC §5 rule 13, §6, §10 2026-12-01). Plan approved by the user
-- on 2026-12-01: venue admins write venue_extras directly through RLS (as court_rates and amenities); an extra's stock follows
-- the checkout's carrying booking while it is active, over the hours of the checkout's active bookings.
--   1. public.venue_extras: a venue's extras (paddle, balls, trainer), priced per hour or per booking, an optional stock limit,
--      the sports it's offered for. At most 20 per venue. A used extra can't be deleted (extra_in_use).
--   2. public.booking_extras: the copies taken at booking time (name, price, unit, quantity, amount), on the checkout's one
--      booking or its group's lead. Written only by create_booking and create_booking_group.
--   3. bookings.extras_amount, and amount_due = total_amount + extras_amount + booking_fee (same name and type, so every reader
--      of amount_due, the PayMongo amount check, the proof split, proof_target and the earnings, includes the extras).
--   4. Helpers: private.checkout_span (the hours played), private.assert_extra_stock, private.price_checkout_extras.
--   5. A stock re-check when a carrying checkout's hours change (reschedule_booking's whole move and its continuations).
--   6. create_booking and create_booking_group gain p_extras jsonb default null (replaced, never overloaded: PGRST203).
--   7. get_guest_booking gains extras_amount and extras, and its booking_group gains both.
-- Expand-safe: the deployed frontend calls create_booking and create_booking_group by named arguments without p_extras, and
-- reads amount_due by name.

-- ---------------------------------------------------------------------------
-- 1. venue_extras
-- ---------------------------------------------------------------------------
create table public.venue_extras (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references public.venues (id) on delete cascade,
  name        text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  price       numeric(10, 2) not null check (price >= 0),
  price_unit  text not null check (price_unit in ('per_hour', 'per_booking')),
  stock       integer check (stock between 1 and 999),
  sports      public.sport[] check (cardinality(sports) > 0),
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint venue_extras_venue_id_id_key unique (venue_id, id)
);
create unique index venue_extras_venue_name_key on public.venue_extras (venue_id, lower(name));

comment on table public.venue_extras is
  'Extras a venue rents or sells with a booking (T37.1, SPEC §5 rule 13). stock null = no limit; sports null = every sport.';
comment on column public.venue_extras.stock is 'How many exist at a time (null = no limit), checked against overlapping checkouts.';
comment on column public.venue_extras.price_unit is 'per_hour: price x quantity x the hours played; per_booking: price x quantity.';

alter table public.venue_extras enable row level security;
revoke all on public.venue_extras from anon, authenticated;
grant select on public.venue_extras to anon, authenticated;
grant insert, update, delete on public.venue_extras to authenticated;

create policy "Anyone can read active extras of visible venues" on public.venue_extras for select to anon, authenticated
  using (active and venue_id in (select v.id from public.venues v));
create policy "Venue admins can read their extras" on public.venue_extras for select to authenticated
  using ((select private.is_venue_admin(venue_id)));
create policy "Venue admins can insert extras" on public.venue_extras for insert to authenticated
  with check ((select private.is_venue_admin(venue_id)));
create policy "Venue admins can update extras" on public.venue_extras for update to authenticated
  using ((select private.is_venue_admin(venue_id))) with check ((select private.is_venue_admin(venue_id)));
create policy "Venue admins can delete extras" on public.venue_extras for delete to authenticated
  using ((select private.is_venue_admin(venue_id)));

-- At most 20 extras per venue. The venue's count is serialized with an advisory lock so two inserts can't both pass.
create function private.venue_extras_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('venue_extras:' || new.venue_id::text, 0));
  if (select count(*) from public.venue_extras x where x.venue_id = new.venue_id and x.id <> new.id) >= 20 then
    raise exception 'A venue can have up to 20 extras.' using errcode = 'P0001', hint = 'too_many_extras';
  end if;
  return new;
end;
$$;
revoke all on function private.venue_extras_cap() from public, anon, authenticated;
create trigger venue_extras_cap before insert or update of venue_id on public.venue_extras
  for each row execute function private.venue_extras_cap();

-- ---------------------------------------------------------------------------
-- 2. booking_extras
-- ---------------------------------------------------------------------------
create table public.booking_extras (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null,
  booking_id  uuid not null,
  extra_id    uuid not null,
  name        text not null,
  price       numeric(10, 2) not null check (price >= 0),
  price_unit  text not null check (price_unit in ('per_hour', 'per_booking')),
  quantity    integer not null check (quantity between 1 and 20),
  amount      numeric(10, 2) not null check (amount >= 0),
  created_at  timestamptz not null default now(),
  constraint booking_extras_booking_fkey foreign key (venue_id, booking_id)
    references public.bookings (venue_id, id) on delete cascade,
  constraint booking_extras_extra_fkey foreign key (venue_id, extra_id)
    references public.venue_extras (venue_id, id) on delete restrict,
  constraint booking_extras_booking_extra_key unique (booking_id, extra_id)
);
create index booking_extras_extra_id_idx on public.booking_extras (extra_id);

comment on table public.booking_extras is
  'A checkout''s extras, copied at booking time (T37.1), on its one booking or its group''s lead. Written only by the booking RPCs.';

alter table public.booking_extras enable row level security;
revoke all on public.booking_extras from anon, authenticated;
grant select on public.booking_extras to authenticated;

create policy "Players read the extras of their own bookings" on public.booking_extras for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and b.user_id = (select auth.uid())));
create policy "Venue admins read their venue's booking extras" on public.booking_extras for select to authenticated
  using ((select private.is_venue_admin(venue_id)));

-- A used extra can't be deleted: say so instead of the bare foreign key error. Only a direct delete is checked
-- (pg_trigger_depth() = 1); the foreign key still refuses any other path.
create function private.venue_extra_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() = 1 and exists (select 1 from public.booking_extras be where be.extra_id = old.id) then
    raise exception 'Turn it off instead.' using errcode = 'P0001', hint = 'extra_in_use',
      detail = 'Bookings already include this extra.';
  end if;
  return old;
end;
$$;
revoke all on function private.venue_extra_in_use() from public, anon, authenticated;
create trigger venue_extras_in_use before delete on public.venue_extras
  for each row execute function private.venue_extra_in_use();

-- ---------------------------------------------------------------------------
-- 3. bookings.extras_amount and amount_due
-- ---------------------------------------------------------------------------
alter table public.bookings add column extras_amount numeric(10, 2) not null default 0 check (extras_amount >= 0);
comment on column public.bookings.extras_amount is
  'The checkout''s extras (T37.1), on its one booking or its group''s lead; 0 elsewhere. Part of amount_due.';
-- Postgres 17: change the generated expression in place (same name, type and not null), so nothing that reads it changes.
alter table public.bookings alter column amount_due set expression as (total_amount + extras_amount + booking_fee);
comment on column public.bookings.amount_due is
  'What the player pays: total_amount (the court price) + extras_amount + booking_fee.';

-- ---------------------------------------------------------------------------
-- 4. Helpers
-- ---------------------------------------------------------------------------
-- A booking that holds its slot right now: confirmed, proof submitted, or a hold not past expires_at.
create function private.booking_holds_slot(p_status public.booking_status, p_expires_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_status in ('confirmed', 'payment_submitted')
      or (p_status = 'pending_payment' and p_expires_at > now());
$$;
revoke all on function private.booking_holds_slot(public.booking_status, timestamptz) from public, anon, authenticated;

-- The hours played of the checkout a carrying booking belongs to: the union of the times of its active bookings (the booking
-- or its group, plus the continuations a reschedule split off), overlapping hours counted once. Empty when none is active.
create function private.checkout_span(p_carrier uuid)
returns tstzmultirange
language sql
stable
set search_path = ''
as $$
  with base as (
    select m.id
    from public.bookings c
    join public.bookings m on m.id = c.id or (c.booking_group_id is not null and m.booking_group_id = c.booking_group_id)
    where c.id = p_carrier
  )
  select coalesce(range_agg(b.during), '{}'::tstzmultirange)
  from public.bookings b
  where (b.id in (select id from base) or b.parent_booking_id in (select id from base))
    and private.booking_holds_slot(b.status, b.expires_at);
$$;
revoke all on function private.checkout_span(uuid) from public, anon, authenticated;

-- Refuses (extra_unavailable) when p_quantity of an extra with a stock limit doesn't fit at some instant of p_span, next to
-- the other active checkouts using it. Locks the extra's row first, so two checkouts can't both take the last one. The
-- caller locks in extra-id order, after the court locks.
create function private.assert_extra_stock(p_extra uuid, p_quantity integer, p_span tstzmultirange, p_exclude_carrier uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_extra public.venue_extras;
  v_used  integer;
begin
  select * into v_extra from public.venue_extras x where x.id = p_extra for update;
  if v_extra.stock is null or isempty(p_span) then
    return;
  end if;
  -- The usage only rises at the start of a range, so its maximum over p_span is at one of these starts.
  with uses as (
    select be.quantity, private.checkout_span(be.booking_id) as span
    from public.booking_extras be
    join public.bookings cb on cb.id = be.booking_id
    where be.extra_id = p_extra
      and be.booking_id is distinct from p_exclude_carrier
      and private.booking_holds_slot(cb.status, cb.expires_at)
  ), overlapping as (
    select u.quantity, u.span from uses u where u.span && p_span
  ), points as (
    select lower(r) as t from overlapping o, unnest(o.span) r
    union
    select lower(r) from unnest(p_span) r
  )
  select coalesce(max((select coalesce(sum(o.quantity), 0) from overlapping o where o.span @> p.t)), 0)::integer
    into v_used
  from points p
  where p_span @> p.t;

  if v_used + p_quantity > v_extra.stock then
    raise exception 'Sorry, % is fully booked at that time.', v_extra.name
      using errcode = 'P0001', hint = 'extra_unavailable', detail = v_extra.id::text;
  end if;
end;
$$;
revoke all on function private.assert_extra_stock(uuid, integer, tstzmultirange, uuid) from public, anon, authenticated;

-- Checks and prices a checkout's extras list (p_extras: [{extra_id, quantity}], null or [] for none) for courts p_courts of
-- venue p_venue over the hours played p_span. The server sets every amount: per_hour = price x quantity x hours played,
-- per_booking = price x quantity. Stock is checked here (rows locked in extra-id order).
create function private.price_checkout_extras(p_venue uuid, p_courts uuid[], p_span tstzmultirange, p_extras jsonb)
returns table (extra_id uuid, name text, price numeric, price_unit text, quantity integer, amount numeric)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_ids    uuid[];
  v_qtys   integer[];
  v_sports public.sport[];
  v_hours  numeric;
  v_extra  public.venue_extras;
  i        integer;
begin
  if p_extras is null or p_extras = '[]'::jsonb then
    return;
  end if;
  if jsonb_typeof(p_extras) <> 'array' or jsonb_array_length(p_extras) > 20 then
    raise exception 'Choose the extras again.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  begin
    select array_agg((t.e ->> 'extra_id')::uuid order by t.ord), array_agg((t.e ->> 'quantity')::integer order by t.ord)
      into v_ids, v_qtys
    from jsonb_array_elements(p_extras) with ordinality as t(e, ord);
  exception when others then
    raise exception 'Choose the extras again.' using errcode = 'P0001', hint = 'invalid_input';
  end;
  for i in 1..cardinality(v_ids) loop
    if v_ids[i] is null or v_qtys[i] is null then
      raise exception 'Choose the extras again.' using errcode = 'P0001', hint = 'invalid_input';
    end if;
    if v_qtys[i] not between 1 and 20 then
      raise exception 'Choose 1 to 20 of each extra.' using errcode = 'P0001', hint = 'invalid_input';
    end if;
  end loop;
  if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    raise exception 'Add each extra once, with its quantity.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  select array_agg(distinct c.sport) into v_sports from public.courts c where c.id = any (p_courts);
  select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) / 3600 into v_hours from unnest(p_span) r;

  -- In extra-id order, so the stock locks are always taken in one order.
  for i in select g.i from generate_series(1, cardinality(v_ids)) g(i) order by v_ids[g.i] loop
    select * into v_extra from public.venue_extras x where x.id = v_ids[i];
    if not found or v_extra.venue_id <> p_venue or not v_extra.active
       or (v_extra.sports is not null and not (v_extra.sports && v_sports)) then
      raise exception '%', coalesce(case when found and v_extra.venue_id = p_venue then v_extra.name end, 'That extra')
                           || ' is not available for this booking.'
        using errcode = 'P0001', hint = 'invalid_input';
    end if;
    perform private.assert_extra_stock(v_extra.id, v_qtys[i], p_span, null);
    return query select v_extra.id, v_extra.name, v_extra.price, v_extra.price_unit, v_qtys[i],
      round(v_extra.price * v_qtys[i] * case when v_extra.price_unit = 'per_hour' then v_hours else 1 end, 2);
  end loop;
end;
$$;
revoke all on function private.price_checkout_extras(uuid, uuid[], tstzmultirange, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Stock re-check when a checkout with extras changes its hours
-- ---------------------------------------------------------------------------
-- reschedule_booking moves a booking (update of during) or splits it (shortens the booking, inserts a continuation whose
-- parent is the root). Either way the checkout's hours played change, so its extras with a stock limit are checked again.
-- A new checkout has no booking_extras yet when its bookings are inserted, so this does nothing for it.
create function private.recheck_checkout_extras()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_carrier uuid;
  v_span    tstzmultirange;
  r         record;
begin
  select be.booking_id into v_carrier
  from public.booking_extras be
  join public.bookings cb on cb.id = be.booking_id
  where be.booking_id in (
      new.id,
      new.parent_booking_id,
      (select bg.lead_booking_id from public.booking_groups bg where bg.id = new.booking_group_id),
      (select bg.lead_booking_id from public.bookings p join public.booking_groups bg on bg.id = p.booking_group_id
       where p.id = new.parent_booking_id)
    )
    and private.booking_holds_slot(cb.status, cb.expires_at)
  limit 1;
  if v_carrier is null then
    return null;
  end if;

  v_span := private.checkout_span(v_carrier);
  for r in
    select be.extra_id, be.quantity
    from public.booking_extras be join public.venue_extras x on x.id = be.extra_id
    where be.booking_id = v_carrier and x.stock is not null
    order by be.extra_id
  loop
    perform private.assert_extra_stock(r.extra_id, r.quantity, v_span, v_carrier);
  end loop;
  return null;
end;
$$;
revoke all on function private.recheck_checkout_extras() from public, anon, authenticated;

create trigger bookings_recheck_extras_on_move after update of during on public.bookings
  for each row when (old.during is distinct from new.during) execute function private.recheck_checkout_extras();
create trigger bookings_recheck_extras_on_continuation after insert on public.bookings
  for each row when (new.parent_booking_id is not null) execute function private.recheck_checkout_extras();

-- ---------------------------------------------------------------------------
-- 6a. create_booking: same body as 20261120080043 plus p_extras (a new argument: drop and recreate, same grants)
-- ---------------------------------------------------------------------------
drop function public.create_booking(uuid, timestamptz, integer, text, text, text, boolean, text);

CREATE FUNCTION public.create_booking(p_court_id uuid, p_start timestamp with time zone, p_slots integer, p_guest_name text DEFAULT NULL::text, p_guest_email text DEFAULT NULL::text, p_guest_phone text DEFAULT NULL::text, p_waiver_accepted boolean DEFAULT false, p_rebook_of_reference text DEFAULT NULL::text, p_extras jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(id uuid, reference_code text, guest_token text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_uid        uuid := auth.uid();
  v_settings   public.venue_settings;
  v_during     tstzrange;
  v_name       text;
  v_email      text;
  v_phone      text;
  v_token      text;
  v_hash       bytea;
  v_price      numeric;
  v_id         uuid;
  v_ref        text;
  v_constraint text;
  v_waiver     text;
  v_venue      uuid;
  v_rebook_of  uuid;
  v_extras     jsonb;
  v_extras_amt numeric;
begin
  -- Serialize with open play sessions on this court; validate_booking_slot then checks a fresh snapshot.
  perform private.lock_court_slots(p_court_id);
  -- The venue is the court's, never an argument. An unknown court falls through to validate_booking_slot.
  select c.venue_id into v_venue from public.courts c where c.id = p_court_id;
  if v_venue is not null then
    perform private.assert_venue_active(v_venue);
  end if;
  v_during := private.validate_booking_slot(p_court_id, p_start, p_slots, false);
  select * into v_settings from public.venue_settings vs where vs.venue_id = v_venue;

  -- Who is booking. user_id always comes from the session, never from arguments.
  if v_uid is not null then
    select p.full_name, p.phone into v_name, v_phone from public.profiles p where p.id = v_uid;
    select u.email into v_email from auth.users u where u.id = v_uid;
    v_name := coalesce(nullif(trim(p_guest_name), ''), nullif(trim(v_name), ''), 'Player');
    v_phone := coalesce(nullif(trim(p_guest_phone), ''), nullif(trim(v_phone), ''));
  else
    v_name := nullif(trim(p_guest_name), '');
    v_email := lower(nullif(trim(p_guest_email), ''));
    -- The phone is optional (T11.17); the bookings trigger normalizes it or refuses it (invalid_phone).
    v_phone := nullif(trim(p_guest_phone), '');
    if v_name is null or v_email is null then
      raise exception 'Please enter your name and email.' using errcode = 'P0001', hint = 'invalid_guest';
    end if;
    if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'Please enter a valid email address.' using errcode = 'P0001', hint = 'invalid_guest';
    end if;
    -- Shown once to the guest; only its hash is stored.
    v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
    v_hash := sha256(convert_to(v_token, 'UTF8'));
  end if;

  if length(v_name) > 100 or length(v_email) > 254 or length(v_phone) > 30 then
    raise exception 'Name, email or phone is too long.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  -- The venue's waiver (T11.19): when it isn't blank the booking needs its acceptance, and keeps a copy of the text.
  if btrim(v_settings.waiver_text) <> '' then
    if not coalesce(p_waiver_accepted, false) then
      raise exception 'Please read and accept the waiver to book.' using errcode = 'P0001', hint = 'waiver_required';
    end if;
    v_waiver := v_settings.waiver_text;
  end if;

  -- Same time next week (T30.2): the original's reference code, looked up in this venue only. An unknown, blank or
  -- other-venue code leaves rebooked_from null and never fails the booking (a stale link still books). The code is
  -- only a record; it grants nothing.
  if nullif(trim(p_rebook_of_reference), '') is not null then
    select r.id into v_rebook_of
    from public.bookings r
    where r.venue_id = v_venue and r.reference_code = upper(trim(p_rebook_of_reference));
  end if;

  v_price := private.range_price(p_court_id, v_during);

  -- The checkout's extras (T37.1): checked, priced and stock-checked on the server, after the court lock.
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), coalesce(sum(x.amount), 0)
    into v_extras, v_extras_amt
  from private.price_checkout_extras(v_venue, array[p_court_id], tstzmultirange(v_during), p_extras) x;

  -- Lazy expiry: the exclusion constraint can't see expires_at, so release overlapping stale holds.
  -- Same rule as get_availability: a hold is expired once expires_at <= now().
  update public.bookings b
  set status = 'expired'
  where b.court_id = p_court_id
    and b.status = 'pending_payment'
    and b.expires_at <= now()
    and b.during && v_during;

  for attempt in 1..5 loop
    begin
      insert into public.bookings as b (
        reference_code, court_id, user_id, guest_name, guest_email, guest_phone,
        during, total_amount, status, source, guest_token_hash, expires_at, waiver_text, waiver_accepted_at,
        rebooked_from, extras_amount
      ) values (
        private.new_reference_code(), p_court_id, v_uid, v_name, v_email, v_phone,
        v_during, v_price, 'pending_payment', 'online', v_hash,
        now() + make_interval(mins => v_settings.payment_hold_minutes),
        v_waiver, case when v_waiver is not null then now() end,
        v_rebook_of, v_extras_amt
      )
      returning b.id, b.reference_code into v_id, v_ref;
      exit;
    exception
      when exclusion_violation then
        raise exception 'Sorry, that time was just booked. Please pick another slot.'
          using errcode = 'P0001', hint = 'slot_unavailable';
      when foreign_key_violation then
        raise exception 'This court is not available for booking.' using errcode = 'P0001', hint = 'court_inactive';
      when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        if v_constraint <> 'bookings_reference_code_key' or attempt = 5 then
          raise;
        end if;
    end;
  end loop;

  insert into public.booking_extras (venue_id, booking_id, extra_id, name, price, price_unit, quantity, amount)
  select v_venue, v_id, (e ->> 'extra_id')::uuid, e ->> 'name', (e ->> 'price')::numeric, e ->> 'price_unit',
         (e ->> 'quantity')::integer, (e ->> 'amount')::numeric
  from jsonb_array_elements(v_extras) e;

  return query select v_id, v_ref, v_token;
end;
$function$;

revoke all on function public.create_booking(uuid, timestamptz, integer, text, text, text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_booking(uuid, timestamptz, integer, text, text, text, boolean, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6b. create_booking_group: same body as 20261125052908 plus p_extras (drop and recreate, same grants)
-- ---------------------------------------------------------------------------
drop function public.create_booking_group(jsonb, text, text, text, boolean);

create function public.create_booking_group(
  p_items            jsonb,
  p_guest_name       text default null,
  p_guest_email      text default null,
  p_guest_phone      text default null,
  p_waiver_accepted  boolean default false,
  p_extras           jsonb default null
)
returns table (booking_group_id uuid, id uuid, reference_code text, court_id uuid, guest_token text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid        uuid := auth.uid();
  v_count      integer;
  v_courts     uuid[];
  v_starts     timestamptz[];
  v_slots      integer[];
  v_names      text[] := '{}';
  v_durings    tstzrange[] := '{}';
  v_prices     numeric[] := '{}';
  v_ids        uuid[] := '{}';
  v_refs       text[] := '{}';
  v_order      integer[];
  v_found      integer;
  v_venues     integer;
  v_venue      uuid;
  v_settings   public.venue_settings;
  v_court      uuid;
  v_day        date;
  v_name       text;
  v_email      text;
  v_phone      text;
  v_token      text;
  v_hash       bytea;
  v_waiver     text;
  v_expires    timestamptz;
  v_group      uuid;
  v_id         uuid;
  v_ref        text;
  v_constraint text;
  v_msg        text;
  v_hint       text;
  v_extras     jsonb;
  v_extras_amt numeric;
  v_span       tstzmultirange;
  i            integer;
  k            integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Choose the courts and times again.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count > 6 then
    raise exception 'You can book up to 6 courts in one checkout.' using errcode = 'P0001', hint = 'too_many_courts';
  end if;
  if v_count < 2 then
    raise exception 'Choose at least two courts for one checkout.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  begin
    select array_agg((t.e ->> 'court_id')::uuid order by t.ord),
           array_agg((t.e ->> 'start')::timestamptz order by t.ord),
           array_agg((t.e ->> 'slots')::integer order by t.ord)
      into v_courts, v_starts, v_slots
    from jsonb_array_elements(p_items) with ordinality as t(e, ord);
  exception when others then
    raise exception 'Choose the courts and times again.' using errcode = 'P0001', hint = 'invalid_input';
  end;
  for i in 1..v_count loop
    if v_courts[i] is null or v_starts[i] is null or v_slots[i] is null then
      raise exception 'Choose the courts and times again.' using errcode = 'P0001', hint = 'invalid_input';
    end if;
  end loop;

  -- Every court exists and belongs to one venue (the venue is the courts', never an argument).
  select count(distinct c.id), count(distinct c.venue_id), (array_agg(c.venue_id))[1]
    into v_found, v_venues, v_venue
  from public.courts c where c.id = any (v_courts);
  if v_found <> (select count(distinct x) from unnest(v_courts) as x) or v_venues <> 1 then
    raise exception 'Choose courts from one venue.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  perform private.assert_venue_active(v_venue);

  -- Serialize with open play sessions and other bookings on every court, in a fixed order (sorted court id), so two
  -- group checkouts that share courts can't deadlock.
  for v_court in select distinct x from unnest(v_courts) as x order by x loop
    perform private.lock_court_slots(v_court);
  end loop;

  select * into v_settings from public.venue_settings vs where vs.venue_id = v_venue;

  -- Validate every item; a failing one names its court (message) and gives the court id (detail) for the UI.
  for i in 1..v_count loop
    v_names := array_append(v_names, (select c.name from public.courts c where c.id = v_courts[i]));
    begin
      v_durings := array_append(v_durings, private.validate_booking_slot(v_courts[i], v_starts[i], v_slots[i], false));
    exception when others then
      get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
      raise exception '%: %', v_names[i], v_msg
        using errcode = 'P0001', hint = coalesce(nullif(v_hint, ''), 'invalid_input'), detail = v_courts[i]::text;
    end;
  end loop;

  -- One operating date, and no two items overlapping on a court.
  v_day := private.operating_day_of(v_venue, v_courts[1], v_starts[1]);
  for i in 2..v_count loop
    if private.operating_day_of(v_venue, v_courts[i], v_starts[i]) is distinct from v_day then
      raise exception 'Choose courts on one date for one checkout.' using errcode = 'P0001', hint = 'invalid_input';
    end if;
  end loop;
  for i in 1..v_count - 1 loop
    for k in i + 1..v_count loop
      if v_courts[i] = v_courts[k] and v_durings[i] && v_durings[k] then
        raise exception 'Two of the chosen times overlap on %.', v_names[i] using errcode = 'P0001', hint = 'invalid_input';
      end if;
    end loop;
  end loop;

  -- Who is booking: the same rules as create_booking. user_id always comes from the session.
  if v_uid is not null then
    select p.full_name, p.phone into v_name, v_phone from public.profiles p where p.id = v_uid;
    select u.email into v_email from auth.users u where u.id = v_uid;
    v_name := coalesce(nullif(trim(p_guest_name), ''), nullif(trim(v_name), ''), 'Player');
    v_phone := coalesce(nullif(trim(p_guest_phone), ''), nullif(trim(v_phone), ''));
  else
    v_name := nullif(trim(p_guest_name), '');
    v_email := lower(nullif(trim(p_guest_email), ''));
    v_phone := nullif(trim(p_guest_phone), '');
    if v_name is null or v_email is null then
      raise exception 'Please enter your name and email.' using errcode = 'P0001', hint = 'invalid_guest';
    end if;
    if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'Please enter a valid email address.' using errcode = 'P0001', hint = 'invalid_guest';
    end if;
    -- One token for the whole group, shown once; every booking stores its hash.
    v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
    v_hash := sha256(convert_to(v_token, 'UTF8'));
  end if;

  if length(v_name) > 100 or length(v_email) > 254 or length(v_phone) > 30 then
    raise exception 'Name, email or phone is too long.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  if btrim(v_settings.waiver_text) <> '' then
    if not coalesce(p_waiver_accepted, false) then
      raise exception 'Please read and accept the waiver to book.' using errcode = 'P0001', hint = 'waiver_required';
    end if;
    v_waiver := v_settings.waiver_text;
  end if;

  for i in 1..v_count loop
    v_prices := array_append(v_prices, private.range_price(v_courts[i], v_durings[i]));
    -- Lazy expiry (as create_booking): the exclusion constraint can't see expires_at.
    update public.bookings b
    set status = 'expired'
    where b.court_id = v_courts[i]
      and b.status = 'pending_payment'
      and b.expires_at <= now()
      and b.during && v_durings[i];
  end loop;

  -- One extras list for the whole checkout (T37.1), priced over its hours played (overlapping hours counted once).
  select range_agg(dd) into v_span from unnest(v_durings) dd;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), coalesce(sum(x.amount), 0)
    into v_extras, v_extras_amt
  from private.price_checkout_extras(v_venue, v_courts, v_span, p_extras) x;

  -- One hold for the whole group.
  v_expires := now() + make_interval(mins => v_settings.payment_hold_minutes);

  insert into public.booking_groups (venue_id) values (v_venue) returning booking_groups.id into v_group;

  -- Insert in start order (ties by court id): the first booking is the lead and carries the one booking fee.
  select array_agg(g.i order by v_starts[g.i], v_courts[g.i]) into v_order from generate_series(1, v_count) as g(i);
  foreach k in array v_order loop
    for attempt in 1..5 loop
      begin
        insert into public.bookings as b (
          reference_code, court_id, user_id, guest_name, guest_email, guest_phone,
          during, total_amount, status, source, guest_token_hash, expires_at, waiver_text, waiver_accepted_at,
          booking_group_id, extras_amount
        ) values (
          private.new_reference_code(), v_courts[k], v_uid, v_name, v_email, v_phone,
          v_durings[k], v_prices[k], 'pending_payment', 'online', v_hash, v_expires,
          v_waiver, case when v_waiver is not null then now() end,
          v_group, case when cardinality(v_ids) = 0 then v_extras_amt else 0 end
        )
        returning b.id, b.reference_code into v_id, v_ref;
        exit;
      exception
        when exclusion_violation then
          raise exception '%: Sorry, that time was just booked. Please pick another slot.', v_names[k]
            using errcode = 'P0001', hint = 'slot_unavailable', detail = v_courts[k]::text;
        when foreign_key_violation then
          raise exception '%: This court is not available for booking.', v_names[k]
            using errcode = 'P0001', hint = 'court_inactive', detail = v_courts[k]::text;
        when unique_violation then
          get stacked diagnostics v_constraint = constraint_name;
          if v_constraint <> 'bookings_reference_code_key' or attempt = 5 then
            raise;
          end if;
      end;
    end loop;
    v_ids := array_append(v_ids, v_id);
    v_refs := array_append(v_refs, v_ref);
    if cardinality(v_ids) = 1 then
      update public.booking_groups bg set lead_booking_id = v_id where bg.id = v_group;
    end if;
  end loop;

  -- The checkout's extras go on the lead (T37.1), as the booking fee does.
  insert into public.booking_extras (venue_id, booking_id, extra_id, name, price, price_unit, quantity, amount)
  select v_venue, v_ids[1], (e ->> 'extra_id')::uuid, e ->> 'name', (e ->> 'price')::numeric, e ->> 'price_unit',
         (e ->> 'quantity')::integer, (e ->> 'amount')::numeric
  from jsonb_array_elements(v_extras) e;

  -- T33.2: the group's one booking_created, now that every court exists.
  perform private.queue_group_created_email(v_group);

  -- v_ids and v_refs are in insertion order, so the lead comes first.
  return query
  select v_group, v_ids[n], v_refs[n], v_courts[v_order[n]], v_token
  from generate_series(1, v_count) as n
  order by n;
end;
$$;
revoke all on function public.create_booking_group(jsonb, text, text, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.create_booking_group(jsonb, text, text, text, boolean, jsonb) to anon, authenticated, service_role;

-- One booked extra as the player sees it (T37.1): the copies taken at booking time, never the extra's id.
create function private.booking_extra_json(p_row public.booking_extras)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('name', p_row.name, 'quantity', p_row.quantity, 'price', p_row.price,
                            'price_unit', p_row.price_unit, 'amount', p_row.amount);
$$;
revoke all on function private.booking_extra_json(public.booking_extras) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. get_guest_booking: same body as 20261125043704 plus extras_amount and extras (new result columns: drop and
--    recreate, same grants)
-- ---------------------------------------------------------------------------
-- recreate, same grants).
drop function public.get_guest_booking(text, text);

create function public.get_guest_booking(p_reference_code text, p_token text)
returns table (
  id uuid, reference_code text, court_id uuid, court_name text, sport public.sport,
  slot_start timestamptz, slot_end timestamptz, status public.booking_status, total_amount numeric,
  expires_at timestamptz, rejection_count smallint, guest_name text, guest_email text, created_at timestamptz,
  payment_instructions text, payments jsonb, cancelled_at timestamptz, cancel_reason text, cancelled_by_venue boolean,
  parent_reference_code text, continuations jsonb, changes jsonb, booking_fee numeric, amount_due numeric,
  waiver_text text, waiver_accepted_at timestamptz, refund jsonb, booking_group jsonb,
  extras_amount numeric, extras jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select
    b.id, b.reference_code, b.court_id, c.name, c.sport,
    lower(b.during), upper(b.during),
    -- Effective status: a hold past its expiry is expired even before the sweep runs.
    case when b.status = 'pending_payment' and b.expires_at <= now()
         then 'expired'::public.booking_status else b.status end,
    b.total_amount, b.expires_at, b.rejection_count, b.guest_name, b.guest_email, b.created_at,
    vs.payment_instructions,
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'method', p.method, 'amount', p.amount, 'reference_number', p.reference_number,
               'submitted_at', p.submitted_at, 'review_status', p.review_status,
               'reviewed_at', p.reviewed_at, 'review_note', p.review_note, 'paid_with', p.paid_with
             ) order by p.submitted_at)
      from public.payments p where p.booking_id = b.id
    ), '[]'::jsonb),
    b.cancelled_at, b.cancel_reason, b.cancelled_by_venue,
    (select r.reference_code from public.bookings r where r.id = b.parent_booking_id),
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'reference_code', m.reference_code, 'court_name', mc.name,
               'slot_start', lower(m.during), 'slot_end', upper(m.during), 'status', m.status
             ) order by lower(m.during))
      from public.bookings m join public.courts mc on mc.id = m.court_id
      where m.parent_booking_id = b.id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'old_court_name', oc.name, 'old_start', lower(ch.old_during), 'old_end', upper(ch.old_during),
               'new_court_name', nc.name, 'new_start', lower(ch.new_during), 'new_end', upper(ch.new_during),
               'continuation_reference', (select m.reference_code from public.bookings m where m.id = ch.continuation_id),
               'reason', ch.reason, 'changed_at', ch.changed_at
             ) order by ch.changed_at)
      from public.booking_changes ch
      join public.courts oc on oc.id = ch.old_court_id
      join public.courts nc on nc.id = ch.new_court_id
      where ch.booking_id = b.id or ch.continuation_id = b.id
         or ch.booking_id in (select m.id from public.bookings m where m.parent_booking_id = b.id)
    ), '[]'::jsonb),
    b.booking_fee, b.amount_due,
    b.waiver_text, b.waiver_accepted_at,
    -- The player's view of the booking's refund (T30.5): never the staff note or who recorded it.
    private.refund_player_json(b.id),
    -- The whole checkout (T33.1): every court of the group, null for a single-court booking.
    case when b.booking_group_id is null then null else (
      select jsonb_build_object(
        'id', b.booking_group_id,
        'lead_reference_code', coalesce(
          (select l.reference_code from public.booking_groups bg join public.bookings l on l.id = bg.lead_booking_id
           where bg.id = b.booking_group_id),
          (array_agg(g.reference_code order by lower(g.during), g.court_id))[1]
        ),
        'total_amount', sum(g.total_amount),
        'booking_fee', sum(g.booking_fee),
        'extras_amount', sum(g.extras_amount),
        'amount_due', sum(g.amount_due),
        'extras', coalesce((
          select jsonb_agg(private.booking_extra_json(gx) order by gx.name)
          from public.booking_extras gx join public.bookings gb on gb.id = gx.booking_id
          where gb.booking_group_id = b.booking_group_id
        ), '[]'::jsonb),
        'bookings', jsonb_agg(jsonb_build_object(
          'reference_code', g.reference_code, 'court_name', gc.name, 'sport', gc.sport,
          'slot_start', lower(g.during), 'slot_end', upper(g.during),
          'status', case when g.status = 'pending_payment' and g.expires_at <= now()
                         then 'expired'::public.booking_status else g.status end,
          'total_amount', g.total_amount, 'booking_fee', g.booking_fee, 'amount_due', g.amount_due,
          'refund', private.refund_player_json(g.id)
        ) order by lower(g.during), gc.name)
      )
      from public.bookings g join public.courts gc on gc.id = g.court_id
      where g.booking_group_id = b.booking_group_id
    ) end,
    -- The extras this booking carries (T37.1): a group's are on its lead, so the other courts show 0 and [].
    b.extras_amount,
    coalesce((
      select jsonb_agg(private.booking_extra_json(x) order by x.name)
      from public.booking_extras x where x.booking_id = b.id
    ), '[]'::jsonb)
  from public.bookings b
  join public.courts c on c.id = b.court_id
  join public.venue_settings vs on vs.venue_id = b.venue_id
  where b.reference_code = upper(trim(p_reference_code))
    and private.guest_token_matches(b.id, p_token)
    and greatest(
          upper(b.during),
          coalesce((select max(upper(m.during)) from public.bookings m where m.parent_booking_id = b.id), upper(b.during))
        ) + interval '30 days' > now();

  if not found then
    raise exception 'Booking not found. Check that you opened the full link from your confirmation.'
      using errcode = 'P0001', hint = 'not_found';
  end if;
end;
$$;
revoke all on function public.get_guest_booking(text, text) from public;
grant execute on function public.get_guest_booking(text, text) to anon, authenticated, service_role;
