-- T57.2: how many slots are free on each date, per sport, for the numbers under the public page's date strip.
-- It counts get_availability's 'free' rows, one call per date, instead of repeating its rules: the number under a date
-- and the slot grid can't disagree. Read-only, and numbers only (no names, booking ids or prices).
create function public.get_free_slot_counts(p_from date, p_to date, p_venue_slug text)
returns table(operating_date date, sport public.sport, free_slots integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_venue uuid;
begin
  -- 10 dates is the date strip's length; the cap keeps one public call from pricing a whole booking window.
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 9 then
    raise exception 'Choose 1 to 10 dates, in order.' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  v_venue := private.resolve_public_venue(p_venue_slug);

  -- Every date gets a row for every sport with an active court, so a full or closed day is 0, not missing.
  return query
  with days as (
    select p_from + i as day from generate_series(0, p_to - p_from) i
  ), sports as (
    select distinct c.sport from public.courts c where c.venue_id = v_venue and c.is_active
  ), free as (
    select d.day, c.sport, count(*)::integer as n
    from days d
    cross join lateral public.get_availability(d.day, null, p_venue_slug) a
    join public.courts c on c.id = a.court_id
    where a.status = 'free'
    group by d.day, c.sport
  )
  select d.day, s.sport, coalesce(f.n, 0)
  from days d
  cross join sports s
  left join free f on f.day = d.day and f.sport = s.sport
  order by d.day, s.sport;
end;
$$;
revoke all on function public.get_free_slot_counts(date, date, text) from public;
grant execute on function public.get_free_slot_counts(date, date, text) to anon, authenticated, service_role;
