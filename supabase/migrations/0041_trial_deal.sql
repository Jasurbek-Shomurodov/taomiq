-- Trial deal: a percent off the price per day of the trial duration, switched on and off by the owner in Settings.
-- Plan: docs/plans/trial-deals.md, slice 1.
--
-- Additive only. No row, column, policy or grant is changed or dropped; one function is replaced with the identical
-- signature and outputs:
--   1. New trigger settings_check_trial_deal on public.settings (before insert or update; existing rows are not
--      re-checked). It checks only the key trial_deal and leaves every other key alone (the catalogue and finance keys
--      keep their own checks from 0015 and 0017). The value must be a JSON object with exactly three keys:
--        enabled       a JSON boolean
--        percent_off   a JSON whole number 5..90
--        ends_on       JSON null (until switched off), or a string "YYYY-MM-DD" that is a real calendar day: the last
--                      day of the deal, inclusive, Tashkent date
--      A refused value raises bad_setting (23514), like the other settings checks; the Settings action shows it as
--      "invalid".
--   2. One new row in public.settings, trial_deal = {"enabled": false, "percent_off": 20, "ends_on": null}, inserted
--      only when missing (on conflict do nothing). Off: nothing changes on the site or in any price until the owner
--      switches it on. It is public like every non-finance setting (0001 "public read settings"; 0015's restrictive
--      policy covers finance_* keys only): the site shows the deal. Writes stay owner only (0003 "staff write
--      settings"), and the audit trigger of 0019 (settings_audit) already records every key, this one included.
--   3. New function private.trial_deal_pct(p_is_trial): the percent off that applies now, or 0. 0 unless the duration
--      is the trial and the deal is switched on with its last day today or later in Tashkent. Stable, not callable by
--      clients (called by order_plan_price, inside submit_order and staff_create_order).
--   4. private.order_plan_price(uuid, int) (0018) is replaced with CREATE OR REPLACE, the same signature, outputs,
--      errors and grants: the duration's is_trial is read with its markup, and the price per day becomes
--        round(base × (100 + markup) × (100 − deal) / 10 000 000) × 1 000   (half up, exact numeric arithmetic)
--      which, with deal = 0, is exactly the 0018 formula round(base × (100 + markup) / 100 000) × 1 000. Same rule as
--      pricePerDay(base, markup, dealPct) in src/lib/data/types.ts. Orders already placed keep their stored price.

-- ---------- 1. value check ----------

create or replace function private.check_trial_deal_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_text text;
begin
  if new.key <> 'trial_deal' then
    return new;
  end if;

  -- Separate ifs, not one OR: SQL does not promise the order in which OR's operands are evaluated, and
  -- jsonb_object_keys and the int cast fail on a value the earlier test would have refused.
  if jsonb_typeof(new.value) <> 'object' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  if (select count(*) from jsonb_object_keys(new.value)) <> 3
     or not (new.value ?& array['enabled', 'percent_off', 'ends_on']) then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;

  if jsonb_typeof(new.value -> 'enabled') <> 'boolean' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;

  -- A whole number written without a fraction or exponent ("20", not "20.0"), 5..90.
  if jsonb_typeof(new.value -> 'percent_off') <> 'number' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  if (new.value ->> 'percent_off') !~ '^[0-9]{1,2}$' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  if (new.value ->> 'percent_off')::int not between 5 and 90 then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;

  if jsonb_typeof(new.value -> 'ends_on') = 'null' then
    return new;
  end if;
  if jsonb_typeof(new.value -> 'ends_on') <> 'string' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  v_text := new.value ->> 'ends_on';
  if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  begin
    -- A real day only: 2026-02-30 either fails the cast or comes back as another day.
    if to_char(v_text::date, 'YYYY-MM-DD') <> v_text then
      raise exception 'bad_setting' using errcode = '23514', detail = new.key;
    end if;
  exception
    when datetime_field_overflow or invalid_datetime_format then
      raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end;

  return new;
end;
$$;

revoke all on function private.check_trial_deal_setting() from public;

create trigger settings_check_trial_deal
  before insert or update on public.settings
  for each row execute function private.check_trial_deal_setting();

-- ---------- 2. the row, off ----------

insert into public.settings (key, value) values
  ('trial_deal', '{"enabled": false, "percent_off": 20, "ends_on": null}')
on conflict (key) do nothing;

-- ---------- 3. the percent that applies now ----------
-- Defensive about the stored value although the trigger checks it: anything unexpected is no deal (0), never an error
-- that would stop an order.

create or replace function private.trial_deal_pct(p_is_trial boolean)
returns int
language plpgsql
stable
set search_path = ''
as $$
declare
  v_deal jsonb;
  v_pct int;
  v_ends text;
begin
  if p_is_trial is not true then
    return 0;
  end if;

  select s.value into v_deal from public.settings s where s.key = 'trial_deal';
  if v_deal is null
     or jsonb_typeof(v_deal) <> 'object'
     or v_deal -> 'enabled' is distinct from 'true'::jsonb
     or jsonb_typeof(v_deal -> 'percent_off') is distinct from 'number'
     or (v_deal ->> 'percent_off') !~ '^[0-9]{1,2}$' then
    return 0;
  end if;
  v_pct := (v_deal ->> 'percent_off')::int;
  if v_pct not between 5 and 90 then
    return 0;
  end if;

  if jsonb_typeof(v_deal -> 'ends_on') = 'string' then
    v_ends := v_deal ->> 'ends_on';
    if v_ends !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return 0;
    end if;
    begin
      if v_ends::date < (now() at time zone 'Asia/Tashkent')::date then
        return 0;
      end if;
    exception
      when datetime_field_overflow or invalid_datetime_format then
        return 0;
    end;
  elsif v_deal ? 'ends_on' and jsonb_typeof(v_deal -> 'ends_on') <> 'null' then
    return 0;
  end if;

  return v_pct;
end;
$$;

revoke all on function private.trial_deal_pct(boolean) from public;

-- ---------- 4. shared plan and price rule, with the deal ----------
-- The plan of an order and its price per day. Raises invalid_variant (no such level, or it or its program is
-- inactive) or invalid_days (no such duration). Same rule as pricePerDay() in src/lib/data/types.ts:
-- base * (100 + markup) * (100 - deal) / 10 000, rounded half up to the nearest 1,000 UZS (exact numeric arithmetic);
-- deal is private.trial_deal_pct(is_trial), 0 for every duration but an active trial.
create or replace function private.order_plan_price(
  p_variant_id uuid,
  p_days int,
  out program_name text,
  out kcal int,
  out price_per_day int
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_base_price int;
  v_markup numeric;
  v_is_trial boolean;
  v_deal int;
begin
  select p.name, v.kcal, v.price_per_day
    into program_name, kcal, v_base_price
  from public.program_variants v
  join public.programs p on p.id = v.program_id
  where v.id = p_variant_id and v.active and p.active;
  if not found then
    raise exception 'invalid_variant';
  end if;

  select d.markup_pct, d.is_trial into v_markup, v_is_trial from public.durations d where d.days = p_days;
  if not found then
    raise exception 'invalid_days';
  end if;

  v_deal := private.trial_deal_pct(v_is_trial);
  price_per_day := (round(v_base_price * (100 + v_markup) * (100 - v_deal) / 10000000.0) * 1000)::int;
end;
$$;

revoke all on function private.order_plan_price(uuid, int) from public;
