-- T55.1 Players and guests cancel only unpaid bookings (M55; SPEC §4, §6 cancel_booking, §10 2026-12-21).
-- Venue clients said a player's late cancel frees a slot too late for anyone else to book it. For every venue, the owner
-- and guest paths of cancel_booking now cancel only a live unpaid hold (`pending_payment` with expires_at > now()), and
-- for a group only when every active court is one; a `payment_submitted` or `confirmed` booking is refused with the new
-- hint payment_sent. There is no cutoff on these paths any more: the hold's own expiry is the limit (the user's call), so
-- a hold that outlasts its start (create_booking doesn't cap expires_at at the start) can still be released, which frees
-- only the hours not yet started. The admin path is unchanged. venue_settings.cancel_cutoff_hours stays (column, default,
-- check) but is no longer read: the production frontend reads it until T55.2 is live; dropping it is a later step.
--
-- Same signature, so the existing grants (anon, authenticated; 20261030034635) are kept. The body is the one from
-- 20261125043704_t33_1_booking_groups.sql with only the owner and guest branch changed.

create or replace function public.cancel_booking(
  p_booking_id uuid default null, p_reference_code text default null, p_token text default null, p_reason text default null
)
returns public.booking_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := auth.uid();
  v_guest       boolean := p_token is not null;
  v_admin       boolean := false;
  v_booking     public.bookings;
  v_reason      text := nullif(trim(p_reason), '');
  v_group       uuid;
  v_targets     uuid[];
begin
  if length(v_reason) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = 'P0001', hint = 'invalid_input';
  end if;

  -- A booking of a group: lock the whole group first, in id order, so two group operations can't deadlock.
  -- Every miss below (unknown, wrong token, not yours) still gives the same answer.
  if v_guest then
    select b.booking_group_id into v_group from public.bookings b
    where b.reference_code = upper(trim(coalesce(p_reference_code, '')))
      and private.guest_token_matches(b.id, p_token);
  elsif p_booking_id is not null and v_uid is not null then
    select b.booking_group_id into v_group from public.bookings b
    where b.id = p_booking_id and (b.user_id = v_uid or private.is_venue_admin(b.venue_id));
  end if;
  if v_group is not null then
    perform private.lock_booking_group_rows(v_group);
  end if;

  -- Find and lock the booking. Every miss (unknown, wrong token, not yours) gives the same answer.
  if v_guest then
    select b.* into v_booking from public.bookings b
    where b.reference_code = upper(trim(coalesce(p_reference_code, '')))
      and private.guest_token_matches(b.id, p_token)
    for update;
  elsif p_booking_id is not null and v_uid is not null then
    select b.* into v_booking from public.bookings b
    where b.id = p_booking_id and (b.user_id = v_uid or private.is_venue_admin(b.venue_id))
    for update;
    v_admin := v_booking.id is not null and private.is_venue_admin(v_booking.venue_id);
  end if;
  if v_booking.id is null then
    raise exception 'Booking not found.' using errcode = 'P0001', hint = 'not_found';
  end if;

  -- Which bookings this cancels. A single booking: itself. A group: staff cancel one court once every active court is
  -- confirmed, and every active court while it is unpaid (one payment covers them all, so a partial cancel would leave
  -- money without a refund record); a player or guest cancels every active court.
  if v_booking.booking_group_id is null
     or (v_admin and not exists (
       select 1 from public.bookings g
       where g.booking_group_id = v_booking.booking_group_id
         and (g.status = 'payment_submitted' or (g.status = 'pending_payment' and g.expires_at > now()))
     )) then
    v_targets := array[v_booking.id];
  else
    select coalesce(array_agg(g.id order by g.id), '{}') into v_targets
    from public.bookings g
    where g.booking_group_id = v_booking.booking_group_id
      and (g.status in ('payment_submitted', 'confirmed') or (g.status = 'pending_payment' and g.expires_at > now()));
  end if;

  -- Only effectively active bookings hold a slot; a stale hold is already expired (SPEC §10).
  if v_booking.booking_group_id is not null and not v_admin then
    if cardinality(v_targets) = 0 then
      raise exception 'This booking can no longer be cancelled.' using errcode = 'P0001', hint = 'not_cancellable';
    end if;
  elsif not (v_booking.status in ('payment_submitted', 'confirmed')
             or (v_booking.status = 'pending_payment' and v_booking.expires_at > now())) then
    raise exception 'This booking can no longer be cancelled.' using errcode = 'P0001', hint = 'not_cancellable';
  end if;

  if v_admin then
    if now() >= upper(v_booking.during) then
      raise exception 'This booking has already ended.' using errcode = 'P0001', hint = 'booking_ended';
    end if;
    if v_reason is null then
      raise exception 'Give a reason so the player knows why.' using errcode = 'P0001', hint = 'reason_required';
    end if;
  elsif exists (
    -- T55.1: a player or guest cancels only while every booking it would cancel is a live unpaid hold. Once payment is
    -- sent (a proof waiting for review, or confirmed) the venue moves or cancels it. No cutoff: the hold's expiry is the
    -- limit, and a lapsed hold was already refused above.
    select 1 from public.bookings b
    where b.id = any (v_targets)
      and not (b.status = 'pending_payment' and b.expires_at > now())
  ) then
    raise exception 'This booking can''t be cancelled online once payment is sent. Contact the venue to change your time.'
      using errcode = 'P0001', hint = 'payment_sent';
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = now(),
      cancel_reason = v_reason,
      cancelled_by = case when v_guest then null else v_uid end,
      cancelled_by_venue = v_admin
  where id = any (v_targets);

  return 'cancelled'::public.booking_status;
end;
$$;

comment on column public.venue_settings.cancel_cutoff_hours is
  'Unused since T55.1 (M55): cancel_booking no longer applies a player cutoff (players and guests cancel only unpaid holds). Kept until the frontend that reads it is gone.';
