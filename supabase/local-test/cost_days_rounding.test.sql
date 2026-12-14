-- More checks of the daily cost record (0038_cost_days.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh, on days of its own in 2025 (cost_days.test.sql works around today):
--   - a tiny daily quantity is stored to the millionth, so a period's "used" read from the record equals the live
--     figure, and each stored amount is the stored quantity × that day's price;
--   - the catch-up never writes into a closed month: those days are skipped, reported and left unrecorded, and the
--     later days are still stored;
--   - the on-time boundary: stored before 03:00 of the next day is on time, at 03:00 it is late.
-- One transaction, rolled back at the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP).
-- Users, customers and dishes are made up. Only the last line prints.
\o /dev/null
begin;

create schema t;
grant usage on schema t to anon, authenticated, service_role;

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

create function t.at(p_day date, p_time text)
returns timestamptz
language sql
as $$
  select (p_day::timestamp + p_time::time) at time zone 'Asia/Tashkent';
$$;

create function t.used(p_usage jsonb, p_id uuid)
returns numeric
language sql
as $$
  select (r ->> 'used')::numeric from jsonb_array_elements(p_usage -> 'rows') r where (r ->> 'ingredient_id')::uuid = p_id;
$$;

-- An ingredient_usage result without what says where its figures came from, and without today's usual price.
create function t.usage_body(p_usage jsonb)
returns jsonb
language sql
as $$
  select (p_usage - 'used_live_from' - 'record_start' - 'stored_days' - 'live_days' - 'live_ranges' - 'recorded_ranges' - 'rows')
    || jsonb_build_object('rows', (select coalesce(jsonb_agg(r - 'usual_price'), '[]'::jsonb)
                                   from jsonb_array_elements(p_usage -> 'rows') r));
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner');

-- The record begins on 25 February 2025; February 2025 is closed in Finance.
update private.cost_record_start set first_day = date '2025-02-25';
insert into public.finance_month_closes (month_start, revenue, order_count, other_income, investor_support, expenses,
  salary_earned, result)
values (date '2025-02-01', 0, 0, 0, 0, 0, 0, 0);

select c.id as cat from public.ingredient_categories c where c.sort = 10 \gset
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, usual_price) values
  ('00000000-0000-0000-0000-00000000f001', 'T рис', 'T guruch', :'cat', 'kg', 10000),
  ('00000000-0000-0000-0000-00000000f002', 'T перец', 'T qalampir', :'cat', 'kg', 200000);

-- One dish: 1 000 g a batch with 300 g of rice and 1 g of pepper; a 200 g portion holds 0.2 g of pepper (0.0002 kg),
-- which a thousandth would round to nothing. Batch cost 3 000 + 200 = 3 200: 640 a portion.
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100)
values ('00000000-0000-0000-0000-00000000f0d1', 'T рис с перцем', 'T qalampirli guruch', 200, 130, 3, 1, 28);
insert into public.tech_cards (dish_id, batch_output_g) values ('00000000-0000-0000-0000-00000000f0d1', 1000);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000f0d1', '00000000-0000-0000-0000-00000000f001', 300, 'g', 1),
  ('00000000-0000-0000-0000-00000000f0d1', '00000000-0000-0000-0000-00000000f002', 1, 'g', 2);

-- One level of one meal a day, the dish on every day of the 30-day menu; one ration a day from 25 February to 10 March.
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000fa01', 't-mini', 'T MINI');
insert into public.program_variants (id, program_id, kcal, meals_per_day, price_per_day) values
  ('00000000-0000-0000-0000-00000000fb01', '00000000-0000-0000-0000-00000000fa01', 1200, 1, 100000);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select '00000000-0000-0000-0000-00000000fb01', d, 'breakfast', '00000000-0000-0000-0000-00000000f0d1', 200
from generate_series(1, 30) d;
-- A day is full when every meal the count serves (three at the least) has a dish or is skipped (0046): lunch and
-- dinner are skipped on every day.
insert into public.menu_skips (variant_id, cycle_day, slot)
select '00000000-0000-0000-0000-00000000fb01', d, s::public.meal_slot
from generate_series(1, 30) d, unnest(array['lunch', 'dinner']) s;
insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total, customer_name,
  phone, address, delivery_window)
values ('completed', '00000000-0000-0000-0000-00000000fb01', 'T MINI', 1200, 14, date '2025-02-25', 100000, 1400000,
  'Test R', '+998900000011', 'Street 11', '07:00–09:00');

-- ---------- live, before anything is stored ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_usage(date '2025-03-01', date '2025-03-10') as usage_live \gset
select public.ingredient_usage(date '2025-02-25', date '2025-03-10') as usage_wide_live \gset
reset role;
select t.check(
  t.used(:'usage_live', '00000000-0000-0000-0000-00000000f002') = 0.002,
  'live: ten days of 0.0002 kg of pepper is 0.002 kg'
);
select t.check(
  (:'usage_wide_live'::jsonb -> 'live_ranges') = jsonb_build_array(
    jsonb_build_object('from', '2025-02-25', 'to', '2025-02-28', 'reason', 'month_closed'),
    jsonb_build_object('from', '2025-03-01', 'to', '2025-03-10', 'reason', 'not_recorded')),
  'live ranges name the closed month apart from the days not recorded yet'
);

-- ---------- the catch-up skips the closed month and stores the rest ----------
-- At 03:00 on 10 March: 1 .. 9 March, the 9th exactly at its boundary, so late.
select private.record_cost_days_at(t.at(date '2025-03-10', '03:00')) as run1 \gset
select t.check(
  (:'run1'::jsonb -> 'skipped_closed') = jsonb_build_object('from', '2025-02-25', 'to', '2025-02-28'),
  'the days of the closed month are skipped and reported'
);
select t.check(
  not exists (select 1 from public.cost_days c where c.day < date '2025-03-01'),
  'nothing is written into the closed month'
);
select t.check(
  jsonb_array_length(:'run1'::jsonb -> 'recorded') = 9
    and (select bool_and(c.late) from public.cost_days c where c.day between date '2025-03-01' and date '2025-03-09'),
  'the later days are stored; recorded at or after 03:00 of their next day, they are late'
);
-- At 02:59 on 11 March: the 10th, on time.
select private.record_cost_days_at(t.at(date '2025-03-11', '02:59')) as run2 \gset
select t.check(
  (:'run2'::jsonb -> 'recorded') = jsonb_build_array(jsonb_build_object('day', '2025-03-10', 'late', false))
    and (:'run2'::jsonb -> 'skipped_closed') = jsonb_build_object('from', '2025-02-25', 'to', '2025-02-28'),
  'stored before 03:00 of the next day: on time; the closed month''s days are still reported (0039: every call while they are unrecorded)'
);

-- ---------- stored to the millionth ----------
select t.check(
  (select bool_and(i.quantity = 0.0002 and i.amount = 40) and count(*) = 10
   from public.cost_day_ingredients i where i.ingredient_id = '00000000-0000-0000-0000-00000000f002'),
  'each day stores 0.000200 kg of pepper and its amount, 40 UZS'
);
select t.check(
  (select bool_and(i.amount = round(i.quantity * i.unit_price)) from public.cost_day_ingredients i),
  'every stored amount is the stored quantity × that day''s price'
);
select t.check(
  (select bool_and(c.food_cost = 640) from public.cost_days c),
  'each day: one ration at 640'
);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_usage(date '2025-03-01', date '2025-03-10') as usage_stored \gset
select public.ingredient_usage(date '2025-02-25', date '2025-03-10') as usage_wide \gset
select public.finance_food_cost(date '2025-02-25', date '2025-03-10') as fc \gset
reset role;
select t.check(
  (:'usage_stored'::jsonb ->> 'stored_days')::int = 10 and (:'usage_stored'::jsonb ->> 'live_days')::int = 0,
  'the ten days are read from the record'
);
select t.check(
  t.used(:'usage_stored', '00000000-0000-0000-0000-00000000f002') = 0.002
    and t.usage_body(:'usage_stored') = t.usage_body(:'usage_live'),
  'stored and live agree over the period, to the thousandth'
);
select t.check(
  (:'usage_wide'::jsonb -> 'live_ranges') = jsonb_build_array(
    jsonb_build_object('from', '2025-02-25', 'to', '2025-02-28', 'reason', 'month_closed'))
  and (:'usage_wide'::jsonb -> 'recorded_ranges') = jsonb_build_array(
    jsonb_build_object('from', '2025-03-01', 'to', '2025-03-10')),
  'Usage: the closed month is live, the rest recorded'
);
select t.check(
  (select count(*) = 4 and bool_and(u ->> 'reason' = 'month_closed' and not (u ->> 'before_history')::boolean)
   from jsonb_array_elements(:'fc' ::jsonb -> 'unrecorded') u),
  'Finance names the closed month''s days as unrecorded, month_closed'
);
select t.check(
  (:'fc'::jsonb ->> 'food_cost')::bigint = 6400 and not (:'fc'::jsonb ->> 'partial')::boolean,
  'Finance: ten costed days, not partial'
);

rollback;
\o
\echo cost day rounding checks passed
