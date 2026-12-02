-- T38.2: checkout requires a mobile number (SPEC §10 2026-12-02). create_booking and create_booking_group refuse a
-- booking whose resolved phone (the guest's p_guest_phone, or a player's argument or profile phone) is null or blank,
-- with P0001 hint phone_required. Same bodies, arguments, defaults and grants as 20261201091744_t37_1_extras.sql
-- otherwise. create_walk_in is unchanged (phone optional) and bookings.guest_phone stays nullable (no backfill).

CREATE OR REPLACE FUNCTION public.create_booking(p_court_id uuid, p_start timestamp with time zone, p_slots integer, p_guest_name text DEFAULT NULL::text, p_guest_email text DEFAULT NULL::text, p_guest_phone text DEFAULT NULL::text, p_waiver_accepted boolean DEFAULT false, p_rebook_of_reference text DEFAULT NULL::text, p_extras jsonb DEFAULT NULL::jsonb)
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
    -- The phone is required (T38.2, checked below); the bookings trigger normalizes it or refuses it (invalid_phone).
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

  -- A mobile number is required at checkout (T38.2): the guest's, or a player's argument or profile phone.
  -- Before the waiver, extras and the court lock, so a refused request locks and writes nothing.
  if v_phone is null then
    raise exception 'Please enter your mobile number.' using errcode = 'P0001', hint = 'phone_required';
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

create or replace function public.create_booking_group(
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

  -- A mobile number is required at checkout (T38.2): the guest's, or a player's argument or profile phone.
  -- Before the waiver, extras and the court lock, so a refused request locks and writes nothing.
  if v_phone is null then
    raise exception 'Please enter your mobile number.' using errcode = 'P0001', hint = 'phone_required';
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
