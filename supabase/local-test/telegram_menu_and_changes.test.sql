-- Checks of the change notices and the menu queue (0042_telegram_menu_and_changes.sql) on the throwaway local Postgres
-- of scripts/test-migrations.sh, which runs every supabase/local-test/*.test.sql after the migrations. One transaction,
-- rolled back at the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP). Users, dishes,
-- programs and orders are made up. The writes run as the migration role with request.jwt.claim.sub set, so auth.uid()
-- is the made-up user, as it is for a request in Supabase. The checks print nothing; only the last line says they passed.
\o /dev/null
begin;

create schema t;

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

-- The latest change notice about a table, or null.
create function t.change(p_table text)
returns jsonb
language sql
as $$
  select o.payload from public.telegram_outbox o
  where o.kind = 'change' and o.payload ->> 'table' = p_table
  order by o.id desc limit 1
$$;

create function t.changes(p_table text)
returns int
language sql
as $$
  select count(*)::int from public.telegram_outbox o where o.kind = 'change' and o.payload ->> 'table' = p_table
$$;

-- ---------- people ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000042a1', 'chef@example.test'),
  ('00000000-0000-0000-0000-0000000042b1', 'customer@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000042a1', 'Алишер', 'manager');

-- ---------- 1. kinds ----------
select t.check(private.telegram_kind_on('change') and private.telegram_kind_on('menu'), 'change and menu are always on');
select t.check(private.telegram_kind_on('payroll') and private.telegram_kind_on('team'), 'payroll and team default to on');
insert into public.settings (key, value) values ('telegram_owner_kinds', '{"payroll": false}');
select t.check(not private.telegram_kind_on('payroll'), 'a stored choice still wins');
select t.check(private.telegram_kind_on('team'), 'a kind not stored keeps its default');
delete from public.settings where key = 'telegram_owner_kinds';

-- ---------- 2. nobody signed in, or a customer: nothing ----------
select set_config('request.jwt.claim.sub', '', true);
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000042d1', 'Palov', 'Плов');
select t.check(t.changes('dishes') = 0, 'no notice without a signed-in user');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000042b1', true);
update public.dishes set default_weight_g = 310 where id = '00000000-0000-0000-0000-0000000042d1';
select t.check(t.changes('dishes') = 0, 'no notice for a customer');

-- ---------- 3. a dish: added, changed, merged into one notice ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000042a1', true);
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000042d2', 'Shorva', 'Шурпа');
select t.check(t.changes('dishes') = 1, 'one notice for the new dish');
select t.check(
  t.change('dishes') @> '{"table": "dishes", "actions": ["added"], "items": ["Шурпа"], "count": 1, "actor": "Алишер"}',
  'the new dish notice'
);
update public.dishes set default_weight_g = 350 where id = '00000000-0000-0000-0000-0000000042d2';
select t.check(t.changes('dishes') = 1, 'the edit joins the pending notice');
select t.check(
  t.change('dishes') @> '{"actions": ["added", "changed"], "count": 2, "detail": {"fields": ["default_weight_g"], "changes": {"default_weight_g": {"from": 300, "to": 350}}}}',
  'actions and the quoted change'
);
-- Only updated_at: nothing.
update public.dishes set updated_at = now() + interval '1 minute' where id = '00000000-0000-0000-0000-0000000042d2';
select t.check((t.change('dishes') ->> 'count')::int = 2, 'an updated_at touch is ignored');
-- The same values again: nothing.
update public.dishes set default_weight_g = 350 where id = '00000000-0000-0000-0000-0000000042d2';
select t.check((t.change('dishes') ->> 'count')::int = 2, 'an update that changes nothing is ignored');
-- A second dish in the same save: two items, no detail.
update public.dishes set active = false where id = '00000000-0000-0000-0000-0000000042d1';
select t.check(
  t.change('dishes') -> 'items' = '["Шурпа", "Плов"]' and not (t.change('dishes') ? 'detail'),
  'two items, the detail dropped'
);
-- Archived.
update public.dishes set archived_at = now() where id = '00000000-0000-0000-0000-0000000042d1';
select t.check(t.change('dishes') -> 'actions' @> '["archived"]', 'archived');
-- A recalculation "from the card" is not a notice.
update public.dishes set nutrition_from_card = true where id = '00000000-0000-0000-0000-0000000042d2';
select (t.change('dishes') ->> 'count')::int as dish_count \gset
update public.dishes set kcal_100 = 123.4, protein_100 = 9 where id = '00000000-0000-0000-0000-0000000042d2';
select t.check((t.change('dishes') ->> 'count')::int = :dish_count, 'a recalculated dish is not a notice');

-- ---------- 4. the menu ----------
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000042f1', 't-tg-balance', 'BALANCE');
insert into public.program_variants (id, program_id, kcal, price_per_day)
values ('00000000-0000-0000-0000-0000000042f2', '00000000-0000-0000-0000-0000000042f1', 1800, 255000);
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000042d3', 'Salat', 'Салат');
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values
  ('00000000-0000-0000-0000-0000000042f2', 14, 'breakfast', '00000000-0000-0000-0000-0000000042d3', 250),
  ('00000000-0000-0000-0000-0000000042f2', 14, 'lunch', '00000000-0000-0000-0000-0000000042d3', 300);
select t.check(t.changes('menu_items') = 1, 'one notice for a menu day');
select t.check(
  t.change('menu_items') @> '{"items": ["день 14 · BALANCE 1800"], "count": 2}' and not (t.change('menu_items') ? 'detail'),
  'the menu day label, no grams'
);

-- ---------- 5. customer notes: nothing personal ----------
insert into public.customer_notes (phone, note) values ('+998901234567', 'Звонить после 18:00');
select t.check(t.changes('customer_notes') = 1, 'a customer note notice');
select t.check(
  t.change('customer_notes') ->> 'items' = '[]' and position('+998' in t.change('customer_notes')::text) = 0
    and position('Звонить' in t.change('customer_notes')::text) = 0,
  'no phone and no note text'
);

-- ---------- 6. orders ----------
insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total, customer_name,
  phone, address, delivery_window)
values ('new', '00000000-0000-0000-0000-0000000042f2', 'BALANCE', 1800, 7, current_date + 3, 255000, 1785000,
  'Тест Клиент', '+998900000042', 'ул. Тестовая 1', '07:00–09:00')
returning id as order_id, number as order_number \gset
update public.orders set status = 'confirmed' where id = :'order_id';
select t.check(
  t.change('orders') @> jsonb_build_object('actions', '["added", "status"]'::jsonb, 'items', jsonb_build_array('№ ' || :order_number))
    and t.change('orders') #>> '{detail,changes,status,to}' = 'confirmed',
  'a staff order and its status move'
);
select t.check(
  position('Тест' in t.change('orders')::text) = 0 and position('+998' in t.change('orders')::text) = 0
    and position('Тестовая' in t.change('orders')::text) = 0,
  'no customer data in the order notice'
);
select (t.change('orders') ->> 'count')::int as order_count \gset
update public.orders set status = 'paid', payment_method = 'cash' where id = :'order_id';
select t.check((t.change('orders') ->> 'count')::int = :order_count, 'paid stays an order message only');
update public.orders set staff_note = 'Позвонить' where id = :'order_id';
select t.check(
  t.change('orders') -> 'actions' @> '["note"]' and position('Позвонить' in t.change('orders')::text) = 0,
  'a staff note change, without its text'
);

-- ---------- 7. settings and the catalogue through the audit log ----------
insert into public.settings (key, value) values ('order_cutoff_hour', '14')
on conflict (key) do update set value = '14';
update public.settings set value = '15' where key = 'order_cutoff_hour';
select t.check(
  t.change('settings') -> 'items' = '["order_cutoff_hour"]'
    and t.change('settings') #> '{detail,changes,value,to}' = '15',
  'a setting, with its new value'
);
update public.program_variants set price_per_day = 265000 where id = '00000000-0000-0000-0000-0000000042f2';
select t.check(
  t.change('program_variants') @> '{"items": ["BALANCE 1800"], "detail": {"changes": {"price_per_day": {"from": 255000, "to": 265000}}}}',
  'a level price change'
);

-- ---------- 7b. tech cards: a save that changes nothing is not a notice ----------
select c.id as tc_cat from public.ingredient_categories c order by c.sort limit 1 \gset
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, usual_price) values
  ('00000000-0000-0000-0000-0000000042e1', 'T рис', 'T guruch', :'tc_cat', 'kg', 10000),
  ('00000000-0000-0000-0000-0000000042e2', 'T морковь', 'T sabzi', :'tc_cat', 'kg', 8000);
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000042d4', 'Osh', 'Плов с морковью');
select public.tech_card_save(
  '00000000-0000-0000-0000-0000000042d4', 1000, 'Варить', '',
  '[{"ingredient_id": "00000000-0000-0000-0000-0000000042e1", "quantity": 300, "unit": "g"},
    {"ingredient_id": "00000000-0000-0000-0000-0000000042e2", "quantity": 200, "unit": "g"}]', null
) ->> 'updated_at' as tc_at \gset
select t.check(
  t.changes('tech_cards') = 1 and t.change('tech_cards') @> '{"actions": ["added"], "items": ["Плов с морковью"], "count": 1}',
  'a new card is one notice, its lines included'
);
-- Saved again as it is: the lines are deleted and inserted again, and nothing is queued.
select public.tech_card_save(
  '00000000-0000-0000-0000-0000000042d4', 1000, 'Варить', '',
  '[{"ingredient_id": "00000000-0000-0000-0000-0000000042e1", "quantity": 300, "unit": "g"},
    {"ingredient_id": "00000000-0000-0000-0000-0000000042e2", "quantity": 200, "unit": "g"}]', :'tc_at'
) ->> 'updated_at' as tc_at \gset
select t.check(
  t.changes('tech_cards') = 1 and (t.change('tech_cards') ->> 'count')::int = 1,
  'an unchanged save of a card queues nothing'
);
-- One quantity changed: the lines notice.
select public.tech_card_save(
  '00000000-0000-0000-0000-0000000042d4', 1000, 'Варить', '',
  '[{"ingredient_id": "00000000-0000-0000-0000-0000000042e1", "quantity": 320, "unit": "g"},
    {"ingredient_id": "00000000-0000-0000-0000-0000000042e2", "quantity": 200, "unit": "g"}]', :'tc_at'
) ->> 'updated_at' as tc_at \gset
select t.check(
  t.change('tech_cards') @> '{"actions": ["added", "lines"], "items": ["Плов с морковью"], "count": 2}',
  'a changed line is a notice'
);
-- The dish deleted, its card and lines with it: the dish's notice only, nothing nameless about the card.
delete from public.dishes where id = '00000000-0000-0000-0000-0000000042d4';
select t.check(
  (t.change('tech_cards') ->> 'count')::int = 2 and t.changes('tech_cards') = 1,
  'no tech card notice for a card deleted with its dish'
);
select t.check(t.change('dishes') -> 'actions' @> '["deleted"]', 'the dish deletion is the notice');

-- ---------- 8. the menu queue ----------
-- A day whose cycle day is 14 (anchor 2026-12-01, or whatever the settings hold).
select (private.cycle_anchor() + 13) as menu_day \gset
select t.check(public.telegram_queue_menu(:'menu_day'::date) = 'queued', 'menu queued');
select t.check(public.telegram_queue_menu(:'menu_day'::date) = 'exists', 'menu queued once');
select t.check(
  (select o.payload from public.telegram_outbox o where o.dedupe_key = 'menu:' || :'menu_day')
    = jsonb_build_object('day', :'menu_day'::date, 'cycle_day', 14),
  'the menu payload'
);
select t.check(public.telegram_queue_menu(:'menu_day'::date + 1) = 'no_menu', 'no menu on a day without dishes');
select t.check(
  not has_function_privilege('authenticated', 'public.telegram_queue_menu(date)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_queue_menu(date)', 'execute'),
  'telegram_queue_menu is for the server only'
);

-- ---------- 9. the menu card's money rows ----------
-- A level whose day is full and costed: a 1 000 g batch with 500 g of rice at 10 000 a kg costs 5 000, so 200 g + 300 g
-- of it cost 2 500; sold at 30 000 a day: margin 27 500, 91.7 %.
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000042d5', 'Guruch', 'Рис');
select public.tech_card_save(
  '00000000-0000-0000-0000-0000000042d5', 1000, '', '',
  '[{"ingredient_id": "00000000-0000-0000-0000-0000000042e1", "quantity": 500, "unit": "g"}]', null
);
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000042f3', 't-tg-light', 'LIGHT');
insert into public.program_variants (id, program_id, kcal, price_per_day, meals_per_day) values
  ('00000000-0000-0000-0000-0000000042f4', '00000000-0000-0000-0000-0000000042f3', 1200, 30000, 2),
  ('00000000-0000-0000-0000-0000000042f5', '00000000-0000-0000-0000-0000000042f3', 1500, 32000, 3);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values
  ('00000000-0000-0000-0000-0000000042f4', 20, 'breakfast', '00000000-0000-0000-0000-0000000042d5', 200),
  ('00000000-0000-0000-0000-0000000042f4', 20, 'lunch', '00000000-0000-0000-0000-0000000042d5', 300),
  -- Not full (3 meals, 2 dishes): no cost, though both dishes have one.
  ('00000000-0000-0000-0000-0000000042f5', 20, 'breakfast', '00000000-0000-0000-0000-0000000042d5', 200),
  ('00000000-0000-0000-0000-0000000042f5', 20, 'lunch', '00000000-0000-0000-0000-0000000042d5', 300);
-- A day is full when every meal its count serves (three at the least) has a dish or is skipped (0046, menu_skips): 1200
-- skips dinner that day.
insert into public.menu_skips (variant_id, cycle_day, slot) values ('00000000-0000-0000-0000-0000000042f4', 20, 'dinner');
select t.check(
  (select row(c.price_per_day, c.items, c.missing, c.cost, c.margin, c.margin_pct)::text
     from public.telegram_menu_costs(20) c where c.variant_id = '00000000-0000-0000-0000-0000000042f4')
    = row(30000::bigint, 2, 0, 2500::bigint, 27500::bigint, 91.7)::text,
  'a full, costed day: cost, margin and percent'
);
select t.check(
  (select c.cost is null and c.margin is null and c.margin_pct is null and c.missing = 0 and c.items = 2
     from public.telegram_menu_costs(20) c where c.variant_id = '00000000-0000-0000-0000-0000000042f5'),
  'a day that is not full has no cost'
);
-- Day 14 of BALANCE 1800: two dishes without a tech card, so no cost and missing 2.
select t.check(
  (select c.cost is null and c.missing = 2 and c.items = 2 and c.price_per_day = 265000
     from public.telegram_menu_costs(14) c where c.variant_id = '00000000-0000-0000-0000-0000000042f2'),
  'dishes without a known cost are counted, and the cost stays unknown'
);
-- The same figures as ration_costs (0023) for that day, run as an owner.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000042a2', 'owner@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000042a2', 'Владелец', 'owner');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000042a2', true);
create temp table t_ration as
select (l ->> 'variant_id')::uuid as variant_id, l -> 'days' -> 0 as day
from jsonb_array_elements(public.ration_costs(20) -> 'levels') as r(l)
where jsonb_array_length(l -> 'days') > 0;
select t.check(
  (select count(*) = 2 from t_ration)
    and not exists (
      select 1
      from t_ration r
      join public.telegram_menu_costs(20) c on c.variant_id = r.variant_id
      where (r.day ->> 'cost')::bigint is distinct from c.cost
         or (r.day ->> 'margin')::bigint is distinct from c.margin
         or (r.day ->> 'margin_pct')::numeric is distinct from c.margin_pct
         or (r.day ->> 'missing')::int <> c.missing
         or (r.day ->> 'items')::int <> c.items
    ),
  'the same cost, margin, percent and missing count as ration_costs'
);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000042a1', true);
select t.check(not exists (select 1 from public.telegram_menu_costs(31)), 'no rows for a day outside the cycle');
select t.check(
  not has_function_privilege('authenticated', 'public.telegram_menu_costs(int)', 'execute')
    and not has_function_privilege('anon', 'public.telegram_menu_costs(int)', 'execute')
    and has_function_privilege('service_role', 'public.telegram_menu_costs(int)', 'execute'),
  'telegram_menu_costs is for the server only'
);

rollback;
\o
\echo telegram menu and change checks passed
