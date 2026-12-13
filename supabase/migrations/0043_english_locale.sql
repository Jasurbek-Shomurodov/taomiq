-- English becomes the third site and back-office language, in place of Uzbek Cyrillic ('uzc').
-- Plan: docs/plans/english-locale.md (slice 3). Content for the new columns: 0044_english_content.sql.
--
-- NOT PURELY ADDITIVE (widening only; no row is changed, nothing is dropped for good):
--   * DROP CONSTRAINT + ADD CONSTRAINT of three check constraints, each re-added wider than before, so every
--     existing row stays valid: orders_locale_check (0005), staff_locale_check (0005), profiles_locale_check (0006).
--     Each now allows ('uz', 'uzc', 'ru', 'en'). 'uzc' stays allowed: old rows may hold it (the app reads it as 'uz').
--     A plain drop (no "if exists"), so a different constraint name fails the migration instead of leaving the old,
--     narrower check in place.
--   * Functions replaced with CREATE OR REPLACE, same signatures, same bodies except for the noted change; their
--     privileges are re-stated exactly as before:
--       public.submit_order (latest: 0027)        p_locale may be 'en' ('uzc' stays accepted: until the new code is
--                                                  live, the deployed site still sends it for its Cyrillic pages).
--       public.staff_create_order (latest: 0018)  p_locale may be 'en' ('uzc' stays accepted, as above).
--       private.check_telegram_setting (0026)     telegram_owner_locale may be "en".
--       public.program_ingredients (0036)          each item also carries name_en and category_name_en (the keys of
--                                                  0036, name_uzc and category_name_uzc included, are kept).
-- Everything else is additive: new text columns with empty defaults and new column grants. The *_uzc columns are NOT
-- dropped (that would be destructive); the app no longer reads or writes them.
--
-- DEPLOY ORDER: apply this migration BEFORE pushing the code: the new code selects and writes the *_en columns.

-- ---------- 1. catalogue text in English ----------
-- Empty means "not written yet": the English site shows the Russian text (src/lib/data/localized.ts).
-- Same limits as the *_uzc siblings: none on programs and dishes (0005), 120 for ingredients and 60 for categories
-- (0022).
alter table public.programs
  add column tagline_en text not null default '',
  add column description_en text not null default '';

alter table public.dishes
  add column name_en text not null default '',
  add column ingredients_en text not null default '';

alter table public.ingredients
  add column name_en text not null default '' check (char_length(name_en) <= 120);

alter table public.ingredient_categories
  add column name_en text not null default '' check (char_length(name_en) <= 60);

-- programs and dishes have table-level grants (0001); ingredients and categories have column grants (0022), extended
-- here to the new column exactly as name_uzc. The policies stay (who may write which row is unchanged).
grant insert (name_en) on table public.ingredients to authenticated;
grant update (name_en) on table public.ingredients to authenticated;
grant insert (name_en) on table public.ingredient_categories to authenticated;
grant update (name_en) on table public.ingredient_categories to authenticated;

-- ---------- 2. locale checks ----------
-- Widening only: drop and re-add (see the header).
alter table public.orders drop constraint orders_locale_check;
alter table public.orders add constraint orders_locale_check check (locale in ('uz', 'uzc', 'ru', 'en'));

alter table public.staff drop constraint staff_locale_check;
alter table public.staff add constraint staff_locale_check check (locale in ('uz', 'uzc', 'ru', 'en'));

alter table public.profiles drop constraint profiles_locale_check;
alter table public.profiles add constraint profiles_locale_check check (locale in ('uz', 'uzc', 'ru', 'en'));

-- ---------- 3. submit_order ----------
-- The 0027 body, security definer, search_path and grants; the only change is that p_locale may be 'en'.
create or replace function public.submit_order(
  p_variant_id uuid,
  p_days int,
  p_weekdays_only boolean,
  p_start_date date,
  p_name text,
  p_phone text,
  p_address text,
  p_window text,
  p_comment text,
  p_exclusions text,
  p_locale text,
  p_source jsonb,
  p_ip_hash text,
  p_user_id uuid default null,
  p_request_id uuid default null
)
returns table (order_number bigint, created boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Tashkent';
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_program_name text;
  v_kcal int;
  v_cutoff int;
  v_windows jsonb;
  v_earliest date;
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_address text := btrim(coalesce(p_address, ''));
  v_window text := btrim(coalesce(p_window, ''));
  v_comment text := btrim(coalesce(p_comment, ''));
  v_exclusions text := btrim(coalesce(p_exclusions, ''));
  v_weekdays_only boolean := coalesce(p_weekdays_only, false);
  v_ip_hash text := left(btrim(coalesce(p_ip_hash, '')), 128);
  v_source jsonb := '{}'::jsonb;
  v_key text;
  v_price int;
  v_user_id uuid;
  v_number bigint;
begin
  -- A retry of a submission already saved: the same order number, nothing new is checked, counted or inserted.
  -- The lock makes a second concurrent call with the same id wait for the first one's commit, then find its row.
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtext('submit_order:request:' || p_request_id::text));
    select o.number into v_number from public.orders o where o.request_id = p_request_id;
    if found then
      order_number := v_number;
      created := false;
      return next;
      return;
    end if;
  end if;

  -- Plan and price: private.order_plan_price (0018), shared with staff_create_order.
  select r.program_name, r.kcal, r.price_per_day
    into v_program_name, v_kcal, v_price
  from private.order_plan_price(p_variant_id, p_days) r;

  -- Start date, Tashkent time: tomorrow before the cutoff hour, otherwise the day after; at most 60 days ahead.
  select (s.value #>> '{}')::int into v_cutoff from public.settings s where s.key = 'order_cutoff_hour';
  v_cutoff := coalesce(v_cutoff, 14);
  v_earliest := v_today + case when extract(hour from v_now) < v_cutoff then 1 else 2 end;
  if p_start_date is null
     or p_start_date < v_earliest
     or p_start_date > v_today + 60
     or (v_weekdays_only and extract(isodow from p_start_date) in (6, 7)) then
    raise exception 'invalid_date';
  end if;

  -- Contact and delivery
  if v_phone !~ '^\+998[0-9]{9}$' then
    raise exception 'invalid_phone';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'invalid_name';
  end if;
  if char_length(v_address) not between 5 and 300 then
    raise exception 'invalid_address';
  end if;

  select s.value into v_windows from public.settings s where s.key = 'delivery_windows';
  if v_windows is null or jsonb_typeof(v_windows) <> 'array' or not (v_windows ? v_window) then
    raise exception 'invalid_window';
  end if;

  if char_length(v_comment) > 500 or char_length(v_exclusions) > 500 then
    raise exception 'too_long';
  end if;

  if p_locale is null or p_locale not in ('uz', 'uzc', 'ru', 'en') then
    raise exception 'invalid_locale';
  end if;

  -- Attribution: whitelisted keys, string values, at most 100 characters each.
  if p_source is not null and jsonb_typeof(p_source) = 'object' then
    foreach v_key in array array['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref'] loop
      if jsonb_typeof(p_source -> v_key) = 'string' then
        v_source := v_source || jsonb_build_object(v_key, left(p_source ->> v_key, 100));
      end if;
    end loop;
  end if;

  -- Account: kept only when it is a real auth user (the foreign key would otherwise fail the order).
  if p_user_id is not null then
    select u.id into v_user_id from auth.users u where u.id = p_user_id;
  end if;

  -- Abuse limits: 3 new orders per phone in 24 hours, 10 orders per connection in an hour.
  -- The locks make concurrent submissions from one phone or one connection count correctly.
  perform pg_advisory_xact_lock(hashtext('submit_order:phone:' || v_phone));
  if (
    select count(*) from public.orders o
    where o.phone = v_phone and o.status = 'new' and o.created_at > now() - interval '24 hours'
  ) >= 3 then
    raise exception 'rate_limited';
  end if;
  if v_ip_hash <> '' then
    perform pg_advisory_xact_lock(hashtext('submit_order:ip:' || v_ip_hash));
    if (
      select count(*) from public.orders o
      where o.ip_hash = v_ip_hash and o.created_at > now() - interval '1 hour'
    ) >= 10 then
      raise exception 'rate_limited';
    end if;
  end if;

  insert into public.orders (
    variant_id, program_name, kcal, days, weekdays_only, start_date, price_per_day, total,
    customer_name, phone, address, delivery_window, comment, exclusions, locale, source, ip_hash, user_id, request_id
  ) values (
    p_variant_id, v_program_name, v_kcal, p_days, v_weekdays_only, p_start_date, v_price, v_price * p_days,
    v_name, v_phone, v_address, v_window, v_comment, v_exclusions, p_locale, v_source, v_ip_hash, v_user_id, p_request_id
  )
  returning number into v_number;

  order_number := v_number;
  created := true;
  return next;
end;
$$;

revoke execute on function public.submit_order(uuid, int, boolean, date, text, text, text, text, text, text, text, jsonb, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.submit_order(uuid, int, boolean, date, text, text, text, text, text, text, text, jsonb, text, uuid, uuid)
  to service_role;

-- ---------- 4. staff_create_order ----------
-- The 0018 body, security definer, search_path and grants; the only change is that p_locale may be 'en'.
create or replace function public.staff_create_order(
  p_variant_id uuid,
  p_days int,
  p_weekdays_only boolean,
  p_start_date date,
  p_name text,
  p_phone text,
  p_address text,
  p_window text,
  p_comment text,
  p_exclusions text,
  p_staff_note text,
  p_locale text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_program_name text;
  v_kcal int;
  v_price int;
  v_windows jsonb;
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_address text := btrim(coalesce(p_address, ''));
  v_window text := btrim(coalesce(p_window, ''));
  v_comment text := btrim(coalesce(p_comment, ''));
  v_exclusions text := btrim(coalesce(p_exclusions, ''));
  v_note text := btrim(coalesce(p_staff_note, ''));
  v_weekdays_only boolean := coalesce(p_weekdays_only, false);
  v_id uuid;
  v_number bigint;
begin
  if not private.can_handle_orders() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select r.program_name, r.kcal, r.price_per_day
    into v_program_name, v_kcal, v_price
  from private.order_plan_price(p_variant_id, p_days) r;

  -- Today (Tashkent) up to 60 days ahead; a weekdays-only order starts on a weekday.
  if p_start_date is null
     or p_start_date < v_today
     or p_start_date > v_today + 60
     or (v_weekdays_only and extract(isodow from p_start_date) in (6, 7)) then
    raise exception 'invalid_date';
  end if;

  if v_phone !~ '^\+998[0-9]{9}$' then
    raise exception 'invalid_phone';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'invalid_name';
  end if;
  if char_length(v_address) not between 5 and 300 then
    raise exception 'invalid_address';
  end if;

  select s.value into v_windows from public.settings s where s.key = 'delivery_windows';
  if v_windows is null or jsonb_typeof(v_windows) <> 'array' or not (v_windows ? v_window) then
    raise exception 'invalid_window';
  end if;

  if char_length(v_comment) > 500 or char_length(v_exclusions) > 500 or char_length(v_note) > 2000 then
    raise exception 'too_long';
  end if;

  if p_locale is null or p_locale not in ('uz', 'uzc', 'ru', 'en') then
    raise exception 'invalid_locale';
  end if;

  insert into public.orders (
    status, variant_id, program_name, kcal, days, weekdays_only, start_date, price_per_day, total,
    customer_name, phone, address, delivery_window, comment, exclusions, locale, source, staff_note, created_by
  ) values (
    'confirmed', p_variant_id, v_program_name, v_kcal, p_days, v_weekdays_only, p_start_date, v_price, v_price * p_days,
    v_name, v_phone, v_address, v_window, v_comment, v_exclusions, p_locale, '{"ref": "staff"}'::jsonb, v_note,
    auth.uid()
  )
  returning id, number into v_id, v_number;

  return jsonb_build_object('id', v_id, 'number', v_number);
end;
$$;

revoke all on function public.staff_create_order(uuid, int, boolean, date, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.staff_create_order(uuid, int, boolean, date, text, text, text, text, text, text, text, text)
  to authenticated;

-- ---------- 5. check_telegram_setting ----------
-- The 0026 body; the only change is that telegram_owner_locale may be "en" ("uzc" stays accepted: the app reads a
-- stored "uzc" as "uz").
create or replace function private.check_telegram_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_item record;
begin
  if new.key not like 'telegram\_%' then
    return new;
  end if;

  if new.key = 'telegram_owner_kinds' then
    if jsonb_typeof(new.value) <> 'object' then
      raise exception 'bad_setting' using errcode = '23514', detail = new.key;
    end if;
    for v_item in select e.key, e.value from jsonb_each(new.value) as e loop
      if v_item.key not in ('finance', 'investor', 'purchase', 'order', 'payroll', 'close', 'team', 'digest')
         or jsonb_typeof(v_item.value) <> 'boolean' then
        raise exception 'bad_setting' using errcode = '23514', detail = new.key;
      end if;
    end loop;
  elsif new.key = 'telegram_owner_locale' then
    if jsonb_typeof(new.value) <> 'string' or (new.value #>> '{}') not in ('ru', 'uz', 'uzc', 'en') then
      raise exception 'bad_setting' using errcode = '23514', detail = new.key;
    end if;
  else
    raise exception 'unknown_telegram_setting' using errcode = '23514', detail = new.key;
  end if;

  return new;
end;
$$;

revoke all on function private.check_telegram_setting() from public;

-- ---------- 6. program_ingredients ----------
-- The 0036 body, security definer, search_path and grants; each item also carries name_en and category_name_en, so the
-- English program page names the ingredients in English (empty: the site shows the Russian name).
create or replace function public.program_ingredients()
returns table (
  variant_id uuid,
  items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with served as (
    -- Every menu place of an active level of an active program, with a dish the public may see.
    select m.variant_id, m.dish_id, m.weight_g
    from public.menu_items m
    join public.program_variants v on v.id = m.variant_id and v.active
    join public.programs p on p.id = v.program_id and p.active
    join public.dishes d on d.id = m.dish_id and d.active and d.archived_at is null
  ),
  used as (
    -- Per level and ingredient, the grams over the 30 days (null when no line can be weighed).
    select
      s.variant_id,
      l.ingredient_id,
      sum(private.line_grams(l.quantity, l.unit, i.piece_weight_g) * s.weight_g / c.batch_output_g) as grams
    from served s
    join public.tech_cards c on c.dish_id = s.dish_id
    join public.tech_card_lines l on l.dish_id = c.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    join public.ingredient_categories k on k.id = i.category_id
    where i.archived_at is null
      and i.show_on_site
      and k.is_food
    group by s.variant_id, l.ingredient_id
  ),
  ranked as (
    select
      u.variant_id,
      i.id as ingredient_id,
      i.name_ru,
      i.name_uz,
      i.name_uzc,
      i.name_en,
      coalesce(i.icon, k.icon) as icon,
      k.id as category_id,
      k.name_ru as category_name_ru,
      k.name_uz as category_name_uz,
      k.name_uzc as category_name_uzc,
      k.name_en as category_name_en,
      k.sort as category_sort,
      (row_number() over (partition by u.variant_id order by u.grams desc nulls last, i.name_ru, i.id))::int as rank
    from used u
    join public.ingredients i on i.id = u.ingredient_id
    join public.ingredient_categories k on k.id = i.category_id
  )
  select
    r.variant_id,
    jsonb_agg(jsonb_build_object(
      'ingredient_id', r.ingredient_id,
      'name_ru', r.name_ru,
      'name_uz', r.name_uz,
      'name_uzc', r.name_uzc,
      'name_en', r.name_en,
      'icon', r.icon,
      'category_id', r.category_id,
      'category_name_ru', r.category_name_ru,
      'category_name_uz', r.category_name_uz,
      'category_name_uzc', r.category_name_uzc,
      'category_name_en', r.category_name_en,
      'category_sort', r.category_sort,
      'rank', r.rank
    ) order by r.rank)
  from ranked r
  group by r.variant_id
  order by r.variant_id;
$$;

revoke all on function public.program_ingredients() from public;
grant execute on function public.program_ingredients() to anon, authenticated;
