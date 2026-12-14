-- Promotions: percent-off deals the owner runs from the back office (Programs → Promotions), for chosen order lengths
-- and programs, between two Tashkent days. They replace the single trial deal of 0041.
-- Plan: docs/plans/promotions.md, slice 1.
--
-- Additive only. No row, column, policy or grant is dropped or changed, nothing existing is deleted or updated, and
-- every replaced function keeps its signature, outputs, errors, security and grants:
--   1. New table public.promotions: names in uz / ru / en, percent_off 5..90, starts_on and an optional ends_on (both
--      inclusive Tashkent days), durations (order lengths in days; empty = every length), program_ids (empty = every
--      program), active, and code / once_per_phone (unused until slice 2: a promotion with a code is never
--      applied by this migration's functions and never readable by the public). RLS on:
--        public read promotions   anon and authenticated, active rows without a code (the site shows them)
--        staff read promotions    every staff member (the back office's order form prices with them)
--        owner write promotions   insert / update / delete, owner only (private.is_owner(), as programs and durations)
--      updated_at trigger (private.set_updated_at, 0004) and an audit trigger promotions_audit (0019's pattern, area
--      catalog, subject promotions:<id>: added / changed / deleted with the fields that changed).
--   2. New columns on public.orders, all nullable or defaulted, existing rows untouched:
--        promotion_id           uuid, references promotions(id) on delete set null (index orders_promotion where set)
--        promotion_name         text, the promotion's uz name when the order was placed (history survives edits)
--        discount_pct           int not null default 0, 0..90
--        regular_price_per_day  int, the price per day without the promotion (set on every new order)
--   3. Seed: one promotion carrying over the live trial deal (settings.trial_deal, 0041), inserted only when the deal
--      applies today (private.trial_deal_pct(true) > 0: switched on, a valid percent, its last day not passed), the
--      catalogue has a trial duration and no promotion exists yet: the deal's percent, the trial's days, its last day,
--      starting today. On production (10 %, the 2-day trial, no last day) every price stays exactly what it was.
--      The trial_deal row, its check trigger and private.trial_deal_pct stay, unused (removing them is a destructive
--      cleanup for later).
--   4. New private.best_promotion(program, days, code) and private.order_quote(variant, days, code): stable,
--      search_path '', not callable by clients. order_quote raises invalid_variant / invalid_days as before and returns
--      the regular price per day, the price with the best promotion that applies today and that promotion. The rule:
--        round(base × (100 + markup) × (100 − pct) / 10 000 000) × 1 000   (half up, exact numeric arithmetic)
--      the 0041 formula, with the promotion's percent in place of the trial deal's; pricePerDay() in
--      src/lib/data/types.ts and bestPromotion() in src/lib/data/promotions.ts are the same rules.
--   5. private.order_plan_price(uuid, int) (0018, 0041): CREATE OR REPLACE, same signature, outputs and errors; now a
--      thin wrapper of order_quote.
--   6. public.submit_order (0043 body) and public.staff_create_order (0043 body): CREATE OR REPLACE, same signatures,
--      security definer, search_path and grants; they price with order_quote and store the four new order columns.

-- ---------- 1. promotions ----------

create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  -- The Uzbek name (the site's default language), then Russian and English: all three are shown on the site.
  name text not null check (char_length(btrim(name)) >= 2 and char_length(name) <= 60),
  name_ru text not null check (char_length(btrim(name_ru)) >= 2 and char_length(name_ru) <= 60),
  name_en text not null check (char_length(btrim(name_en)) >= 2 and char_length(name_en) <= 60),
  percent_off int not null check (percent_off between 5 and 90),
  starts_on date not null default ((now() at time zone 'Asia/Tashkent')::date),
  ends_on date check (ends_on is null or ends_on >= starts_on),
  -- Order lengths in days (durations.days); empty: every length. No nulls, each above 0.
  durations int[] not null default '{}'
    check (array_position(durations, null) is null and 0 < all (durations) and cardinality(durations) <= 20),
  -- Programs (programs.id); empty: every program. No nulls.
  program_ids uuid[] not null default '{}'
    check (array_position(program_ids, null) is null and cardinality(program_ids) <= 50),
  active boolean not null default true,
  -- Slice 2: a promotion typed in as a code. Upper case letters and digits.
  code text unique check (code ~ '^[A-Z0-9]{3,20}$'),
  once_per_phone boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger promotions_set_updated_at
  before update on public.promotions
  for each row execute function private.set_updated_at();

alter table public.promotions enable row level security;

revoke all on table public.promotions from anon, authenticated;
grant select on table public.promotions to anon, authenticated;
grant insert, update, delete on table public.promotions to authenticated;

create policy "public read promotions" on public.promotions
  for select to anon, authenticated
  using (active and code is null);

create policy "staff read promotions" on public.promotions
  for select to authenticated
  using ((select private.is_staff()));

create policy "owner write promotions" on public.promotions
  for all to authenticated
  using ((select private.is_owner()))
  with check ((select private.is_owner()));

-- ---------- 1b. audit (0019's pattern) ----------
-- Every add, delete and real change, with the fields a person needs to recognise the promotion. No personal data.
create or replace function private.audit_promotion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.promotions;
  v_summary jsonb;
  v_changes jsonb;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  v_summary := jsonb_build_object(
    'promotion_id', v_row.id,
    'name', v_row.name,
    'name_ru', v_row.name_ru,
    'name_en', v_row.name_en,
    'percent_off', v_row.percent_off,
    'starts_on', v_row.starts_on,
    'ends_on', v_row.ends_on,
    'durations', to_jsonb(v_row.durations),
    'programs', cardinality(v_row.program_ids),
    'active', v_row.active
  );

  if tg_op = 'INSERT' then
    perform private.write_audit('catalog', 'added', 'promotions:' || v_row.id, v_summary);
  elsif tg_op = 'DELETE' then
    perform private.write_audit('catalog', 'deleted', 'promotions:' || v_row.id, v_summary);
  else
    v_changes := private.audit_changes(
      to_jsonb(old),
      to_jsonb(new),
      array['name', 'name_ru', 'name_en', 'percent_off', 'starts_on', 'ends_on', 'durations', 'program_ids', 'active',
            'code', 'once_per_phone']
    );
    if v_changes <> '{}'::jsonb then
      perform private.write_audit(
        'catalog', 'changed', 'promotions:' || v_row.id, v_summary || jsonb_build_object('changes', v_changes)
      );
    end if;
  end if;
  return null;
end;
$$;

revoke all on function private.audit_promotion() from public, anon, authenticated;

create trigger promotions_audit
  after insert or update or delete on public.promotions
  for each row execute function private.audit_promotion();

-- ---------- 2. the promotion on an order ----------

alter table public.orders
  add column promotion_id uuid references public.promotions (id) on delete set null,
  add column promotion_name text,
  add column discount_pct int not null default 0 check (discount_pct between 0 and 90),
  add column regular_price_per_day int check (regular_price_per_day is null or regular_price_per_day >= 0);

-- The foreign key's column, so removing a promotion never scans every order.
create index orders_promotion on public.orders (promotion_id) where promotion_id is not null;

-- ---------- 3. the live trial deal, carried over ----------

insert into public.promotions (name, name_ru, name_en, percent_off, starts_on, ends_on, durations)
select
  'Sinov kunlari chegirmasi',
  'Скидка на пробные дни',
  'Trial days deal',
  private.trial_deal_pct(true),
  (now() at time zone 'Asia/Tashkent')::date,
  case when jsonb_typeof(s.value -> 'ends_on') = 'string' then (s.value ->> 'ends_on')::date end,
  array(select d.days from public.durations d where d.is_trial order by d.days)
from public.settings s
where s.key = 'trial_deal'
  and private.trial_deal_pct(true) > 0
  and exists (select 1 from public.durations d where d.is_trial)
  and not exists (select 1 from public.promotions);

-- ---------- 4. the best promotion, and the price of an order ----------

-- The promotion that applies today (Tashkent) to an order of this program and length: switched on, started, not
-- ended, covering the length and the program. Highest percent first; ties: the one that ends soonest (no last day is
-- last), then the oldest. Promotions with a code are left out (slice 2 adds them; p_code is accepted and ignored until
-- then). No row: no promotion. Anything unexpected is no promotion, never an error that would stop an order. Same rule
-- as bestPromotion() in src/lib/data/promotions.ts.
create or replace function private.best_promotion(p_program_id uuid, p_days int, p_code text default null)
returns table (promotion_id uuid, promotion_name text, discount_pct int)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
begin
  begin
    return query
      select p.id, p.name, p.percent_off
      from public.promotions p
      where p.active
        and p.code is null
        and p.percent_off between 5 and 90
        and p.starts_on <= v_today
        and (p.ends_on is null or p.ends_on >= v_today)
        and (cardinality(p.durations) = 0 or p_days = any (p.durations))
        and (cardinality(p.program_ids) = 0 or p_program_id = any (p.program_ids))
      order by p.percent_off desc, p.ends_on asc nulls last, p.created_at asc, p.id asc
      limit 1;
  exception
    when others then
      return;
  end;
end;
$$;

revoke all on function private.best_promotion(uuid, int, text) from public, anon, authenticated;

-- The plan of an order, its regular price per day and its price with the best promotion. Raises invalid_variant (no
-- such level, or it or its program is inactive) or invalid_days (no such duration), as order_plan_price did.
create or replace function private.order_quote(
  p_variant_id uuid,
  p_days int,
  p_code text default null,
  out program_name text,
  out kcal int,
  out regular_price_per_day int,
  out price_per_day int,
  out promotion_id uuid,
  out promotion_name text,
  out discount_pct int
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_program_id uuid;
  v_base_price int;
  v_markup numeric;
begin
  select p.id, p.name, v.kcal, v.price_per_day
    into v_program_id, program_name, kcal, v_base_price
  from public.program_variants v
  join public.programs p on p.id = v.program_id
  where v.id = p_variant_id and v.active and p.active;
  if not found then
    raise exception 'invalid_variant';
  end if;

  select d.markup_pct into v_markup from public.durations d where d.days = p_days;
  if not found then
    raise exception 'invalid_days';
  end if;

  select b.promotion_id, b.promotion_name, b.discount_pct
    into promotion_id, promotion_name, discount_pct
  from private.best_promotion(v_program_id, p_days, p_code) b;
  if discount_pct is null or discount_pct not between 5 and 90 then
    promotion_id := null;
    promotion_name := null;
    discount_pct := 0;
  end if;

  regular_price_per_day := (round(v_base_price * (100 + v_markup) / 100000.0) * 1000)::int;
  price_per_day := (round(v_base_price * (100 + v_markup) * (100 - discount_pct) / 10000000.0) * 1000)::int;
end;
$$;

revoke all on function private.order_quote(uuid, int, text) from public, anon, authenticated;

-- ---------- 5. order_plan_price, kept for anything that still calls it ----------
-- Same signature, outputs and errors as 0018 / 0041; the price is order_quote's (with the best promotion).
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
begin
  select q.program_name, q.kcal, q.price_per_day
    into program_name, kcal, price_per_day
  from private.order_quote(p_variant_id, p_days) q;
end;
$$;

revoke all on function private.order_plan_price(uuid, int) from public;

-- ---------- 6a. submit_order ----------
-- The 0043 body, security definer, search_path and grants; the changes: the price comes from order_quote, and the
-- promotion (id, uz name, percent) and the regular price per day are stored on the order.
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
  v_regular int;
  v_promotion_id uuid;
  v_promotion_name text;
  v_discount int;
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

  -- Plan and price: private.order_quote (0045), shared with staff_create_order.
  select q.program_name, q.kcal, q.price_per_day, q.regular_price_per_day, q.promotion_id, q.promotion_name,
         q.discount_pct
    into v_program_name, v_kcal, v_price, v_regular, v_promotion_id, v_promotion_name, v_discount
  from private.order_quote(p_variant_id, p_days) q;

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
    customer_name, phone, address, delivery_window, comment, exclusions, locale, source, ip_hash, user_id, request_id,
    promotion_id, promotion_name, discount_pct, regular_price_per_day
  ) values (
    p_variant_id, v_program_name, v_kcal, p_days, v_weekdays_only, p_start_date, v_price, v_price * p_days,
    v_name, v_phone, v_address, v_window, v_comment, v_exclusions, p_locale, v_source, v_ip_hash, v_user_id, p_request_id,
    v_promotion_id, v_promotion_name, coalesce(v_discount, 0), v_regular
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

-- ---------- 6b. staff_create_order ----------
-- The 0043 body, security definer, search_path and grants; the same changes as submit_order.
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
  v_regular int;
  v_promotion_id uuid;
  v_promotion_name text;
  v_discount int;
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

  select q.program_name, q.kcal, q.price_per_day, q.regular_price_per_day, q.promotion_id, q.promotion_name,
         q.discount_pct
    into v_program_name, v_kcal, v_price, v_regular, v_promotion_id, v_promotion_name, v_discount
  from private.order_quote(p_variant_id, p_days) q;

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
    customer_name, phone, address, delivery_window, comment, exclusions, locale, source, staff_note, created_by,
    promotion_id, promotion_name, discount_pct, regular_price_per_day
  ) values (
    'confirmed', p_variant_id, v_program_name, v_kcal, p_days, v_weekdays_only, p_start_date, v_price, v_price * p_days,
    v_name, v_phone, v_address, v_window, v_comment, v_exclusions, p_locale, '{"ref": "staff"}'::jsonb, v_note,
    auth.uid(),
    v_promotion_id, v_promotion_name, coalesce(v_discount, 0), v_regular
  )
  returning id, number into v_id, v_number;

  return jsonb_build_object('id', v_id, 'number', v_number);
end;
$$;

revoke all on function public.staff_create_order(uuid, int, boolean, date, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.staff_create_order(uuid, int, boolean, date, text, text, text, text, text, text, text, text)
  to authenticated;
