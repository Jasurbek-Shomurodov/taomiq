-- The daily cost record: once each Tashkent day has ended (the nightly run at 00:10), the database stores what that
-- day's delivered rations needed and cost (per calorie level and per ingredient), with the usual prices, tech cards and
-- 30-day menu as they stood at the end of that day. A later
-- change of a price, a recipe or a menu place does not touch a stored day. Past figures (the Usage tab now, Finance in
-- slice 3) read the record; only days not yet stored are calculated live.
-- Plan: docs/plans/cost-history.md, slice 2 (the read functions for the Finance screens of slice 3 are here too, so that
-- slice is screens only).
--
-- Additive, with ONE REPLACED FUNCTION: public.ingredient_usage (0023) is replaced (create or replace, same arguments,
-- same result keys plus new keys: used_live_from, record_start, stored_days, live_days, live_ranges, recorded_ranges).
-- Nothing in the ledger, the month close, finance_month_closes or
-- any other table, row, policy or grant is changed or dropped.
--   1. New private.cost_record_start: one row, the first day of the record (the Tashkent day this migration runs).
--      Earlier days are never recorded (decision 5 of the plan: history starts the day this ships). RLS on, no grants.
--   2. New tables, RLS on, the owner reads, no client writes at all (the server's secret key may read them, never write:
--      insert, update, delete and truncate are revoked from service_role); written only by the functions below:
--        cost_days             one row per stored day: cycle_day, rations (delivered), rations_costed (of those, the
--                              rations of levels whose ration cost was known), no_menu_rations, food_cost (Σ rations ×
--                              ration cost of the costed levels; 0 for a day without rations; null when the day had
--                              rations and none could be costed, never 0), dishes (a snapshot of every dish delivered:
--                              [{ dish_id, name_ru, name_uz, name_uzc, state, portions, grams }], state as
--                              private.tech_card_rows: ok, price, unit, empty, or none for a dish without a card),
--                              recorded_at, late (recorded after 03:00 Tashkent of the next day: the figures may hold
--                              later changes), redone_at (the owner re-recorded it, section 7)
--        cost_day_levels       per stored day and calorie level: snapshots of program_name, kcal, price_per_day,
--                              meals_per_day; menu_items (dishes on that cycle day's menu), rations, ration_cost (one
--                              ration that day, whole UZS; null when the menu is not full or a dish has no known cost,
--                              the rule of ration_costs, 0023), missing (menu dishes without a known cost)
--        cost_day_ingredients  per stored day and ingredient: snapshots of the three names, category_id and unit;
--                              quantity (numeric(18,6), in the purchase unit, the rule of ingredient_usage; kept to the
--                              millionth so a month of small daily amounts sums right, rounded to the thousandth only
--                              in outputs), unit_price (that day's usual price, null when none) and amount (the stored
--                              quantity × unit_price, whole UZS, null without a price). Managers read these quantities
--                              only through ingredient_usage.
--   3. New private functions:
--        cost_compute(from, to)      what each day of a range needed and cost, by the private rules the live functions
--                                    use (private.ration_counts, private.tech_card_rows, private.to_purchase_qty,
--                                    private.cost_of_grams, the menu and the cycle anchor): the one place the rule of
--                                    a recorded day lives, shared by the record and by the live part of
--                                    ingredient_usage, so a day stored tonight equals what the live figures say tonight
--        record_cost_day(day, late)  stores one day (nothing when it is already stored)
--        record_cost_days_at(now)    the catch-up: from the day after the latest stored one (or the first day of the
--                                    record) to yesterday (finished days only; never today), at most 62 days a call.
--                                    Days in a closed month (up to private.finance_locked_through()) are skipped, never
--                                    written: they stay unrecorded and are reported; later days are still stored
--        called_with_secret_key()    whether the API role of the request is service_role
--   4. New public.record_cost_days() (security definer): the owner (Finance calls it) or the server's secret key (the
--      nightly route /api/costs/daily); anyone else not_allowed (42501). Idempotent and safe to call twice at once (a
--      transaction-level advisory lock). Returns { recorded: [{ day, late }], through: the latest stored day, more:
--      whether days are left for the next call, skipped_closed: { from, to } of the days left unrecorded because their
--      month is closed, or null }. The schedule runs it at 00:10 Tashkent; a day is on time when stored before 03:00 of
--      the next day (a schedule may fire late within the hour), late after that.
--   5. public.ingredient_usage replaced: "used" for stored days is read from cost_day_ingredients (in the stored unit;
--      a day stored in another unit than the ingredient's unit now is left out of "used" and marks the row's
--      other_units), rations, no_menu_rations and the dishes from cost_days; only the days not stored are calculated
--      live, with private.cost_compute. New keys: used_live_from (the first counted day not read from the record;
--      kept for callers, but a period can mix stored and live days in any order, so the screens read the ranges),
--      record_start, stored_days, live_days, live_ranges [{ from, to, reason: before_history | month_closed |
--      not_recorded }] and recorded_ranges [{ from, to }].
--   6. New read functions for the Finance screens (slice 3), documented where they are defined:
--        finance_food_cost(from, to)        owner only (not_owner, 42501)
--        finance_food_cost_year(year)       owner only (not_owner, 42501)
--        ingredient_price_moves(from, to)   owners and managers (not_allowed, 42501); the effect on a ration is the
--                                           owner's only
--   7. New public.redo_cost_day() (owner only, not_owner 42501): re-records the LATEST stored day only, with the data
--      as it is now (a wrong price typed and fixed the next day), marks it redone_at and writes one audit line (area
--      finance, action changed, subject cost_days:<day>). Refused for a day in a closed month (month_closed, 55000) or
--      when nothing is stored (not_found, P0002). Older days stay frozen.
--
-- Food cost is analysis, never a second expense: nothing here writes the ledger or touches a closed month's figures.
-- Money is whole UZS (bigint), stored quantities numeric(18,6) (shown to the thousandth).
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0022, 0023 and 0034: the role check is the first statement of each public function.

-- ---------- 1. the first day of the record ----------
create table private.cost_record_start (
  id int primary key default 1 check (id = 1),
  first_day date not null
);

alter table private.cost_record_start enable row level security;
revoke all on table private.cost_record_start from public, anon, authenticated, service_role;

insert into private.cost_record_start (id, first_day) values (1, (now() at time zone 'Asia/Tashkent')::date);

-- ---------- 2a. cost_days ----------
create table public.cost_days (
  day date primary key check (day >= date '2024-01-01'),
  cycle_day int not null check (cycle_day between 1 and 30),
  rations int not null check (rations >= 0),
  rations_costed int not null check (rations_costed >= 0),
  no_menu_rations int not null check (no_menu_rations >= 0),
  food_cost bigint check (food_cost is null or food_cost >= 0),
  dishes jsonb not null default '[]'::jsonb check (jsonb_typeof(dishes) = 'array'),
  recorded_at timestamptz not null default now(),
  late boolean not null default false,
  redone_at timestamptz,
  constraint cost_days_costed_le_rations check (rations_costed <= rations and no_menu_rations <= rations),
  -- Unknown is null, never 0: null exactly when the day had rations and none of them could be costed.
  constraint cost_days_food_cost_known check ((food_cost is null) = (rations > 0 and rations_costed = 0))
);

alter table public.cost_days enable row level security;

revoke all on table public.cost_days from anon, authenticated;
grant select on table public.cost_days to authenticated;
revoke insert, update, delete, truncate on table public.cost_days from service_role;

create policy "owner reads cost days" on public.cost_days
  for select to authenticated
  using ((select private.is_owner()));

-- ---------- 2b. cost_day_levels ----------
-- variant_id carries no foreign key: the record outlives a calorie level removed later; its names are snapshots.
create table public.cost_day_levels (
  day date not null references public.cost_days (day) on delete cascade,
  variant_id uuid not null,
  program_name text not null default '',
  kcal int,
  price_per_day bigint,
  meals_per_day int,
  menu_items int not null check (menu_items >= 0),
  rations int not null check (rations > 0),
  ration_cost bigint check (ration_cost is null or ration_cost >= 0),
  missing int not null check (missing >= 0),
  primary key (day, variant_id)
);

create index cost_day_levels_variant_idx on public.cost_day_levels (variant_id, day);

alter table public.cost_day_levels enable row level security;

revoke all on table public.cost_day_levels from anon, authenticated;
grant select on table public.cost_day_levels to authenticated;
revoke insert, update, delete, truncate on table public.cost_day_levels from service_role;

create policy "owner reads cost day levels" on public.cost_day_levels
  for select to authenticated
  using ((select private.is_owner()));

-- ---------- 2c. cost_day_ingredients ----------
-- Ingredients are never deleted (archived instead, 0022), so the foreign key holds; category_id is a snapshot.
create table public.cost_day_ingredients (
  day date not null references public.cost_days (day) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id),
  name_ru text not null,
  name_uz text not null,
  name_uzc text not null default '',
  category_id uuid,
  unit text not null check (unit in ('kg', 'l', 'pcs', 'pack')),
  quantity numeric(18, 6) not null check (quantity >= 0),
  unit_price bigint check (unit_price is null or unit_price > 0),
  amount bigint check (amount is null or amount >= 0),
  primary key (day, ingredient_id)
);

create index cost_day_ingredients_ingredient_idx on public.cost_day_ingredients (ingredient_id, day);

alter table public.cost_day_ingredients enable row level security;

revoke all on table public.cost_day_ingredients from anon, authenticated;
grant select on table public.cost_day_ingredients to authenticated;
revoke insert, update, delete, truncate on table public.cost_day_ingredients from service_role;

create policy "owner reads cost day ingredients" on public.cost_day_ingredients
  for select to authenticated
  using ((select private.is_owner()));

-- ---------- 3a. private.cost_compute ----------
-- One row per day of p_from .. p_to that had delivered rations (the rule of ingredient_usage: paid, active and completed
-- orders, and the days an order cancelled after payment was delivered before its cancellation day):
--   o_day, o_cycle_day, o_rations, o_no_menu_rations (rations of a level with no menu that cycle day),
--   o_levels  [{ variant_id, program_name, kcal, price_per_day, meals_per_day, menu_items, rations, missing, cost }]
--             cost: one ration's cost, unrounded; null unless the menu is full (at least meals_per_day dishes) and
--             every dish has a known cost (the rule of ration_costs, 0023)
--   o_dishes  [{ dish_id, name_ru, name_uz, name_uzc, state, portions, grams }]
--   o_needs   [{ ingredient_id, quantity }]: in the purchase unit, to the millionth (the scale it is stored at, so a
--             live and a stored day sum to exactly the same), for the dishes whose card can be counted (state ok or
--             price: quantities need no price), the rule of private.ration_needs (0023)
-- Days without rations have no row.
create or replace function private.cost_compute(p_from date, p_to date)
returns table (
  o_day date,
  o_cycle_day int,
  o_rations int,
  o_no_menu_rations int,
  o_levels jsonb,
  o_dishes jsonb,
  o_needs jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with anchor as (
    select private.cycle_anchor() as a
  ),
  rc as materialized (
    select r.variant_id, r.day as d, r.rations as n, private.cycle_day(r.day, (select a from anchor)) as cd
    from private.ration_counts(p_from, p_to, array['paid', 'active', 'completed'], true) r
  ),
  cards as materialized (
    select * from private.tech_card_rows()
  ),
  menu as materialized (
    select rc.d, rc.variant_id, rc.n, mi.dish_id, mi.weight_g
    from rc
    join public.menu_items mi on mi.variant_id = rc.variant_id and mi.cycle_day = rc.cd
  ),
  lv as materialized (
    select
      rc.d,
      rc.variant_id,
      rc.n,
      coalesce(p.name, '') as program_name,
      v.kcal,
      v.price_per_day,
      v.meals_per_day,
      m.items,
      m.missing,
      case when v.meals_per_day is not null and m.items >= v.meals_per_day and m.missing = 0 then m.cost end as cost
    from rc
    left join public.program_variants v on v.id = rc.variant_id
    left join public.programs p on p.id = v.program_id
    cross join lateral (
      select
        count(*)::int as items,
        count(*) filter (where c.state is distinct from 'ok')::int as missing,
        sum(private.cost_of_grams(case when c.state = 'ok' then c.batch_cost end, c.batch_output_g, mi.weight_g)) as cost
      from public.menu_items mi
      left join cards c on c.dish_id = mi.dish_id
      where mi.variant_id = rc.variant_id and mi.cycle_day = rc.cd
    ) m
  ),
  dd as materialized (
    select
      x.d, x.dish_id, x.portions, x.grams, coalesce(c.state, 'none') as state, c.batch_output_g,
      ds.name_ru, ds.name_uz, ds.name_uzc
    from (
      select m.d, m.dish_id, sum(m.n)::int as portions, sum(m.n::bigint * m.weight_g)::bigint as grams
      from menu m
      group by m.d, m.dish_id
    ) x
    left join cards c on c.dish_id = x.dish_id
    left join public.dishes ds on ds.id = x.dish_id
  ),
  nd as (
    select dd.d, l.ingredient_id, round(sum(dd.grams * q.qty / dd.batch_output_g), 6) as quantity
    from dd
    join public.tech_card_lines l on l.dish_id = dd.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) q
    where dd.state in ('ok', 'price')
    group by dd.d, l.ingredient_id
  )
  select
    days.d,
    private.cycle_day(days.d, (select a from anchor)),
    (select sum(rc.n)::int from rc where rc.d = days.d),
    (select coalesce(sum(lv.n), 0)::int from lv where lv.d = days.d and lv.items = 0),
    (
      select jsonb_agg(jsonb_build_object(
        'variant_id', lv.variant_id,
        'program_name', lv.program_name,
        'kcal', lv.kcal,
        'price_per_day', lv.price_per_day,
        'meals_per_day', lv.meals_per_day,
        'menu_items', lv.items,
        'rations', lv.n,
        'missing', lv.missing,
        'cost', lv.cost
      ) order by lv.program_name, lv.kcal, lv.variant_id)
      from lv
      where lv.d = days.d
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object(
        'dish_id', dd.dish_id,
        'name_ru', coalesce(dd.name_ru, ''),
        'name_uz', coalesce(dd.name_uz, ''),
        'name_uzc', coalesce(dd.name_uzc, ''),
        'state', dd.state,
        'portions', dd.portions,
        'grams', dd.grams
      ) order by dd.grams desc, dd.dish_id), '[]'::jsonb)
      from dd
      where dd.d = days.d
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object('ingredient_id', nd.ingredient_id, 'quantity', nd.quantity)
        order by nd.ingredient_id), '[]'::jsonb)
      from nd
      where nd.d = days.d
    )
  from (select distinct rc.d from rc) days
  order by days.d;
$$;

revoke all on function private.cost_compute(date, date) from public, anon, authenticated;

-- ---------- 3b. private.record_cost_day ----------
-- Stores p_day with the data as it is now. A day already stored is left as it is (returns false). One transaction: the
-- three tables are written together or not at all. A day without delivered rations is stored too (rations 0, food
-- cost 0), so "no record" always means "not recorded", never "nothing delivered".
create or replace function private.record_cost_day(p_day date, p_late boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c record;
  v_rations int := 0;
  v_no_menu int := 0;
  v_levels jsonb := '[]'::jsonb;
  v_dishes jsonb := '[]'::jsonb;
  v_needs jsonb := '[]'::jsonb;
  v_costed int;
  v_food numeric;
begin
  if p_day is null then
    raise exception 'bad_day' using errcode = '22023';
  end if;

  select * into v_c from private.cost_compute(p_day, p_day) x where x.o_day = p_day;
  if found then
    v_rations := coalesce(v_c.o_rations, 0);
    v_no_menu := coalesce(v_c.o_no_menu_rations, 0);
    v_levels := coalesce(v_c.o_levels, '[]'::jsonb);
    v_dishes := coalesce(v_c.o_dishes, '[]'::jsonb);
    v_needs := coalesce(v_c.o_needs, '[]'::jsonb);
  end if;

  -- The food cost is the sum of the stored (rounded) ration costs × rations, so it can be checked from the levels.
  select
    coalesce(sum(l.n) filter (where l.cost is not null), 0)::int,
    sum(l.n::numeric * l.cost) filter (where l.cost is not null)
  into v_costed, v_food
  from (
    select (e ->> 'rations')::int as n, private.uzs((e ->> 'cost')::numeric) as cost
    from jsonb_array_elements(v_levels) e
  ) l;

  insert into public.cost_days (day, cycle_day, rations, rations_costed, no_menu_rations, food_cost, dishes, late)
  values (
    p_day,
    private.cycle_day(p_day, private.cycle_anchor()),
    v_rations,
    v_costed,
    v_no_menu,
    case when v_rations = 0 then 0 when v_costed = 0 then null else v_food::bigint end,
    v_dishes,
    coalesce(p_late, false)
  )
  on conflict (day) do nothing;
  if not found then
    return false;
  end if;

  insert into public.cost_day_levels (
    day, variant_id, program_name, kcal, price_per_day, meals_per_day, menu_items, rations, ration_cost, missing
  )
  select
    p_day,
    (e ->> 'variant_id')::uuid,
    coalesce(e ->> 'program_name', ''),
    (e ->> 'kcal')::int,
    (e ->> 'price_per_day')::bigint,
    (e ->> 'meals_per_day')::int,
    (e ->> 'menu_items')::int,
    (e ->> 'rations')::int,
    private.uzs((e ->> 'cost')::numeric),
    (e ->> 'missing')::int
  from jsonb_array_elements(v_levels) e;

  insert into public.cost_day_ingredients (
    day, ingredient_id, name_ru, name_uz, name_uzc, category_id, unit, quantity, unit_price, amount
  )
  select p_day, i.id, i.name_ru, i.name_uz, i.name_uzc, i.category_id, i.unit, round(n.q, 6), i.usual_price,
         private.uzs(round(n.q, 6) * i.usual_price)
  from (
    select (e ->> 'ingredient_id')::uuid as id, (e ->> 'quantity')::numeric as q
    from jsonb_array_elements(v_needs) e
  ) n
  join public.ingredients i on i.id = n.id;

  return true;
end;
$$;

revoke all on function private.record_cost_day(date, boolean) from public, anon, authenticated;

-- ---------- 3c. private.record_cost_days_at ----------
-- The catch-up as of p_now (the public function passes now(); the local tests pass other moments). Days from the day
-- after the latest stored one (or the record's first day) up to yesterday in Tashkent: finished days only, never the
-- running day. At most 62 a call (the rest on the next call). The schedule fires at 00:10; a day is late when it is
-- recorded at or after 03:00 of the next day (Tashkent), so a schedule that fires late within the hour is still on time
-- and a catch-up the next morning (the owner opening Finance) is late. Changes made between midnight and the run count
-- for the day being recorded.
-- A day in a closed month (up to private.finance_locked_through()) is never written: the catch-up starts after it, the
-- day stays unrecorded and the result names the range it skipped (skipped_closed). Later days are stored as usual.
-- The advisory lock makes a second caller wait, then find the days stored.
create or replace function private.record_cost_days_at(p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_last date := (p_now at time zone 'Asia/Tashkent')::date - 1;
  v_day date;
  v_locked date;
  v_skipped jsonb;
  v_late boolean;
  v_steps int := 0;
  v_done jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('taomiq.cost_days'));

  select max(c.day) + 1 into v_day from public.cost_days c;
  if v_day is null then
    select s.first_day into v_day from private.cost_record_start s;
  end if;
  v_day := coalesce(v_day, v_last + 1);

  v_locked := private.finance_locked_through();
  if v_locked is not null and v_day <= least(v_locked, v_last) then
    v_skipped := jsonb_build_object('from', v_day, 'to', least(v_locked, v_last));
    v_day := v_locked + 1;
  end if;

  while v_day <= v_last and v_steps < 62 loop
    v_late := p_now >= (((v_day + 1)::timestamp + interval '3 hours') at time zone 'Asia/Tashkent');
    if private.record_cost_day(v_day, v_late) then
      v_done := v_done || jsonb_build_object('day', v_day, 'late', v_late);
    end if;
    v_steps := v_steps + 1;
    v_day := v_day + 1;
  end loop;

  return jsonb_build_object(
    'recorded', v_done,
    'through', (select max(c.day) from public.cost_days c),
    'more', v_day <= v_last,
    'skipped_closed', v_skipped
  );
end;
$$;

revoke all on function private.record_cost_days_at(timestamptz) from public, anon, authenticated;

-- Whether the request runs as service_role (the server's secret key): the API sets the role for the transaction, and a
-- security definer function changes the current user, not that setting. Clients cannot set it.
create or replace function private.called_with_secret_key()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('role', true), '') = 'service_role';
$$;

revoke all on function private.called_with_secret_key() from public, anon, authenticated;

-- ---------- 4. record_cost_days ----------
create or replace function public.record_cost_days()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (private.is_owner() or private.called_with_secret_key()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return private.record_cost_days_at(now());
end;
$$;

revoke all on function public.record_cost_days() from public, anon;
grant execute on function public.record_cost_days() to authenticated, service_role;

-- ---------- 5. ingredient_usage (0023), reading the stored days ----------
-- Purchases against theoretical use for p_from .. p_to (at most 366 days). An estimate, never a stock balance: use is
-- what the tech cards say the delivered rations needed (the rule of private.cost_compute; on days up to today,
-- Tashkent), bought is what the receipts of the period hold. For a stored day, use, rations and dishes are read from the
-- record (that day's cards and menu); the other days are calculated live with today's cards and menu.
--   { from, to, used_to (the last day counted for use: p_to or today), used_live_from (0038: the first counted day not
--     read from the record; null when all are. Kept for callers; the ranges below say exactly which days are which),
--     record_start (0038: the record's first day), stored_days, live_days (0038: counted days read from the record,
--     and calculated live), live_ranges (0038: [{ from, to, reason }], oldest first, the runs of counted days calculated
--     live: before_history = before the record began, month_closed = in a closed month the record skipped,
--     not_recorded = not stored yet, usually today), recorded_ranges (0038: [{ from, to }], the runs read from the
--     record), rations, no_menu_rations, dishes, counted_dishes,
--     uncounted: [{ dish_id, name_ru, name_uz, name_uzc, state, portions, grams }]   a dish's days without a usable card,
--     rows: [{ ingredient_id, name_ru, name_uz, name_uzc, category_id, unit (the ingredient's current unit),
--              usual_price, bought, bought_amount, other_units (lines bought, or days stored, in another unit, left out),
--              used, diff (bought − used) }] }
-- Quantities in the ingredient's unit, to the thousandth; one row per ingredient bought or used. A dish counts among
-- counted_dishes when every day it was delivered had a usable card; uncounted sums its other days and shows the state
-- and names of the latest of them.
create or replace function public.ingredient_usage(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_used_to date;
  v_live_from date;
  v_start date;
  v_locked date;
  v_ranges jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  if not private.can_handle_stock() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'bad_period' using errcode = '22023';
  end if;

  v_used_to := least(p_to, v_today);
  select s.first_day into v_start from private.cost_record_start s;
  v_locked := private.finance_locked_through();
  if v_used_to >= p_from then
    select min(g.d::date) into v_live_from
    from generate_series(p_from, v_used_to, interval '1 day') as g(d)
    where not exists (select 1 from public.cost_days c where c.day = g.d::date);

    -- Runs of consecutive counted days of one kind (gaps and islands): recorded, or live for one of three reasons.
    with k as (
      select
        g.d::date as day,
        case
          when exists (select 1 from public.cost_days c where c.day = g.d::date) then 'recorded'
          when v_start is null or g.d::date < v_start then 'before_history'
          when v_locked is not null and g.d::date <= v_locked then 'month_closed'
          else 'not_recorded'
        end as kind
      from generate_series(p_from, v_used_to, interval '1 day') as g(d)
    ),
    runs as (
      select k.kind, min(k.day) as r_from, max(k.day) as r_to, count(*)::int as n
      from (select k.*, k.day - (row_number() over (partition by k.kind order by k.day))::int as grp from k) k
      group by k.kind, k.grp
    )
    select coalesce(jsonb_agg(jsonb_build_object('kind', r.kind, 'from', r.r_from, 'to', r.r_to, 'days', r.n)
      order by r.r_from), '[]'::jsonb)
    into v_ranges
    from runs r;
  end if;

  with stored as materialized (
    select c.day, c.rations, c.no_menu_rations, c.dishes
    from public.cost_days c
    where v_used_to >= p_from and c.day between p_from and v_used_to
  ),
  live as materialized (
    select x.*
    from (select v_live_from as f where v_live_from is not null) q
    cross join lateral private.cost_compute(q.f, v_used_to) x
    where not exists (select 1 from stored s where s.day = x.o_day)
  ),
  dish_days as (
    select s.day as d, e from stored s cross join lateral jsonb_array_elements(s.dishes) e
    union all
    select l.o_day, e from live l cross join lateral jsonb_array_elements(l.o_dishes) e
  ),
  dish_rows as materialized (
    select
      dd.d,
      (dd.e ->> 'dish_id')::uuid as dish_id,
      dd.e ->> 'state' as state,
      coalesce((dd.e ->> 'portions')::bigint, 0) as portions,
      coalesce((dd.e ->> 'grams')::bigint, 0) as grams,
      dd.e ->> 'name_ru' as name_ru,
      dd.e ->> 'name_uz' as name_uz,
      dd.e ->> 'name_uzc' as name_uzc
    from dish_days dd
  ),
  uncounted as materialized (
    select
      r.dish_id,
      sum(r.portions)::bigint as portions,
      sum(r.grams)::bigint as grams,
      (array_agg(r.state order by r.d desc))[1] as state,
      (array_agg(r.name_ru order by r.d desc))[1] as name_ru,
      (array_agg(r.name_uz order by r.d desc))[1] as name_uz,
      (array_agg(r.name_uzc order by r.d desc))[1] as name_uzc
    from dish_rows r
    where r.state not in ('ok', 'price')
    group by r.dish_id
  ),
  used_parts as (
    select ci.ingredient_id, ci.unit, sum(ci.quantity) as quantity
    from public.cost_day_ingredients ci
    join stored s on s.day = ci.day
    group by ci.ingredient_id, ci.unit
    union all
    select (n ->> 'ingredient_id')::uuid, null::text, sum((n ->> 'quantity')::numeric)
    from live l
    cross join lateral jsonb_array_elements(l.o_needs) n
    group by (n ->> 'ingredient_id')::uuid
  ),
  used as (
    select
      u.ingredient_id,
      sum(u.quantity) filter (where u.unit is null or u.unit = i.unit) as quantity,
      bool_or(u.unit is not null and u.unit <> i.unit) as other_units
    from used_parts u
    join public.ingredients i on i.id = u.ingredient_id
    group by u.ingredient_id
  ),
  bought as (
    select
      ln.ingredient_id,
      sum(ln.quantity) filter (where ln.unit = i.unit) as quantity,
      coalesce(sum(ln.amount) filter (where ln.unit = i.unit), 0)::bigint as amount,
      bool_or(ln.unit <> i.unit) as other_units
    from public.purchase_lines ln
    join public.purchases p on p.id = ln.purchase_id
    join public.ingredients i on i.id = ln.ingredient_id
    where p.day between p_from and p_to
    group by ln.ingredient_id
  ),
  ids as (
    select u.ingredient_id from used u
    union
    select b.ingredient_id from bought b
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'used_to', case when v_used_to >= p_from then v_used_to end,
    'used_live_from', v_live_from,
    'record_start', v_start,
    'stored_days', (select coalesce(sum((r ->> 'days')::int), 0) from jsonb_array_elements(v_ranges) r where r ->> 'kind' = 'recorded'),
    'live_days', (select coalesce(sum((r ->> 'days')::int), 0) from jsonb_array_elements(v_ranges) r where r ->> 'kind' <> 'recorded'),
    'live_ranges', (
      select coalesce(jsonb_agg(jsonb_build_object('from', r ->> 'from', 'to', r ->> 'to', 'reason', r ->> 'kind')
        order by r ->> 'from'), '[]'::jsonb)
      from jsonb_array_elements(v_ranges) r
      where r ->> 'kind' <> 'recorded'
    ),
    'recorded_ranges', (
      select coalesce(jsonb_agg(jsonb_build_object('from', r ->> 'from', 'to', r ->> 'to') order by r ->> 'from'), '[]'::jsonb)
      from jsonb_array_elements(v_ranges) r
      where r ->> 'kind' = 'recorded'
    ),
    'rations', (select coalesce(sum(s.rations), 0) from stored s) + (select coalesce(sum(l.o_rations), 0) from live l),
    'no_menu_rations',
      (select coalesce(sum(s.no_menu_rations), 0) from stored s) + (select coalesce(sum(l.o_no_menu_rations), 0) from live l),
    'dishes', (select count(distinct r.dish_id)::int from dish_rows r),
    'counted_dishes', (select count(distinct r.dish_id)::int from dish_rows r) - (select count(*)::int from uncounted),
    'uncounted', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'dish_id', u.dish_id,
        'name_ru', coalesce(d.name_ru, u.name_ru),
        'name_uz', coalesce(d.name_uz, u.name_uz),
        'name_uzc', coalesce(d.name_uzc, u.name_uzc),
        'state', u.state,
        'portions', u.portions,
        'grams', u.grams
      ) order by u.grams desc, u.dish_id), '[]'::jsonb)
      from uncounted u
      left join public.dishes d on d.id = u.dish_id
    ),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'ingredient_id', i.id,
        'name_ru', i.name_ru,
        'name_uz', i.name_uz,
        'name_uzc', i.name_uzc,
        'category_id', i.category_id,
        'unit', i.unit,
        'usual_price', i.usual_price,
        'bought', round(coalesce(b.quantity, 0), 3),
        'bought_amount', coalesce(b.amount, 0),
        'other_units', coalesce(b.other_units, false) or coalesce(u.other_units, false),
        'used', round(coalesce(u.quantity, 0), 3),
        'diff', round(coalesce(b.quantity, 0) - coalesce(u.quantity, 0), 3)
      ) order by cat.sort, cat.id, lower(i.name_ru), i.id), '[]'::jsonb)
      from ids
      join public.ingredients i on i.id = ids.ingredient_id
      join public.ingredient_categories cat on cat.id = i.category_id
      left join used u on u.ingredient_id = ids.ingredient_id
      left join bought b on b.ingredient_id = ids.ingredient_id
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.ingredient_usage(date, date) from public, anon;
grant execute on function public.ingredient_usage(date, date) to authenticated;

-- ---------- 6a. finance_food_cost ----------
-- The food cost of p_from .. p_to (at most 366 days) from the record, beside the period's revenue and purchases.
-- Owner only. Never recalculated: a day without a record is named, never filled in.
-- Unknown is null, never 0. At every level (the period, each calorie level, each day) the rule is the same:
--   food_cost  0 when there were no rations (and, for the period, at least one recorded day); null when there were
--              rations and none could be costed, or nothing is recorded; otherwise the sum over the costed rations
--   partial    true when some rations could not be costed (rations_costed < rations): food_cost then covers
--              rations_costed of rations, and the figures that compare it with a whole (food_cost_share_pct,
--              purchases_minus_food_cost) are null
--   { from, to,
--     first_record_day          the first day of the record (earlier days are before_history)
--     days                      days in the period
--     future_days               days after today (Tashkent): nothing to record yet
--     recorded_days, late_days, redone_days
--     incomplete_days           recorded days where some rations could not be costed (rations_costed < rations)
--     unrecorded: [{ day, before_history, reason }]   days up to today without a record; reason: before_history (before
--                                                     the record began), month_closed (in a closed month, skipped by
--                                                     the record), not_recorded (today before the night's run, or a
--                                                     missed run not caught up yet)
--     rations, rations_costed   Σ over recorded days
--     food_cost, partial        as above
--     revenue                   the period's revenue by the cash rule (private.finance_cash_sums, 0024: payment day)
--     food_cost_share_pct       food_cost × 100 / revenue, one decimal; null when food_cost is null or partial, or
--                               revenue is 0. An estimate: revenue counts on the payment day, food cost on the delivery
--                               day
--     purchases                 the ledger's ingredients expense dated in the period (purchases mirror into it, 0022)
--     purchases_minus_food_cost purchases − food_cost; null when food_cost is null or partial
--     levels: [{ variant_id, program_name, kcal, price_per_day (the latest snapshot in the period), days, rations,
--                rations_costed, partial, food_cost (Σ rations × ration_cost over the costed days; null when none),
--                avg_ration_cost (food_cost / rations_costed), sales_at_price (Σ rations_costed × that day's
--                price_per_day), margin (sales_at_price − food_cost), margin_pct (one decimal) }]   by program name,
--             then kcal. Margin compares the costed rations with their own sales, so it stays meaningful when partial
--     by_day: [{ day, recorded, late, redone, rations, rations_costed, partial, food_cost }]   every day of the period,
--             oldest first; a day without a record has recorded false and null figures }
-- Errors: not_owner 42501 · bad_period 22023.
create or replace function public.finance_food_cost(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_start date;
  v_locked date;
  v_revenue bigint;
  v_purchases bigint;
  v_result jsonb;
begin
  if not private.is_owner() then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'bad_period' using errcode = '22023';
  end if;

  select s.first_day into v_start from private.cost_record_start s;
  v_locked := private.finance_locked_through();
  v_revenue := (private.finance_cash_sums(p_from, p_to) ->> 'revenue')::bigint;
  select coalesce(sum(e.amount), 0)::bigint into v_purchases
  from public.finance_entries e
  where e.entry_type = 'expense' and e.category = 'ingredients' and e.entry_date between p_from and p_to;

  with days as (
    select gs::date as d from generate_series(p_from, p_to, interval '1 day') gs
  ),
  c as materialized (
    select * from public.cost_days x where x.day between p_from and p_to
  ),
  agg as (
    select
      count(*)::int as recorded,
      count(*) filter (where c.late)::int as late,
      count(*) filter (where c.redone_at is not null)::int as redone,
      count(*) filter (where c.rations_costed < c.rations)::int as incomplete,
      coalesce(sum(c.rations), 0)::int as rations,
      coalesce(sum(c.rations_costed), 0)::int as rations_costed,
      coalesce(sum(c.food_cost), 0)::bigint as costed_sum
    from c
  ),
  tot as (
    select
      agg.*,
      case
        when agg.recorded = 0 then null
        when agg.rations = 0 then 0
        when agg.rations_costed = 0 then null
        else agg.costed_sum
      end as food_cost,
      agg.rations_costed < agg.rations as partial
    from agg
  ),
  lv as (
    select
      l.variant_id,
      (array_agg(l.program_name order by l.day desc))[1] as program_name,
      (array_agg(l.kcal order by l.day desc))[1] as kcal,
      (array_agg(l.price_per_day order by l.day desc))[1] as price_per_day,
      count(*)::int as days,
      sum(l.rations)::int as rations,
      coalesce(sum(l.rations) filter (where l.ration_cost is not null), 0)::int as rations_costed,
      sum(l.rations::numeric * l.ration_cost) filter (where l.ration_cost is not null) as food_cost,
      sum(l.rations::numeric * l.price_per_day) filter (where l.ration_cost is not null) as sales
    from public.cost_day_levels l
    where l.day between p_from and p_to
    group by l.variant_id
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'first_record_day', v_start,
    'days', (select count(*)::int from days),
    'future_days', (select count(*)::int from days where days.d > v_today),
    'recorded_days', tot.recorded,
    'late_days', tot.late,
    'redone_days', tot.redone,
    'incomplete_days', tot.incomplete,
    'unrecorded', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', days.d,
        'before_history', v_start is null or days.d < v_start,
        'reason', case
          when v_start is null or days.d < v_start then 'before_history'
          when v_locked is not null and days.d <= v_locked then 'month_closed'
          else 'not_recorded'
        end
      ) order by days.d), '[]'::jsonb)
      from days
      where days.d <= v_today and not exists (select 1 from c where c.day = days.d)
    ),
    'rations', tot.rations,
    'rations_costed', tot.rations_costed,
    'food_cost', tot.food_cost,
    'partial', tot.partial,
    'revenue', v_revenue,
    'food_cost_share_pct', case when tot.food_cost is not null and not tot.partial and v_revenue > 0
      then round(tot.food_cost::numeric * 100 / v_revenue, 1) end,
    'purchases', v_purchases,
    'purchases_minus_food_cost', case when tot.food_cost is not null and not tot.partial
      then v_purchases - tot.food_cost end,
    'levels', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'variant_id', lv.variant_id,
        'program_name', lv.program_name,
        'kcal', lv.kcal,
        'price_per_day', lv.price_per_day,
        'days', lv.days,
        'rations', lv.rations,
        'rations_costed', lv.rations_costed,
        'partial', lv.rations_costed < lv.rations,
        'food_cost', private.uzs(lv.food_cost),
        'avg_ration_cost', case when lv.rations_costed > 0 then private.uzs(lv.food_cost / lv.rations_costed) end,
        'sales_at_price', private.uzs(lv.sales),
        'margin', private.uzs(lv.sales - lv.food_cost),
        'margin_pct', case when lv.sales > 0 then round((lv.sales - lv.food_cost) * 100 / lv.sales, 1) end
      ) order by lv.program_name, lv.kcal, lv.variant_id), '[]'::jsonb)
      from lv
    ),
    'by_day', (
      select jsonb_agg(jsonb_build_object(
        'day', days.d,
        'recorded', c.day is not null,
        'late', c.late,
        'redone', case when c.day is not null then c.redone_at is not null end,
        'rations', c.rations,
        'rations_costed', c.rations_costed,
        'partial', c.rations_costed < c.rations,
        'food_cost', c.food_cost
      ) order by days.d)
      from days
      left join c on c.day = days.d
    )
  )
  into v_result
  from tot;

  return v_result;
end;
$$;

revoke all on function public.finance_food_cost(date, date) from public, anon;
grant execute on function public.finance_food_cost(date, date) to authenticated;

-- ---------- 6b. finance_food_cost_year ----------
-- The food cost of each month of p_year (Tashkent calendar months) from the record, beside revenue and purchases.
-- Owner only. food_cost and partial follow the rule of finance_food_cost (null, never 0, for unknown; partial when some
-- rations could not be costed, and then food_cost_share_pct is null).
--   { year, first_record_day,
--     months: [{ month_start, days, recorded_days, late_days, incomplete_days,
--                unrecorded_days (days up to today, on or after the record's first day, without a record),
--                month_closed_days (of those, the days in a closed month the record skipped),
--                before_history_days (days up to today before the record began),
--                rations, rations_costed, partial, food_cost, revenue, food_cost_share_pct, purchases }]
--              January first, all twelve
--     totals: { recorded_days, rations, rations_costed, partial, food_cost, revenue, food_cost_share_pct, purchases } }
-- Errors: not_owner 42501 · bad_year 22023 (null, before 2024 or after 2100).
create or replace function public.finance_food_cost_year(p_year int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_start date;
  v_locked date;
  v_result jsonb;
begin
  if not private.is_owner() then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_year is null or p_year < 2024 or p_year > 2100 then
    raise exception 'bad_year' using errcode = '22023';
  end if;

  select s.first_day into v_start from private.cost_record_start s;
  v_locked := private.finance_locked_through();

  with m as (
    select gs::date as m_start, (gs + interval '1 month' - interval '1 day')::date as m_end
    from generate_series(make_date(p_year, 1, 1), make_date(p_year, 12, 1), interval '1 month') gs
  ),
  mrows as materialized (
    select
      m.m_start,
      (m.m_end - m.m_start + 1) as days,
      f.recorded,
      f.late,
      f.incomplete,
      f.rations,
      f.rations_costed,
      f.costed_sum,
      case
        when f.recorded = 0 then null
        when f.rations = 0 then 0
        when f.rations_costed = 0 then null
        else f.costed_sum
      end as food_cost,
      f.rations_costed < f.rations as partial,
      u.unrecorded,
      u.closed,
      (
        select count(*)::int
        from generate_series(m.m_start, least(m.m_end, v_today, coalesce(v_start, m.m_end + 1) - 1), interval '1 day') g(d)
      ) as before_history,
      (private.finance_cash_sums(m.m_start, m.m_end) ->> 'revenue')::bigint as revenue,
      (
        select coalesce(sum(e.amount), 0)::bigint
        from public.finance_entries e
        where e.entry_type = 'expense' and e.category = 'ingredients' and e.entry_date between m.m_start and m.m_end
      ) as purchases
    from m
    cross join lateral (
      select
        count(*)::int as recorded,
        count(*) filter (where c.late)::int as late,
        count(*) filter (where c.rations_costed < c.rations)::int as incomplete,
        coalesce(sum(c.rations), 0)::int as rations,
        coalesce(sum(c.rations_costed), 0)::int as rations_costed,
        coalesce(sum(c.food_cost), 0)::bigint as costed_sum
      from public.cost_days c
      where c.day between m.m_start and m.m_end
    ) f
    cross join lateral (
      select
        count(*)::int as unrecorded,
        count(*) filter (where v_locked is not null and g.d::date <= v_locked)::int as closed
      from generate_series(greatest(m.m_start, coalesce(v_start, m.m_start)), least(m.m_end, v_today), interval '1 day') g(d)
      where not exists (select 1 from public.cost_days c where c.day = g.d::date)
    ) u
  ),
  agg as (
    select
      coalesce(sum(r.recorded), 0)::int as recorded,
      coalesce(sum(r.rations), 0)::int as rations,
      coalesce(sum(r.rations_costed), 0)::int as rations_costed,
      coalesce(sum(r.costed_sum), 0)::bigint as costed_sum,
      coalesce(sum(r.revenue), 0)::bigint as revenue,
      coalesce(sum(r.purchases), 0)::bigint as purchases
    from mrows r
  ),
  tot as (
    select
      agg.*,
      case
        when agg.recorded = 0 then null
        when agg.rations = 0 then 0
        when agg.rations_costed = 0 then null
        else agg.costed_sum
      end as food_cost,
      agg.rations_costed < agg.rations as partial
    from agg
  )
  select jsonb_build_object(
    'year', p_year,
    'first_record_day', v_start,
    'months', (
      select jsonb_agg(jsonb_build_object(
        'month_start', r.m_start,
        'days', r.days,
        'recorded_days', r.recorded,
        'late_days', r.late,
        'incomplete_days', r.incomplete,
        'unrecorded_days', r.unrecorded,
        'month_closed_days', r.closed,
        'before_history_days', r.before_history,
        'rations', r.rations,
        'rations_costed', r.rations_costed,
        'partial', r.partial,
        'food_cost', r.food_cost,
        'revenue', r.revenue,
        'food_cost_share_pct', case when r.food_cost is not null and not r.partial and r.revenue > 0
          then round(r.food_cost::numeric * 100 / r.revenue, 1) end,
        'purchases', r.purchases
      ) order by r.m_start)
      from mrows r
    ),
    'totals', jsonb_build_object(
      'recorded_days', tot.recorded,
      'rations', tot.rations,
      'rations_costed', tot.rations_costed,
      'partial', tot.partial,
      'food_cost', tot.food_cost,
      'revenue', tot.revenue,
      'food_cost_share_pct', case when tot.food_cost is not null and not tot.partial and tot.revenue > 0
        then round(tot.food_cost::numeric * 100 / tot.revenue, 1) end,
      'purchases', tot.purchases
    )
  )
  into v_result
  from tot;

  return v_result;
end;
$$;

revoke all on function public.finance_food_cost_year(int) from public, anon;
grant execute on function public.finance_food_cost_year(int) to authenticated;

-- ---------- 6c. ingredient_price_moves ----------
-- The usual-price changes of p_from .. p_to (Tashkent days, at most 366), one row per ingredient that changed (opening
-- rows of 0037 are not changes), largest rise first. Owners and managers.
--   { from, to,
--     moves: [{ ingredient_id, name_ru, name_uz, name_uzc, category_id, unit, archived,
--               changes          how many changes in the period
--               price_before     the price when the period began (the old price of its first change; null: none)
--               price_after      the price after its last change in the period (null: cleared)
--               change           price_after − price_before (null when either is null)
--               change_pct       change × 100 / price_before, one decimal (null when either is null)
--               last_changed_at, last_changed_by_name
--               on_menu          the ingredient is on a tech card of a dish on an active level's 30-day menu
--               ration_effect    the owner only (null for a manager): what the change adds to one ration-day on
--                                average over the active levels' menu days, at today's recipes and menu, whole UZS
--                                (null when the change or the quantity is unknown) }] }
-- Errors: not_allowed 42501 · bad_period 22023.
create or replace function public.ingredient_price_moves(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  if not private.can_handle_stock() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'bad_period' using errcode = '22023';
  end if;
  v_owner := private.is_owner();

  with ch as materialized (
    select c.*
    from public.ingredient_price_changes c
    where not c.opening
      and c.changed_at >= (p_from::timestamp at time zone 'Asia/Tashkent')
      and c.changed_at < ((p_to + 1)::timestamp at time zone 'Asia/Tashkent')
  ),
  per as materialized (
    select
      ch.ingredient_id,
      count(*)::int as changes,
      (array_agg(ch.old_price order by ch.changed_at, ch.id))[1] as price_before,
      (array_agg(ch.new_price order by ch.changed_at desc, ch.id desc))[1] as price_after,
      max(ch.changed_at) as last_at,
      (array_agg(ch.changed_by_name order by ch.changed_at desc, ch.id desc))[1] as last_by
    from ch
    group by ch.ingredient_id
  ),
  levels as materialized (
    select v.id
    from public.program_variants v
    join public.programs p on p.id = v.program_id
    where v.active and p.active
  ),
  menu_days as (
    select count(*)::numeric as n
    from (
      select distinct mi.variant_id, mi.cycle_day
      from public.menu_items mi
      where mi.variant_id in (select levels.id from levels)
    ) z
  ),
  uq as (
    select l.ingredient_id, sum(mi.weight_g * q.qty / c.batch_output_g) as qty
    from public.menu_items mi
    join public.tech_cards c on c.dish_id = mi.dish_id
    join public.tech_card_lines l on l.dish_id = mi.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) q
    where mi.variant_id in (select levels.id from levels)
      and l.ingredient_id in (select per.ingredient_id from per)
      and q.qty is not null
    group by l.ingredient_id
  ),
  mv as (
    select
      per.*,
      per.price_after - per.price_before as change,
      uq.qty,
      (select n from menu_days) as days_n
    from per
    left join uq on uq.ingredient_id = per.ingredient_id
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'moves', coalesce(jsonb_agg(jsonb_build_object(
      'ingredient_id', i.id,
      'name_ru', i.name_ru,
      'name_uz', i.name_uz,
      'name_uzc', i.name_uzc,
      'category_id', i.category_id,
      'unit', i.unit,
      'archived', i.archived_at is not null,
      'changes', mv.changes,
      'price_before', mv.price_before,
      'price_after', mv.price_after,
      'change', mv.change,
      'change_pct', case when mv.change is not null then round(mv.change::numeric * 100 / mv.price_before, 1) end,
      'last_changed_at', mv.last_at,
      'last_changed_by_name', mv.last_by,
      'on_menu', coalesce(mv.qty > 0, false),
      'ration_effect', case when v_owner and mv.change is not null and mv.qty is not null and mv.days_n > 0
        then private.uzs(mv.change * mv.qty / mv.days_n) end
    ) order by
      (case when mv.change is not null then mv.change::numeric * 100 / mv.price_before end) desc nulls last,
      mv.change desc nulls last,
      mv.last_at desc,
      i.id), '[]'::jsonb)
  )
  into v_result
  from mv
  join public.ingredients i on i.id = mv.ingredient_id;

  return v_result;
end;
$$;

revoke all on function public.ingredient_price_moves(date, date) from public, anon;
grant execute on function public.ingredient_price_moves(date, date) to authenticated;

-- ---------- 7. redo_cost_day ----------
-- Re-records the latest stored day with the data as it is now. Owner only. Returns { day, food_cost,
-- previous_food_cost, rations, rations_costed, late }. Audit line: finance · changed · cost_days:<day> ·
-- { day, food_cost, changes: { food_cost, rations, rations_costed: { from, to } } (only what changed) }.
-- Errors: not_owner 42501 · not_found P0002 (nothing stored) · month_closed 55000 (detail: the last closed day).
create or replace function public.redo_cost_day()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old public.cost_days;
  v_new public.cost_days;
  v_locked date;
  v_fields text[] := array['food_cost', 'rations', 'rations_costed'];
begin
  if not private.is_owner() then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('taomiq.cost_days'));

  select * into v_old from public.cost_days c order by c.day desc limit 1;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  v_locked := private.finance_locked_through();
  if v_locked is not null and v_old.day <= v_locked then
    raise exception 'month_closed' using errcode = '55000', detail = v_locked::text;
  end if;

  delete from public.cost_days c where c.day = v_old.day;
  perform private.record_cost_day(
    v_old.day,
    now() >= (((v_old.day + 1)::timestamp + interval '3 hours') at time zone 'Asia/Tashkent')
  );
  update public.cost_days c set redone_at = now() where c.day = v_old.day returning * into v_new;

  perform private.write_audit(
    'finance',
    'changed',
    'cost_days:' || v_old.day::text,
    jsonb_build_object(
      'day', v_old.day,
      'food_cost', v_new.food_cost,
      'changes', private.audit_changes(
        jsonb_build_object('food_cost', v_old.food_cost, 'rations', v_old.rations, 'rations_costed', v_old.rations_costed),
        jsonb_build_object('food_cost', v_new.food_cost, 'rations', v_new.rations, 'rations_costed', v_new.rations_costed),
        v_fields
      )
    )
  );

  return jsonb_build_object(
    'day', v_new.day,
    'food_cost', v_new.food_cost,
    'previous_food_cost', v_old.food_cost,
    'rations', v_new.rations,
    'rations_costed', v_new.rations_costed,
    'late', v_new.late
  );
end;
$$;

revoke all on function public.redo_cost_day() from public, anon;
grant execute on function public.redo_cost_day() to authenticated;
