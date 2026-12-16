-- T51.1 Default payment instructions (SPEC §10 2026-12-16).
-- Every venue starts with Plotline's default payment instructions, which the owner can edit freely,
-- and instructions are no longer a setup checklist item or a publish requirement.

-- 1. New venues: create_venue doesn't name the column, so the default reaches every new row (like waiver_text).
alter table public.venue_settings
  alter column payment_instructions
  set default 'Send your payment to one of the accounts above, then upload a screenshot of your receipt below.';

-- 2. Existing venues whose instructions are blank get the default too.
update public.venue_settings
set payment_instructions = 'Send your payment to one of the accounts above, then upload a screenshot of your receipt below.'
where btrim(payment_instructions) = '';

-- 3. The checklist drops the payment_instructions item, so ready (and publish_venue, which reads it) no longer needs it.
--    Same signature, so the existing grants (authenticated only) are kept.
create or replace function public.venue_setup_status(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_courts boolean;
  v_rates boolean;
  v_hours boolean;
  v_payment_account boolean;
  v_photos boolean;
  v_items jsonb;
begin
  if not (select private.is_venue_admin(p_venue_id)) then
    raise exception 'Only this venue''s admins can read its setup.' using errcode = 'P0001', hint = 'not_venue_admin';
  end if;

  select exists (select 1 from public.courts where venue_id = p_venue_id and is_active) into v_courts;
  select v_courts and not exists (
    select 1 from public.courts where venue_id = p_venue_id and is_active and default_hourly_rate <= 0
  ) into v_rates;
  select case when coalesce((select schedule_v2_active from public.venue_schedule_state where venue_id = p_venue_id), false)
    then exists (select 1 from public.courts c cross join generate_series(0, 6) d
      cross join lateral private.effective_open_periods(p_venue_id, c.id, current_date + d) ep
      where c.venue_id = p_venue_id and c.is_active)
    else exists (select 1 from public.operating_hours where venue_id = p_venue_id and not is_closed) end into v_hours;
  select exists (
    select 1 from public.venue_payment_accounts where venue_id = p_venue_id and btrim(account_number) <> ''
  ) into v_payment_account;
  select exists (select 1 from public.court_photos where venue_id = p_venue_id) into v_photos;

  v_items := jsonb_build_array(
    jsonb_build_object('key', 'courts', 'label', 'Add at least one active court', 'required', true, 'done', v_courts),
    jsonb_build_object('key', 'rates', 'label', 'Set a rate above zero on every active court', 'required', true, 'done', v_rates),
    jsonb_build_object('key', 'hours', 'label', 'Open on at least one day', 'required', true, 'done', v_hours),
    jsonb_build_object('key', 'payment', 'label', 'Add a payment account with an account number', 'required', true, 'done', v_payment_account),
    jsonb_build_object('key', 'photos', 'label', 'Add court photos', 'required', false, 'done', v_photos)
  );

  return jsonb_build_object(
    'items', v_items,
    'ready', v_courts and v_rates and v_hours and v_payment_account
  );
end;
$$;
