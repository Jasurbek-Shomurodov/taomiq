-- Checks of the calorie levels (0046_calorie_levels.sql) on the throwaway local Postgres of scripts/test-migrations.sh,
-- which runs every supabase/local-test/*.test.sql after the migrations. One transaction, rolled back at the end: nothing
-- stays. A failed check raises and stops the script (ON_ERROR_STOP). People, programs and orders are made up. The calls
-- run as the migration role with request.jwt.claim.sub set, so auth.uid() is the made-up user, as it is for a request
-- in Supabase; the grants are checked with has_function_privilege. The checks print nothing; only the last line says
-- they passed.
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

-- The error of a statement as "message|detail", or null when it succeeds.
create function t.error_of(p_sql text)
returns text
language plpgsql
as $$
declare
  v_detail text;
begin
  execute p_sql;
  return null;
exception
  when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    return sqlerrm || '|' || coalesce(v_detail, '');
end;
$$;

create function t.as_user(p_user uuid)
returns void
language sql
as $$
  select set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
$$;

-- ---------- data ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000046a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000046a2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000046a3', 'kitchen@example.test'),
  ('00000000-0000-0000-0000-0000000046a4', 'customer@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000046a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000046a2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000046a3', 'Kitchen', 'admin');
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000046b1', 't-levels', 'TLEVELS');
insert into public.program_variants (id, program_id, kcal, meals_per_day, price_per_day, sort, active) values
  ('00000000-0000-0000-0000-0000000046c1', '00000000-0000-0000-0000-0000000046b1', 1800, 5, 255000, 1, true),
  ('00000000-0000-0000-0000-0000000046c2', '00000000-0000-0000-0000-0000000046b1', 2200, 5, 285000, 2, true);
insert into public.dishes (id, name_uz, name_ru) values
  ('00000000-0000-0000-0000-0000000046d1', 'Palov', 'Плов'),
  ('00000000-0000-0000-0000-0000000046d2', 'Shurva', 'Шурпа');
-- Шурпа is on 1800's menu only (day 1 dinner).
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
values ('00000000-0000-0000-0000-0000000046c1', 1, 'dinner', '00000000-0000-0000-0000-0000000046d2', 300);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select '00000000-0000-0000-0000-0000000046c2', d, 'lunch', '00000000-0000-0000-0000-0000000046d1', 300
from generate_series(1, 30) d;

-- A live order on 1800.
insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total, customer_name,
  phone, address, delivery_window)
values ('paid', '00000000-0000-0000-0000-0000000046c1', 'TLEVELS', 1800, 7, current_date, 255000, 1785000,
  'Test A', '+998900000001', 'Test street 1', '07:00–09:00')
returning id as live_order \gset

-- ---------- 1. the column and its checks ----------
select t.check(
  (select archived_at is null from public.program_variants where id = '00000000-0000-0000-0000-0000000046c1'),
  'existing levels are not archived'
);
select t.check(
  t.error_of($$update public.program_variants set price_per_day = 0 where id = '00000000-0000-0000-0000-0000000046c1'$$)
    like '%program_variants_active_priced%',
  'a level on the site needs a price'
);
select t.check(
  t.error_of($$update public.program_variants set archived_at = now() where id = '00000000-0000-0000-0000-0000000046c1'$$)
    like '%program_variants_archived_hidden%',
  'an archived level is never on the site'
);

-- ---------- 2. the setting ----------
select t.check((select value = 'false'::jsonb from public.settings where key = 'levels_managers'), 'the switch starts off');
select t.check(
  t.error_of($$update public.settings set value = '"yes"' where key = 'levels_managers'$$) like 'bad_setting|levels_managers',
  'the switch is a boolean'
);

-- ---------- 3. who may edit levels ----------
select t.as_user('00000000-0000-0000-0000-0000000046a1');
select t.check(private.can_edit_levels(), 'the owner');
select t.as_user('00000000-0000-0000-0000-0000000046a2');
select t.check(not private.can_edit_levels(), 'a manager, switch off');
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 1600, 5)$$) like 'not_allowed|%',
  'a manager cannot add while the switch is off'
);
update public.settings set value = 'true' where key = 'levels_managers';
select t.check(private.can_edit_levels(), 'a manager, switch on');
select t.as_user('00000000-0000-0000-0000-0000000046a3');
select t.check(not private.can_edit_levels(), 'an admin, never');
select t.check(
  t.error_of($$select public.program_level_usage()$$) like 'not_allowed|%',
  'an admin cannot read the usage'
);
select t.as_user('00000000-0000-0000-0000-0000000046a4');
select t.check(not private.can_edit_levels(), 'a customer, never');
select t.as_user(null);
select t.check(not private.can_edit_levels(), 'nobody signed in');

select t.check(
  not has_function_privilege('anon', 'public.add_program_level(uuid, int, int, int)', 'execute')
    and has_function_privilege('authenticated', 'public.add_program_level(uuid, int, int, int)', 'execute')
    and not has_function_privilege('anon', 'public.update_program_level(uuid, int, int)', 'execute')
    and not has_function_privilege('anon', 'public.archive_program_level(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.restore_program_level(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.delete_program_level(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.program_level_usage()', 'execute')
    and not has_function_privilege('authenticated', 'private.level_live_orders(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.sort_program_levels(uuid)', 'execute'),
  'the RPCs are for signed-in users only, the helpers for nobody'
);

-- ---------- 4. add ----------
select t.as_user('00000000-0000-0000-0000-0000000046a1');
select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 2000, 4, 270000) as owner_level \gset
select t.check(
  (select not active and archived_at is null and price_per_day = 270000 and meals_per_day = 4 and kcal = 2000
   from public.program_variants where id = :'owner_level'),
  'the owner''s new level: hidden, priced, four meals'
);
select t.check(
  (select string_agg(kcal::text || ':' || sort::text, ',' order by sort) from public.program_variants
   where program_id = '00000000-0000-0000-0000-0000000046b1') = '1800:1,2000:2,2200:3',
  'sort follows the calories'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 2000, 5)$$) like 'duplicate_kcal|%',
  'the same calories twice in a program'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 400, 5)$$) like 'invalid_level|%',
  'too few calories'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 1600, 9)$$) like 'invalid_level|%',
  'more than eight meals (0048; five before it)'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 1600, 2)$$) like 'invalid_level|%',
  'fewer than three meals'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b9', 1600, 5)$$) like 'invalid_level|%',
  'no such program'
);

select t.as_user('00000000-0000-0000-0000-0000000046a2');
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 1600, 5, 200000)$$) like 'not_allowed|%',
  'a manager never sets a price'
);
select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 1600, 5) as manager_level \gset
select t.check(
  (select not active and price_per_day = 0 and sort = 1 from public.program_variants where id = :'manager_level'),
  'the manager''s new level: hidden, price 0, first by calories'
);
select t.check(
  t.error_of(format($$update public.program_variants set active = true where id = %L$$, :'manager_level'))
    like '%program_variants_active_priced%',
  'it cannot go on the site at price 0'
);

-- ---------- 5. edit ----------
select t.as_user('00000000-0000-0000-0000-0000000046a1');
select t.check(
  t.error_of($$select public.update_program_level('00000000-0000-0000-0000-0000000046c1', 1900, 5)$$) = 'live_orders|1',
  'calories cannot change under a live order'
);
select t.check(
  t.error_of($$select public.update_program_level('00000000-0000-0000-0000-0000000046c1', 1800, 4)$$) = 'live_orders|1',
  'nor the meals'
);
select t.check(
  t.error_of(format($$select public.update_program_level(%L, 2000, 2)$$, :'owner_level')) like 'invalid_level|%',
  'never fewer than three meals'
);
select public.update_program_level(:'owner_level', 2100, 5);
select t.check(
  (select string_agg(kcal::text || ':' || sort::text, ',' order by sort) from public.program_variants
   where program_id = '00000000-0000-0000-0000-0000000046b1') = '1600:1,1800:2,2100:3,2200:4',
  'a calorie change re-sorts the program'
);
select t.check(
  t.error_of(format($$select public.update_program_level(%L, 2200, 5)$$, :'owner_level')) like 'duplicate_kcal|%',
  'a change onto another level''s calories'
);
select t.check(
  t.error_of($$select public.update_program_level('00000000-0000-0000-0000-0000000046b9', 2000, 5)$$) like 'not_found|%',
  'no such level'
);

-- The audit log and the owner group's notice.
select t.check(
  (select a.summary #>> '{changes,kcal,from}' = '2000' and a.summary #>> '{changes,kcal,to}' = '2100'
     and (a.summary -> 'changes') ? 'meals_per_day'
   from public.audit_log a where a.subject = 'program_variants:' || :'owner_level' and a.action = 'changed'
   order by a.id desc limit 1),
  'the calorie and meal change is in the audit log'
);
select t.check(
  (select o.payload -> 'items' ? 'TLEVELS 2100' and o.payload -> 'actions' ? 'changed'
   from public.telegram_outbox o
   where o.kind = 'change' and o.payload ->> 'table' = 'program_variants' and o.payload ->> 'actor' = 'Owner'
   order by o.id desc limit 1),
  'and in the owner group''s change notice (one notice for the owner''s level changes of this save)'
);

-- ---------- 5b. an order is written only on a level on the site, with its calories ----------
select t.check(
  t.error_of($$insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total,
      customer_name, phone, address, delivery_window)
    values ('new', '00000000-0000-0000-0000-0000000046c1', 'TLEVELS', 1900, 7, current_date, 255000, 1785000,
      'Test B', '+998900000002', 'Test street 2', '07:00–09:00')$$) like 'invalid_variant|%',
  'an order whose calories are not the level''s'
);
select t.check(
  t.error_of(format($$insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day,
      total, customer_name, phone, address, delivery_window)
    values ('new', %L, 'TLEVELS', 1600, 7, current_date, 1000, 7000,
      'Test B', '+998900000002', 'Test street 2', '07:00–09:00')$$, :'manager_level')) like 'invalid_variant|%',
  'an order on a hidden level'
);
select t.check(
  t.error_of(format($$update public.orders set variant_id = %L where id = %L$$, :'manager_level', :'live_order'))
    like 'invalid_variant|%',
  'an order moved onto a hidden level'
);
select t.check(
  t.error_of(format($$update public.orders set variant_id = '00000000-0000-0000-0000-0000000046c2', kcal = 2200 where id = %L$$,
    :'live_order')) is null,
  'an order moved onto another level on the site, with its calories'
);
update public.orders set variant_id = '00000000-0000-0000-0000-0000000046c1', kcal = 1800 where id = :'live_order';

-- ---------- 6. archive and restore ----------
select t.check(
  t.error_of($$select public.archive_program_level('00000000-0000-0000-0000-0000000046c1')$$) = 'live_orders|1',
  'no archive while the kitchen still cooks it'
);
select t.check(
  t.error_of($$update public.dishes set archived_at = now() where id = '00000000-0000-0000-0000-0000000046d2'$$)
    = 'dish_on_menu|1',
  'a dish on a level''s menu is not archived'
);
update public.orders set status = 'cancelled', cancel_reason = 'test over' where id = :'live_order';
select public.archive_program_level('00000000-0000-0000-0000-0000000046c1');
select t.check(
  t.error_of($$insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total,
      customer_name, phone, address, delivery_window)
    values ('new', '00000000-0000-0000-0000-0000000046c1', 'TLEVELS', 1800, 7, current_date, 255000, 1785000,
      'Test B', '+998900000002', 'Test street 2', '07:00–09:00')$$) like 'invalid_variant|%',
  'an order on an archived level'
);
update public.dishes set archived_at = now() where id = '00000000-0000-0000-0000-0000000046d2';
select t.check(
  (select archived_at is not null from public.dishes where id = '00000000-0000-0000-0000-0000000046d2'),
  'a dish only on an archived level can be archived'
);
select t.check(
  (select archived_at is not null and not active from public.program_variants where id = '00000000-0000-0000-0000-0000000046c1'),
  'archived: off the site'
);
select t.check(
  t.error_of($$select public.update_program_level('00000000-0000-0000-0000-0000000046c1', 1850, 5)$$) like 'archived|%',
  'an archived level is not edited'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000046b1', 1800, 5)$$) like 'duplicate_kcal_archived|%',
  'its calories are taken by the archive'
);
select t.check(
  t.error_of($$select private.order_plan_price('00000000-0000-0000-0000-0000000046c1', 7)$$) like 'invalid_variant|%',
  'an archived level cannot be ordered'
);
select t.check(
  not exists (
    select 1 from jsonb_array_elements(public.ration_costs() -> 'levels') l
    where l ->> 'variant_id' = '00000000-0000-0000-0000-0000000046c1'
  ) and exists (
    select 1 from jsonb_array_elements(public.ration_costs() -> 'levels') l
    where l ->> 'variant_id' = '00000000-0000-0000-0000-0000000046c2'
  ),
  'ration costs leave the archived level out'
);
select t.check(
  (select a.summary #>> '{changes,archived_at,from}' is null and a.summary #> '{changes,archived_at,to}' is not null
     and (a.summary ->> 'archived')::boolean
   from public.audit_log a where a.subject = 'program_variants:00000000-0000-0000-0000-0000000046c1'
   order by a.id desc limit 1),
  'the archive is in the audit log'
);
select public.archive_program_level('00000000-0000-0000-0000-0000000046c1');
select t.check(
  public.restore_program_level('00000000-0000-0000-0000-0000000046c1') = 1,
  'the restore says it removed one menu row'
);
select t.check(
  (select archived_at is null and not active from public.program_variants where id = '00000000-0000-0000-0000-0000000046c1'),
  'restored: back, hidden'
);
select t.check(
  not exists (select 1 from public.menu_items where dish_id = '00000000-0000-0000-0000-0000000046d2'),
  'without the archived dish on its menu'
);
select t.check(public.restore_program_level('00000000-0000-0000-0000-0000000046c1') = 0, 'restoring twice does nothing');

-- ---------- 8. a level on the site is the owner's ----------
select t.as_user('00000000-0000-0000-0000-0000000046a2');
select t.check(
  t.error_of($$select public.update_program_level('00000000-0000-0000-0000-0000000046c2', 2300, 5)$$) like 'level_on_site|%',
  'a manager does not change a level on the site'
);
select t.check(
  t.error_of($$select public.archive_program_level('00000000-0000-0000-0000-0000000046c2')$$) like 'level_on_site|%',
  'nor archive it'
);
select t.check(
  t.error_of($$select public.delete_program_level('00000000-0000-0000-0000-0000000046c2')$$) like 'level_on_site|%',
  'nor delete it'
);
select public.update_program_level(:'manager_level', 1650, 4);
select public.archive_program_level(:'manager_level');
select public.restore_program_level(:'manager_level');
select t.check(
  (select kcal = 1650 and meals_per_day = 4 and archived_at is null and not active
   from public.program_variants where id = :'manager_level'),
  'a manager changes, archives and restores a hidden level'
);

-- ---------- 9. skipped meals and the full day ----------
-- 2200 (five meals) has lunch on all 30 days. As the manager (staff): skips are written like menu rows.
insert into public.menu_skips (variant_id, cycle_day, slot) values
  ('00000000-0000-0000-0000-0000000046c2', 1, 'breakfast'),
  ('00000000-0000-0000-0000-0000000046c2', 1, 'snack1'),
  ('00000000-0000-0000-0000-0000000046c2', 1, 'snack2');
select t.check(
  not private.menu_day_full('00000000-0000-0000-0000-0000000046c2', 1, 5),
  'a needed meal without a dish (dinner) is not full'
);
insert into public.menu_skips (variant_id, cycle_day, slot) values ('00000000-0000-0000-0000-0000000046c2', 1, 'dinner');
select t.check(
  private.menu_day_full('00000000-0000-0000-0000-0000000046c2', 1, 5),
  'every needed meal has a dish: full'
);
select t.check(
  not private.menu_day_full('00000000-0000-0000-0000-0000000046c2', 2, 5),
  'a day without skips needs all five'
);
select t.check(
  private.served_slots(3) = array['breakfast', 'lunch', 'dinner']::public.meal_slot[]
    and private.served_slots(4) = array['breakfast', 'snack1', 'lunch', 'dinner']::public.meal_slot[]
    and private.served_slots(5) = array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner']::public.meal_slot[],
  'the meals a count serves (menu-board.ts servedSlots)'
);
select t.check(
  t.error_of($$insert into public.menu_skips (variant_id, cycle_day, slot)
    values ('00000000-0000-0000-0000-0000000046c2', 61, 'lunch')$$) like '%menu_skips_cycle_day_check%',
  'a skip is on a cycle day (1..60 since 0049)'
);

select t.as_user('00000000-0000-0000-0000-0000000046a1');
select t.check(
  (select (d ->> 'full')::boolean
   from jsonb_array_elements(public.ration_costs(1) -> 'levels') l, jsonb_array_elements(l -> 'days') d
   where l ->> 'variant_id' = '00000000-0000-0000-0000-0000000046c2'),
  'ration_costs: day 1 is full with its skips'
);
select t.check(
  (select not (d ->> 'full')::boolean
   from jsonb_array_elements(public.ration_costs(2) -> 'levels') l, jsonb_array_elements(l -> 'days') d
   where l ->> 'variant_id' = '00000000-0000-0000-0000-0000000046c2'),
  'ration_costs: day 2 is not (one dish of five)'
);
select t.check(
  (select (l ->> 'days_not_full')::int = 29
   from jsonb_array_elements(public.ration_costs() -> 'levels') l
   where l ->> 'variant_id' = '00000000-0000-0000-0000-0000000046c2'),
  'ration_costs: 29 of 30 days not full'
);

-- A dish wins: no skip where the level has a dish, and a dish put in a skipped meal removes the skip.
select t.check(
  t.error_of($$insert into public.menu_skips (variant_id, cycle_day, slot)
    values ('00000000-0000-0000-0000-0000000046c2', 1, 'lunch')$$) like 'menu_skip_has_dish|%',
  'no skip where the level has a dish'
);
insert into public.menu_skips (variant_id, cycle_day, slot) values ('00000000-0000-0000-0000-0000000046c2', 3, 'dinner');
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
values ('00000000-0000-0000-0000-0000000046c2', 3, 'dinner', '00000000-0000-0000-0000-0000000046d1', 300);
select t.check(
  not exists (select 1 from public.menu_skips where variant_id = '00000000-0000-0000-0000-0000000046c2' and cycle_day = 3),
  'a dish put in a skipped meal removes the skip'
);
delete from public.menu_items where variant_id = '00000000-0000-0000-0000-0000000046c2' and cycle_day = 3 and slot = 'dinner';
select t.check(
  not has_function_privilege('authenticated', 'private.check_menu_skip()', 'execute')
    and not has_function_privilege('authenticated', 'private.drop_menu_skip()', 'execute'),
  'the dish-wins triggers are for nobody'
);

-- Who reads and writes skips: anyone reads, staff writes.
grant usage on schema t to anon, authenticated;
select t.as_user('00000000-0000-0000-0000-0000000046a4');
set local role authenticated;
select t.check((select count(*) = 4 from public.menu_skips), 'a signed-in customer reads skips');
select t.check(
  t.error_of($$insert into public.menu_skips (variant_id, cycle_day, slot)
    values ('00000000-0000-0000-0000-0000000046c2', 2, 'dinner')$$) like '%row-level security%',
  'a customer does not write one'
);
delete from public.menu_skips;
select t.check((select count(*) = 4 from public.menu_skips), 'nor removes one (nothing goes)');
reset role;
set local role anon;
select t.check((select count(*) = 4 from public.menu_skips), 'anyone reads skips');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000046a3');
set local role authenticated;
delete from public.menu_skips where variant_id = '00000000-0000-0000-0000-0000000046c2' and cycle_day = 1 and slot = 'dinner';
select t.check((select count(*) = 3 from public.menu_skips), 'staff remove a skip');
insert into public.menu_skips (variant_id, cycle_day, slot) values ('00000000-0000-0000-0000-0000000046c2', 1, 'dinner');
reset role;

-- A meal count change keeps the skips the new count still serves and drops the rest (any path: the owner's form here).
select t.as_user('00000000-0000-0000-0000-0000000046a1');
update public.program_variants set meals_per_day = 4 where id = '00000000-0000-0000-0000-0000000046c2';
select t.check(
  (select string_agg(slot::text, ',' order by slot) from public.menu_skips
   where variant_id = '00000000-0000-0000-0000-0000000046c2') = 'breakfast,snack1,dinner',
  'four meals: the second snack''s skip goes'
);
select t.check(
  private.menu_day_full('00000000-0000-0000-0000-0000000046c2', 1, 4),
  'and the day stays full'
);
update public.program_variants set meals_per_day = 5 where id = '00000000-0000-0000-0000-0000000046c2';
select t.check(
  not private.menu_day_full('00000000-0000-0000-0000-0000000046c2', 1, 5),
  'back to five: the second snack is needed again'
);

-- ---------- 7. delete ----------
select t.check(
  (select string_agg(u.variant_id::text || ':' || u.live_orders || '/' || u.orders || '/' || u.cost_days, ',')
   from public.program_level_usage() u where u.variant_id = '00000000-0000-0000-0000-0000000046c1')
    = '00000000-0000-0000-0000-0000000046c1:0/1/0',
  'the usage counts the order'
);
select t.check(
  t.error_of($$select public.delete_program_level('00000000-0000-0000-0000-0000000046c1')$$) = 'has_orders|1',
  'a level with orders stays'
);
select t.check(
  t.error_of($$delete from public.program_variants where id = '00000000-0000-0000-0000-0000000046c1'$$) = 'has_orders|1',
  'also for a direct delete'
);
insert into public.cost_days (day, cycle_day, rations, rations_costed, no_menu_rations, food_cost)
values ('2026-01-01', 1, 0, 0, 0, 0);
insert into public.cost_day_levels (day, variant_id, menu_items, rations, missing)
values ('2026-01-01', '00000000-0000-0000-0000-0000000046c2', 1, 1, 0);
select t.check(
  t.error_of($$select public.delete_program_level('00000000-0000-0000-0000-0000000046c2')$$) like 'has_cost_history|%',
  'a level in the cost history stays'
);
select public.delete_program_level(:'owner_level');
select t.check(not exists (select 1 from public.program_variants where id = :'owner_level'), 'an unused level is deleted');
select t.check(
  (select string_agg(kcal::text || ':' || sort::text, ',' order by sort) from public.program_variants
   where program_id = '00000000-0000-0000-0000-0000000046b1') = '1650:1,1800:2,2200:3',
  'and the others are re-sorted'
);
select t.check(
  (select count(*) = 30 from public.menu_items where variant_id = '00000000-0000-0000-0000-0000000046c2'),
  'another level''s menu stays'
);

-- A level's skips go with it.
insert into public.menu_skips (variant_id, cycle_day, slot) values (:'manager_level', 3, 'snack1');
select public.delete_program_level(:'manager_level');
select t.check(not exists (select 1 from public.menu_skips where variant_id = :'manager_level'), 'skips go with their level');
select t.check(
  not has_function_privilege('authenticated', 'private.menu_day_full(uuid, int, int)', 'execute')
    and not has_function_privilege('anon', 'private.served_slots(int)', 'execute'),
  'the full-day helpers are for nobody'
);

rollback;
\o
\echo calorie levels checks passed
