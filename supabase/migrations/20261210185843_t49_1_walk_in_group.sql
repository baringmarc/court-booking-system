-- T49.1: create_walk_in_group (TASKS M49; SPEC §5.8, §6, §10 2026-12-11; plan approved by the user on 2026-12-11,
-- including the db:push to staging once the local pgTAP tests are green).
--
-- Staff record a walk-in on 2-6 courts (separate times allowed) as one booking group with one amount received. Expand
-- only: a new function. create_walk_in is unchanged (one court still uses it).
--   * Order: the staff check (forbidden), then walk_ins_off, then the items (invalid_input, too_many_courts), then every
--     court's slot lock in court-id order (as create_booking_group), each item through validate_booking_slot(..., true)
--     (the walk-in rules: the hour in progress counts, no booking window; a refusal names its court, detail = court id),
--     one operating date and no overlap on a court, then the name, phone, reference, method and amount checks.
--   * Inserts a booking_groups row and every booking as confirmed walk_in in start order (ties by court id); the first is
--     the lead. set_booking_fee already gives walk-ins no fee, and the email triggers already skip source = 'walk_in'.
--   * One approved payment per booking: the amount (default the sum of the server prices) split in proportion to each
--     court's price by private.split_group_amount, the remainder on the lead, so the rows add up to what was typed.

create function public.create_walk_in_group(
  p_items            jsonb,
  p_name             text,
  p_phone            text default null,
  p_method           public.payment_method default 'cash',
  p_amount           numeric default null,
  p_reference_number text default null
)
returns table (booking_group_id uuid, id uuid, reference_code text, court_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_admin      uuid := auth.uid();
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
  v_court      uuid;
  v_day        date;
  v_name       text := nullif(trim(p_name), '');
  v_phone      text := nullif(trim(p_phone), '');
  v_reference  text := nullif(trim(p_reference_number), '');
  v_amount     numeric;
  v_group      uuid;
  v_id         uuid;
  v_ref        text;
  v_constraint text;
  v_msg        text;
  v_hint       text;
  i            integer;
  k            integer;
begin
  if v_admin is null or not private.is_any_venue_admin() then
    raise exception 'Only staff can record walk-ins.' using errcode = 'P0001', hint = 'forbidden';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose the courts and times again.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  v_count := jsonb_array_length(p_items);

  begin
    select array_agg(case when jsonb_typeof(t.e) = 'object' then (t.e ->> 'court_id')::uuid end order by t.ord),
           array_agg(case when jsonb_typeof(t.e) = 'object' then (t.e ->> 'start')::timestamptz end order by t.ord),
           array_agg(case when jsonb_typeof(t.e) = 'object' then (t.e ->> 'slots')::integer end order by t.ord)
      into v_courts, v_starts, v_slots
    from jsonb_array_elements(p_items) with ordinality as t(e, ord);
  exception when others then
    raise exception 'Choose the courts and times again.' using errcode = 'P0001', hint = 'invalid_input';
  end;

  -- Every named court exists and belongs to one venue (the venue is the courts', never an argument), and the caller is
  -- staff there.
  select count(distinct c.id), count(distinct c.venue_id), (array_agg(c.venue_id))[1]
    into v_found, v_venues, v_venue
  from public.courts c where c.id = any (v_courts);
  if v_found = 0 or v_found <> (select count(distinct x) from unnest(v_courts) as x where x is not null) or v_venues <> 1 then
    raise exception 'Choose courts from one venue.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  if not private.is_venue_admin(v_venue) then
    raise exception 'Only staff can record walk-ins.' using errcode = 'P0001', hint = 'forbidden';
  end if;

  -- T18.3: refused while Plotline has walk-ins off for this venue, before any item or slot check.
  if not coalesce((select s.walk_ins_enabled from public.venue_settings s where s.venue_id = v_venue), false) then
    raise exception 'Walk-ins are off for this venue.' using errcode = 'P0001', hint = 'walk_ins_off';
  end if;

  if v_count > 6 then
    raise exception 'You can record up to 6 courts in one walk-in.' using errcode = 'P0001', hint = 'too_many_courts';
  end if;
  if v_count < 2 then
    raise exception 'Choose at least two courts for one walk-in group.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  for i in 1..v_count loop
    if v_courts[i] is null or v_starts[i] is null or v_slots[i] is null then
      raise exception 'Choose the courts and times again.' using errcode = 'P0001', hint = 'invalid_input';
    end if;
  end loop;

  -- Serialize with open play sessions and other bookings on every court, in a fixed order (sorted court id), so two
  -- groups that share courts can't deadlock.
  for v_court in select distinct x from unnest(v_courts) as x order by x loop
    perform private.lock_court_slots(v_court);
  end loop;

  -- Validate every item with the walk-in rules; a failing one names its court (message) and gives its id (detail).
  for i in 1..v_count loop
    v_names := array_append(v_names, (select c.name from public.courts c where c.id = v_courts[i]));
    begin
      v_durings := array_append(v_durings, private.validate_booking_slot(v_courts[i], v_starts[i], v_slots[i], true));
      -- An active booking already there (a stale hold doesn't count: it is expired below) refuses the whole group
      -- before the customer checks, naming the court.
      if exists (
        select 1 from public.bookings b
        where b.court_id = v_courts[i]
          and b.during && v_durings[i]
          and (b.status in ('payment_submitted', 'confirmed') or (b.status = 'pending_payment' and b.expires_at > now()))
      ) then
        raise exception 'That court is already booked for part of this time.' using errcode = 'P0001', hint = 'slot_unavailable';
      end if;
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
      raise exception 'Choose courts on one date for one walk-in.' using errcode = 'P0001', hint = 'invalid_input';
    end if;
  end loop;
  for i in 1..v_count - 1 loop
    for k in i + 1..v_count loop
      if v_courts[i] = v_courts[k] and v_durings[i] && v_durings[k] then
        raise exception 'Two of the chosen times overlap on %.', v_names[i] using errcode = 'P0001', hint = 'invalid_input';
      end if;
    end loop;
  end loop;

  -- The customer and the payment: the same rules as create_walk_in.
  if v_name is null then
    raise exception 'Enter the customer''s name.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  if length(v_name) > 100 or length(v_phone) > 30 or length(v_reference) > 100 then
    raise exception 'Name, phone or reference is too long.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  if p_method is null then
    raise exception 'Choose how the customer paid.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  for i in 1..v_count loop
    v_prices := array_append(v_prices, private.range_price(v_courts[i], v_durings[i]));
  end loop;
  v_amount := round(coalesce(p_amount, (select sum(x) from unnest(v_prices) as x)), 2);
  if v_amount < 0 or v_amount > 1000000 then
    raise exception 'Enter the amount received.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  -- Lazy expiry (as create_walk_in): release overlapping stale holds first.
  for i in 1..v_count loop
    update public.bookings b
    set status = 'expired'
    where b.court_id = v_courts[i]
      and b.status = 'pending_payment'
      and b.expires_at <= now()
      and b.during && v_durings[i];
  end loop;

  insert into public.booking_groups (venue_id) values (v_venue) returning booking_groups.id into v_group;

  -- Insert in start order (ties by court id): the first booking is the lead.
  select array_agg(g.i order by v_starts[g.i], v_courts[g.i]) into v_order from generate_series(1, v_count) as g(i);
  foreach k in array v_order loop
    for attempt in 1..5 loop
      begin
        insert into public.bookings as b (
          reference_code, court_id, user_id, guest_name, guest_phone,
          during, total_amount, status, source, created_by, booking_group_id
        ) values (
          private.new_reference_code(), v_courts[k], null, v_name, v_phone,
          v_durings[k], v_prices[k], 'confirmed', 'walk_in', v_admin, v_group
        )
        returning b.id, b.reference_code into v_id, v_ref;
        exit;
      exception
        when exclusion_violation then
          raise exception '%: That court is already booked for part of this time.', v_names[k]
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

  -- One approved payment per booking; the parts add up to exactly v_amount, the remainder on the lead.
  insert into public.payments (
    booking_id, method, amount, reference_number, recorded_by,
    review_status, reviewed_by, reviewed_at
  )
  select s.booking_id, p_method, s.part, v_reference, v_admin, 'approved', v_admin, now()
  from private.split_group_amount(v_group, v_amount, v_ids[1]) as s;

  -- v_ids and v_refs are in insertion order, so the lead comes first.
  return query
  select v_group, v_ids[n], v_refs[n], v_courts[v_order[n]]
  from generate_series(1, v_count) as n
  order by n;
end;
$$;
revoke all on function public.create_walk_in_group(jsonb, text, text, public.payment_method, numeric, text) from public, anon, authenticated;
grant execute on function public.create_walk_in_group(jsonb, text, text, public.payment_method, numeric, text) to authenticated;
