-- Checks of the daily cost record (0038_cost_days.sql) on the throwaway local Postgres of scripts/test-migrations.sh.
-- The point of the feature: a stored day is what the live figures said when it was stored, and it does not move when a
-- price, a tech card or a menu place changes afterwards, while a later day uses the new values. Also: the catch-up and
-- its late mark, idempotency, a day that could not be costed stores null (never 0), who may call and read what, the
-- Finance read functions and redo_cost_day. One transaction, rolled back at the end: nothing stays. A failed check
-- raises and stops the script (ON_ERROR_STOP). Users, customers and dishes are made up. Only the last line prints.
\o /dev/null
begin;

create schema t;
grant usage on schema t to anon, authenticated, service_role;

create function t.expect_error(p_sql text, p_msg text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception
    when others then
      if position(p_msg in sqlerrm) = 0 then
        raise exception 'expected "%", got "%" from: %', p_msg, sqlerrm, p_sql;
      end if;
      return;
  end;
  raise exception 'expected "%" but it succeeded: %', p_msg, p_sql;
end;
$$;

create function t.check(p_ok boolean, p_what text)
returns void
language plpgsql
as $$
begin
  if p_ok is not true then
    raise exception 'check failed: %', p_what;
  end if;
end;
$$;

-- A Tashkent wall-clock moment as timestamptz: t.at(day, '00:10').
create function t.at(p_day date, p_time text)
returns timestamptz
language sql
as $$
  select (p_day::timestamp + p_time::time) at time zone 'Asia/Tashkent';
$$;

-- "used" of one ingredient in an ingredient_usage result.
create function t.used(p_usage jsonb, p_id uuid)
returns numeric
language sql
as $$
  select (r ->> 'used')::numeric from jsonb_array_elements(p_usage -> 'rows') r where (r ->> 'ingredient_id')::uuid = p_id;
$$;

-- An ingredient_usage result without what may differ between a live and a stored reading of the same day: where the
-- figures came from (used_live_from, the record's ranges and counts) and each row's usual_price (today's price, shown beside the figures).
create function t.usage_body(p_usage jsonb)
returns jsonb
language sql
as $$
  select (p_usage - 'used_live_from' - 'record_start' - 'stored_days' - 'live_days' - 'live_ranges' - 'recorded_ranges' - 'rows')
    || jsonb_build_object('rows', (select coalesce(jsonb_agg(r - 'usual_price'), '[]'::jsonb)
                                   from jsonb_array_elements(p_usage -> 'rows') r));
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000c2', 'Kitchen', 'admin');

-- Today (T) and the days used: X = T-5 (only an uncostable level), A = T-2 (stored, then everything changes), B = T-1
-- (stored after the changes). The record begins on T-6.
select
  (now() at time zone 'Asia/Tashkent')::date as today,
  (now() at time zone 'Asia/Tashkent')::date - 5 as dx,
  (now() at time zone 'Asia/Tashkent')::date - 2 as da,
  (now() at time zone 'Asia/Tashkent')::date - 1 as db \gset
select
  private.cycle_day(:'dx'::date, private.cycle_anchor()) as cx,
  private.cycle_day(:'da'::date, private.cycle_anchor()) as ca,
  private.cycle_day(:'db'::date, private.cycle_anchor()) as cb \gset
update private.cost_record_start set first_day = :'today'::date - 6;

-- ---------- the kitchen ----------
select c.id as cat from public.ingredient_categories c where c.sort = 10 \gset
-- Added with their prices before the day starts: the price history (0037) is switched off for the setup, so the only
-- change of the period below is the one the manager makes.
alter table public.ingredients disable trigger ingredients_price_history;
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, usual_price) values
  ('00000000-0000-0000-0000-00000000e001', 'T рис', 'T guruch', :'cat', 'kg', 10000),
  ('00000000-0000-0000-0000-00000000e002', 'T курица', 'T tovuq', :'cat', 'kg', 40000),
  ('00000000-0000-0000-0000-00000000e003', 'T соль', 'T tuz', :'cat', 'kg', null);
alter table public.ingredients enable trigger ingredients_price_history;

-- D1 plov: 1000 g a batch, rice 300 g + chicken 250 g = 13 000 a batch, 13 UZS a gram. D2 soup: 500 g, rice 100 g =
-- 1 000 a batch, 2 UZS a gram. D3 salad: 500 g, salt 50 g without a price (state 'price': counted, never costed).
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100) values
  ('00000000-0000-0000-0000-00000000d001', 'T плов', 'T palov', 300, 150, 10, 5, 20),
  ('00000000-0000-0000-0000-00000000d002', 'T суп', 'T shoʻrva', 200, 50, 3, 2, 5),
  ('00000000-0000-0000-0000-00000000d003', 'T салат', 'T salat', 100, 40, 1, 2, 4);
insert into public.tech_cards (dish_id, batch_output_g) values
  ('00000000-0000-0000-0000-00000000d001', 1000),
  ('00000000-0000-0000-0000-00000000d002', 500),
  ('00000000-0000-0000-0000-00000000d003', 500);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e001', 300, 'g', 1),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e002', 250, 'g', 2),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e001', 100, 'g', 1),
  ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000e003', 50, 'g', 1);

-- Two levels of two meals a day. V1: plov 300 g + soup 200 g = 4 300 a ration. V2: plov 400 g + salad: no cost.
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000aa01', 't-fit', 'T FIT');
insert into public.program_variants (id, program_id, kcal, meals_per_day, price_per_day) values
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000aa01', 1500, 2, 200000),
  ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-00000000aa01', 2000, 2, 250000);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values
  ('00000000-0000-0000-0000-00000000bb01', :ca, 'breakfast', '00000000-0000-0000-0000-00000000d001', 300),
  ('00000000-0000-0000-0000-00000000bb01', :ca, 'lunch', '00000000-0000-0000-0000-00000000d002', 200),
  ('00000000-0000-0000-0000-00000000bb01', :cb, 'breakfast', '00000000-0000-0000-0000-00000000d001', 300),
  ('00000000-0000-0000-0000-00000000bb01', :cb, 'lunch', '00000000-0000-0000-0000-00000000d002', 200),
  ('00000000-0000-0000-0000-00000000bb02', :ca, 'breakfast', '00000000-0000-0000-0000-00000000d001', 400),
  ('00000000-0000-0000-0000-00000000bb02', :ca, 'lunch', '00000000-0000-0000-0000-00000000d003', 100),
  ('00000000-0000-0000-0000-00000000bb02', :cx, 'breakfast', '00000000-0000-0000-0000-00000000d001', 400),
  ('00000000-0000-0000-0000-00000000bb02', :cx, 'lunch', '00000000-0000-0000-0000-00000000d003', 100);
-- A day is full when every meal the count serves (three at the least) has a dish or is skipped (0046): both levels
-- skip dinner on every day, so their two dishes are a full day.
insert into public.menu_skips (variant_id, cycle_day, slot)
select v, d, 'dinner'
from unnest(array['00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000bb02']::uuid[]) v,
  generate_series(1, 30) d;

-- Orders: two V1 rations on A and B, one V2 ration on A, one V2 ration on X, and a confirmed (unpaid) order that
-- never counts.
insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total, customer_name,
  phone, address, delivery_window) values
  ('active', '00000000-0000-0000-0000-00000000bb01', 'T FIT', 1500, 10, :'da', 200000, 2000000, 'Test A', '+998900000001', 'Street 1', '07:00–09:00'),
  ('paid', '00000000-0000-0000-0000-00000000bb01', 'T FIT', 1500, 2, :'da', 200000, 400000, 'Test B', '+998900000002', 'Street 2', '07:00–09:00'),
  ('active', '00000000-0000-0000-0000-00000000bb02', 'T FIT', 2000, 1, :'da', 250000, 250000, 'Test C', '+998900000003', 'Street 3', '07:00–09:00'),
  ('completed', '00000000-0000-0000-0000-00000000bb02', 'T FIT', 2000, 1, :'dx', 250000, 250000, 'Test D', '+998900000004', 'Street 4', '07:00–09:00'),
  ('confirmed', '00000000-0000-0000-0000-00000000bb01', 'T FIT', 1500, 5, :'da', 200000, 1000000, 'Test E', '+998900000005', 'Street 5', '07:00–09:00');

-- ---------- 1. before anything is stored: the live figures of day A ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_usage(:'da', :'da') as usage_a_live \gset
select (r -> 'days' -> 0 ->> 'cost')::bigint as live_cost_v1_a
from jsonb_array_elements(public.ration_costs(:ca) -> 'levels') r
where r ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb01' \gset
reset role;

select t.check((:'usage_a_live'::jsonb ->> 'used_live_from')::date = :'da', 'nothing stored: day A is live');
select t.check((:'usage_a_live'::jsonb ->> 'rations')::int = 3, 'day A: three rations live');
select t.check(:live_cost_v1_a = 4300, 'the live ration cost of V1 on A');
select t.check(t.used(:'usage_a_live', '00000000-0000-0000-0000-00000000e001') = 0.380, 'rice used on A, live');

-- ---------- 2. the night after A (the schedule's 00:10 on B): the catch-up stores T-6 .. A ----------
-- A run late on A itself stores only finished days, never the running day.
select t.check(
  jsonb_array_length(private.record_cost_days_at(t.at(:'da', '23:50')) -> 'recorded') = 4
    and not exists (select 1 from public.cost_days c where c.day = :'da'),
  'a run before midnight does not store the running day'
);
delete from public.cost_days;
select private.record_cost_days_at(t.at(:'db', '00:10')) as run1 \gset
select t.check(jsonb_array_length(:'run1'::jsonb -> 'recorded') = 5, 'the first run stores T-6 .. A');
select t.check((:'run1'::jsonb ->> 'through')::date = :'da', 'stored through A');
select t.check(not (:'run1'::jsonb ->> 'more')::boolean, 'nothing left for another call');
select t.check(
  (select string_agg(c.day::text || ':' || c.late::text, ',' order by c.day) from public.cost_days c)
    = (select string_agg(d::date::text || ':' || (d::date < :'da'::date)::text, ',' order by d)
       from generate_series(:'today'::date - 6, :'da'::date, interval '1 day') d),
  'the days before A were recorded late (after 03:00 of their next day); A itself on time'
);

-- Day A as stored.
select t.check(
  (select c.rations = 3 and c.rations_costed = 2 and c.no_menu_rations = 0 and c.food_cost = 8600 and c.cycle_day = :ca
     and c.redone_at is null
   from public.cost_days c where c.day = :'da'),
  'A: three rations, two costed, 2 × 4 300'
);
select t.check(
  (select l.ration_cost = :live_cost_v1_a and l.rations = 2 and l.missing = 0 and l.menu_items = 2 and l.kcal = 1500
     and l.price_per_day = 200000 and l.program_name = 'T FIT'
   from public.cost_day_levels l where l.day = :'da' and l.variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'A, V1: the stored ration cost equals what ration_costs said'
);
select t.check(
  (select l.ration_cost is null and l.rations = 1 and l.missing = 1
   from public.cost_day_levels l where l.day = :'da' and l.variant_id = '00000000-0000-0000-0000-00000000bb02'),
  'A, V2: a dish without a cost leaves the ration cost unknown'
);
select t.check(
  (select string_agg(i.name_ru || '=' || round(i.quantity, 3) || '×' || coalesce(i.unit_price::text, '-') || '=' || coalesce(i.amount::text, '-'),
     ',' order by i.name_ru)
   from public.cost_day_ingredients i where i.day = :'da')
    = 'T курица=0.250×40000=10000,T рис=0.380×10000=3800,T соль=0.010×-=-',
  'A: each ingredient with that day''s price; without a price, no amount'
);
select t.check(
  (select jsonb_array_length(c.dishes) = 3
     and (select bool_and(e ->> 'state' in ('ok', 'price')) from jsonb_array_elements(c.dishes) e)
   from public.cost_days c where c.day = :'da'),
  'A: the three dishes, each with its card''s state'
);

-- A day whose only rations could not be costed stores null, never 0; a day without rations stores 0.
select t.check(
  (select c.rations = 1 and c.rations_costed = 0 and c.food_cost is null from public.cost_days c where c.day = :'dx'),
  'X: one ration, none costed, food cost unknown (null)'
);
select t.check(
  (select c.rations = 0 and c.food_cost = 0 from public.cost_days c where c.day = :'today'::date - 4),
  'a day without rations: food cost 0'
);
select t.expect_error(
  $$insert into public.cost_days (day, cycle_day, rations, rations_costed, no_menu_rations, food_cost) values ('2025-01-01', 1, 3, 0, 0, 0)$$,
  'cost_days_food_cost_known'
);

-- ---------- 3. stored equals live ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_usage(:'da', :'da') as usage_a_stored \gset
reset role;
select t.check(:'usage_a_stored'::jsonb -> 'used_live_from' = 'null'::jsonb, 'A is read from the record');
select t.check(
  t.usage_body(:'usage_a_stored') = t.usage_body(:'usage_a_live'),
  'ingredient_usage for A is the same stored as it was live'
);

-- ---------- 4. idempotent ----------
select t.check(
  jsonb_array_length(private.record_cost_days_at(t.at(:'db', '00:20')) -> 'recorded') = 0,
  'a second run the same night stores nothing'
);
select t.check(not private.record_cost_day(:'da', false), 'record_cost_day leaves a stored day alone');
select t.check((select count(*) = 5 from public.cost_days), 'still five days');

-- ---------- 5. after the night: a price, a tech card and a menu place change ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select public.ingredient_prices_save(jsonb_build_array(
  jsonb_build_object('id', '00000000-0000-0000-0000-00000000e002', 'price', 50000)
));
reset role;
update public.tech_card_lines set quantity = 200
where dish_id = '00000000-0000-0000-0000-00000000d002' and ingredient_id = '00000000-0000-0000-0000-00000000e001';
update public.menu_items set weight_g = 350
where variant_id = '00000000-0000-0000-0000-00000000bb01' and slot = 'breakfast';

-- The live figure moved: 350 × 15.5 + 200 × 4 = 6 225.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select (r -> 'days' -> 0 ->> 'cost')::bigint as live_cost_v1_now
from jsonb_array_elements(public.ration_costs(:ca) -> 'levels') r
where r ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb01' \gset
select public.ingredient_usage(:'da', :'da') as usage_a_after \gset
select public.finance_food_cost(:'da', :'da') as fc_a \gset
reset role;
select t.check(:live_cost_v1_now = 6225, 'the live ration cost follows the changes');

-- ... the stored day did not.
select t.check(
  (select c.food_cost = 8600 and c.rations_costed = 2 from public.cost_days c where c.day = :'da'),
  'A''s stored food cost did not move'
);
select t.check(
  (select l.ration_cost = 4300 from public.cost_day_levels l
   where l.day = :'da' and l.variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'A''s stored ration cost did not move'
);
select t.check(
  (select i.quantity = 0.250 and i.unit_price = 40000 and i.amount = 10000 from public.cost_day_ingredients i
   where i.day = :'da' and i.ingredient_id = '00000000-0000-0000-0000-00000000e002'),
  'A''s stored chicken keeps its quantity and that day''s price'
);
select t.check(t.usage_body(:'usage_a_after') = t.usage_body(:'usage_a_live'), 'ingredient_usage for A did not move');
select t.check(t.used(:'usage_a_after', '00000000-0000-0000-0000-00000000e001') = 0.380, 'rice used on A did not move');
select t.check((:'fc_a'::jsonb ->> 'food_cost')::bigint = 8600, 'finance_food_cost for A did not move');

-- ---------- 6. the next night, a schedule that fired late (02:59): B uses the new values, still on time ----------
select private.record_cost_days_at(t.at(:'today', '02:59')) as run2 \gset
select t.check(
  (:'run2'::jsonb -> 'recorded') = jsonb_build_array(jsonb_build_object('day', :'db'::date, 'late', false)),
  'B stored at 02:59 the next day: not late'
);
select t.check(
  (select c.food_cost = 12450 and c.rations = 2 and not c.late from public.cost_days c where c.day = :'db'),
  'B: two rations at the new cost, 2 × 6 225'
);
select t.check(
  (select l.ration_cost = :live_cost_v1_now from public.cost_day_levels l
   where l.day = :'db' and l.variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'B''s ration cost is today''s'
);
select t.check(
  (select i.quantity = 0.175 and i.unit_price = 50000 from public.cost_day_ingredients i
   where i.day = :'db' and i.ingredient_id = '00000000-0000-0000-0000-00000000e002'),
  'B: chicken 2 × 350 g × 0.25 at the new price'
);
-- (03:00 itself is late: cost_days_rounding.test.sql checks the boundary on its own days.)

-- ---------- 7. Usage across stored and live days ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select public.ingredient_usage(:'da', :'today') as usage_ab \gset
select public.ingredient_usage(:'today'::date - 10, :'db') as usage_old \gset
reset role;
select t.check((:'usage_ab'::jsonb ->> 'used_live_from')::date = :'today', 'A .. today: only today is live');
select t.check(
  t.used(:'usage_ab', '00000000-0000-0000-0000-00000000e002') = 0.250 + 0.175,
  'chicken: A and B from the record; today is live (V1 delivers, but today has no menu)'
);
select t.check(
  (:'usage_ab'::jsonb ->> 'rations')::int = 3 + 2 + 1 and (:'usage_ab'::jsonb ->> 'no_menu_rations')::int = 1,
  'rations: A and B stored, today''s one live without a menu'
);
select t.check(
  (:'usage_ab'::jsonb ->> 'dishes')::int = 3 and (:'usage_ab'::jsonb ->> 'counted_dishes')::int = 3,
  'three dishes, all counted'
);
select t.check(
  (:'usage_old'::jsonb ->> 'used_live_from')::date = :'today'::date - 10,
  'used_live_from: the first day not read from the record'
);
-- The explicit ranges: T-10 .. T-7 are live because the record had not begun; T-6 .. B are read from the record.
select t.check(
  (:'usage_old'::jsonb ->> 'record_start')::date = :'today'::date - 6
    and (:'usage_old'::jsonb ->> 'stored_days')::int = 6
    and (:'usage_old'::jsonb ->> 'live_days')::int = 4,
  'a period starting before the record: six stored days, four live'
);
select t.check(
  (:'usage_old'::jsonb -> 'live_ranges') = jsonb_build_array(jsonb_build_object(
    'from', :'today'::date - 10, 'to', :'today'::date - 7, 'reason', 'before_history'))
  and (:'usage_old'::jsonb -> 'recorded_ranges') = jsonb_build_array(jsonb_build_object(
    'from', :'today'::date - 6, 'to', :'db'::date)),
  'the live range is before the record began; the stored days are one recorded range'
);
select t.check(
  (:'usage_ab'::jsonb -> 'live_ranges') = jsonb_build_array(jsonb_build_object(
    'from', :'today'::date, 'to', :'today'::date, 'reason', 'not_recorded')),
  'A .. today: today is the one live day, not recorded yet'
);

-- ---------- 8. who may call and read ----------
set role anon;
select t.expect_error('select count(*) from public.cost_days', 'permission denied');
select t.expect_error('select count(*) from public.cost_day_levels', 'permission denied');
select t.expect_error('select count(*) from public.cost_day_ingredients', 'permission denied');
select t.expect_error('select public.record_cost_days()', 'permission denied');
select t.expect_error($$select public.finance_food_cost('2026-12-01', '2026-12-31')$$, 'permission denied');
select t.expect_error('select public.finance_food_cost_year(2026)', 'permission denied');
select t.expect_error($$select public.ingredient_price_moves('2026-12-01', '2026-12-31')$$, 'permission denied');
select t.expect_error('select public.redo_cost_day()', 'permission denied');
reset role;

set role authenticated;
-- The manager: no finance figure, no record rows, but the usage (above) and the price moves.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t.check((select count(*) = 0 from public.cost_days), 'a manager reads no stored day');
select t.check((select count(*) = 0 from public.cost_day_levels), 'a manager reads no stored level');
select t.check((select count(*) = 0 from public.cost_day_ingredients), 'a manager reads no stored ingredient');
select t.expect_error(format('select public.finance_food_cost(%L, %L)', :'da', :'db'), 'not_owner');
select t.expect_error('select public.finance_food_cost_year(2026)', 'not_owner');
select t.expect_error('select public.record_cost_days()', 'not_allowed');
select t.expect_error('select public.redo_cost_day()', 'not_owner');
select t.expect_error(
  $$insert into public.cost_days (day, cycle_day, rations, rations_costed, no_menu_rations, food_cost) values ('2025-01-01', 1, 0, 0, 0, 0)$$,
  'permission denied'
);
select public.ingredient_price_moves(:'today', :'today') as moves_manager \gset
-- The kitchen: not even the usage.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
select t.expect_error(format('select public.ingredient_usage(%L, %L)', :'da', :'db'), 'not_allowed');
select t.expect_error(format('select public.ingredient_price_moves(%L, %L)', :'da', :'db'), 'not_allowed');
select t.expect_error('select public.record_cost_days()', 'not_allowed');
-- The owner.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.check((select count(*) = 6 from public.cost_days), 'the owner reads the stored days');
select public.ingredient_price_moves(:'today', :'today') as moves_owner \gset
select public.finance_food_cost(:'today'::date - 7, :'today') as fc_week \gset
select public.finance_food_cost_year(extract(year from :'da'::date)::int) as fc_year \gset
-- An empty day (T-4: no rations, 0) and an uncosted day (X: rations, none costed, null) together: unknown, not 0.
select public.finance_food_cost(:'dx', :'today'::date - 4) as fc_unknown \gset
reset role;

-- ---------- 9. the Finance read functions ----------
select t.check((:'fc_week'::jsonb ->> 'days')::int = 8, 'a week and a day');
select t.check((:'fc_week'::jsonb ->> 'first_record_day')::date = :'today'::date - 6, 'the record''s first day');
select t.check(
  (:'fc_week'::jsonb -> 'unrecorded' -> 0)
    = jsonb_build_object('day', :'today'::date - 7, 'before_history', true, 'reason', 'before_history'),
  'a day before the record is named, never filled'
);
select t.check(
  (:'fc_week'::jsonb ->> 'food_cost')::bigint = 8600 + 12450,
  'food cost: the sum of the stored days (the uncostable day adds nothing)'
);
select t.check(
  (:'fc_week'::jsonb ->> 'partial')::boolean
    and (:'fc_week'::jsonb ->> 'rations_costed')::int = 4 and (:'fc_week'::jsonb ->> 'rations')::int = 6
    and (:'fc_week'::jsonb -> 'food_cost_share_pct') = 'null'::jsonb
    and (:'fc_week'::jsonb -> 'purchases_minus_food_cost') = 'null'::jsonb,
  'partly costed: the partial sum stays, the share and the comparison with purchases are null'
);
select t.check(
  (:'fc_unknown'::jsonb -> 'food_cost') = 'null'::jsonb
    and (:'fc_unknown'::jsonb ->> 'rations')::int = 1 and (:'fc_unknown'::jsonb ->> 'rations_costed')::int = 0,
  'an empty day and an uncosted day: food cost null, never 0'
);
select t.check(
  (select (m -> 'food_cost') = 'null'::jsonb
   from jsonb_array_elements((:'fc_year'::jsonb) -> 'months') m
   where (m ->> 'month_start')::date = date_trunc('month', :'today'::date)::date
     and (m ->> 'rations')::int > 0 and (m ->> 'rations_costed')::int = 0)
  is not false,
  'a month whose rations were all uncosted has no food cost (when such a month exists)'
);
select t.check(
  (:'fc_week'::jsonb ->> 'incomplete_days')::int = 2 and (:'fc_week'::jsonb ->> 'late_days')::int = 4,
  'X and A are incomplete; four days were recorded late'
);
select t.check(
  (select (l ->> 'food_cost')::bigint = 8600 + 12450 and (l ->> 'sales_at_price')::bigint = 4 * 200000
     and (l ->> 'margin')::bigint = 800000 - 21050 and (l ->> 'rations_costed')::int = 4
   from jsonb_array_elements(:'fc_week'::jsonb -> 'levels') l
   where l ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb01'),
  'V1: four rations, their stored cost against the price'
);
select t.check(
  (select (l ->> 'food_cost') is null and (l ->> 'rations_costed')::int = 0 and (l ->> 'margin') is null
   from jsonb_array_elements(:'fc_week'::jsonb -> 'levels') l
   where l ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb02'),
  'V2: never costed, so no figure'
);
select t.check(
  (select (l ->> 'partial')::boolean from jsonb_array_elements(:'fc_week'::jsonb -> 'levels') l
   where l ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb02')
  and (select not (l ->> 'partial')::boolean from jsonb_array_elements(:'fc_week'::jsonb -> 'levels') l
   where l ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb01'),
  'each level says whether it is partial'
);
select t.check(
  (select (d ->> 'recorded')::boolean and (d ->> 'food_cost') is null
   from jsonb_array_elements(:'fc_week'::jsonb -> 'by_day') d where (d ->> 'day')::date = :'dx'),
  'by_day: X recorded, cost unknown'
);
select t.check(
  (select (m ->> 'food_cost')::bigint >= 8600
   from jsonb_array_elements(:'fc_year'::jsonb -> 'months') m
   where (m ->> 'month_start')::date = date_trunc('month', :'da'::date)::date),
  'the year: A''s month has its food cost'
);
select t.check(jsonb_array_length(:'fc_year'::jsonb -> 'months') = 12, 'the year: twelve months');

-- Price moves: chicken 40 000 → 50 000, +25 %. On the active levels' four menu days it is 1 500 g × 0.25 kg / kg =
-- 0.375 kg, 0.09375 a ration-day: +937.5 → 938.
select t.check(
  (select (m ->> 'price_before')::bigint = 40000 and (m ->> 'price_after')::bigint = 50000
     and (m ->> 'change_pct')::numeric = 25.0 and (m ->> 'ration_effect')::bigint = 938 and (m ->> 'on_menu')::boolean
     and m ->> 'last_changed_by_name' = 'Manager'
   from jsonb_array_elements(:'moves_owner'::jsonb -> 'moves') m
   where m ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000e002'),
  'the owner sees the chicken''s move and its effect on a ration'
);
select t.check(
  (select m -> 'ration_effect' = 'null'::jsonb
   from jsonb_array_elements(:'moves_manager'::jsonb -> 'moves') m
   where m ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000e002'),
  'a manager sees the move, not its effect on a ration'
);

-- ---------- 10. redo the latest stored day ----------
-- The latest stored day is B.
select max(c.day) as latest from public.cost_days c \gset
select c.food_cost as latest_cost from public.cost_days c where c.day = :'latest' \gset
update public.ingredients set usual_price = 20000 where id = '00000000-0000-0000-0000-00000000e001';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.redo_cost_day() as redo \gset
reset role;
select t.check((:'redo'::jsonb ->> 'day')::date = :'latest', 'redo takes the latest stored day');
select t.check(
  (select c.redone_at is not null and c.food_cost > :latest_cost from public.cost_days c where c.day = :'latest'),
  'the latest day is re-recorded with the price as it is now'
);
select t.check(
  (select c.food_cost = 8600 and c.redone_at is null from public.cost_days c where c.day = :'da'),
  'an older day stays frozen'
);
select t.check(
  exists (select 1 from public.audit_log a
          where a.subject = 'cost_days:' || :'latest' and a.area = 'finance' and a.action = 'changed'
            and a.actor_name = 'Owner' and a.summary -> 'changes' ? 'food_cost'),
  'the redo is in the audit log, with the cost before and after'
);
-- ---------- 11. the catch-up as the owner and as the server's secret key ----------
-- (After the redo: a run after 23:30 Tashkent stores today too.)
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.record_cost_days() as run_owner \gset
reset role;
-- No signed-in user: only the secret key's role lets it through.
select set_config('request.jwt.claim.sub', '', false);
set role service_role;
select public.record_cost_days() as run_secret \gset
select t.expect_error($$delete from public.cost_days$$, 'permission denied');
select t.expect_error($$update public.cost_day_levels set ration_cost = 1$$, 'permission denied');
reset role;
set role authenticated;
select t.expect_error('select public.record_cost_days()', 'not_allowed');
reset role;
select t.check(jsonb_typeof(:'run_owner'::jsonb -> 'recorded') = 'array', 'the owner runs the catch-up');
select t.check(jsonb_typeof(:'run_secret'::jsonb -> 'recorded') = 'array', 'the secret key runs the catch-up');
select t.check((:'run_secret'::jsonb ->> 'through')::date >= :'db', 'stored through B at least');

-- A day in a closed month is not redone.
insert into public.finance_month_closes (month_start, revenue, order_count, other_income, investor_support, expenses,
  salary_earned, result)
values (date_trunc('month', :'latest'::date)::date, 0, 0, 0, 0, 0, 0, 0);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.expect_error('select public.redo_cost_day()', 'month_closed');
reset role;

rollback;
\o
\echo cost day checks passed
