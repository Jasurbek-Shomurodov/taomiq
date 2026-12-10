-- Checks of the cost history fixes (0039_cost_history_fixes.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh:
--   A. the catch-up fills a day left without a record behind the latest stored one (a closed month reopened, a record
--      start moved back), marks it late, at most 62 a call, and never changes a stored day; redo_cost_day still takes
--      the stored day with the greatest date;
--   B. ingredient_price_moves: an ingredient on the menu whose tech card line cannot be converted is on the menu, with no
--      effect on a ration and the reason;
--   C. the price history keeps the unit of each price: a unit change is a row of its own (or marks the price change it
--      came with), and a move across a unit change has no percentage (rice 10 000 per kg → 500 per piece is not −95 %).
-- One transaction, rolled back at the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP).
-- Users, dishes and ingredients are made up. Only the last line prints.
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

-- Every stored day of a range, whole rows, to prove they do not move.
create function t.stored(p_from date, p_to date)
returns jsonb
language sql
as $$
  select coalesce(jsonb_agg(to_jsonb(c) order by c.day), '[]'::jsonb) from public.cost_days c where c.day between p_from and p_to;
$$;

-- One ingredient's move in an ingredient_price_moves result.
create function t.move(p_moves jsonb, p_id uuid)
returns jsonb
language sql
as $$
  select m from jsonb_array_elements(p_moves -> 'moves') m where (m ->> 'ingredient_id')::uuid = p_id;
$$;

-- The rows of one ingredient's history as "old>new unit[/pieces] (from old_unit[/pieces])" in order.
create function t.history(p_id uuid)
returns text
language sql
as $$
  select coalesce(string_agg(
    coalesce(c.old_price::text, 'null') || '>' || coalesce(c.new_price::text, 'null') || ' ' || coalesce(c.unit, '?')
      || coalesce('/' || c.pieces_per_unit, '')
      || case when c.unit_changed then ' (from ' || c.old_unit || coalesce('/' || c.old_pieces_per_unit, '') || ')' else '' end,
    ',' order by c.changed_at, c.id), '')
  from public.ingredient_price_changes c
  where c.ingredient_id = p_id;
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager');

select (now() at time zone 'Asia/Tashkent')::date as today \gset

-- ======================================================================================================================
-- A. holes behind the latest stored day
-- ======================================================================================================================
-- The record begins on 25 January 2025 and January is closed before the first run.
update private.cost_record_start set first_day = date '2025-01-25';
insert into public.finance_month_closes (month_start, revenue, order_count, other_income, investor_support, expenses,
  salary_earned, result)
values (date '2025-01-01', 0, 0, 0, 0, 0, 0, 0);

-- The night of 5 February: 25 .. 31 January are skipped (closed), 1 .. 4 February stored.
select private.record_cost_days_at(t.at(date '2025-02-05', '00:10')) as run1 \gset
select t.check(
  (:'run1'::jsonb -> 'skipped_closed') = jsonb_build_object('from', '2025-01-25', 'to', '2025-01-31'),
  'the closed month''s days are skipped and named'
);
select t.check(
  (select string_agg(c.day::text || ':' || c.late::text, ',' order by c.day) from public.cost_days c)
    = '2025-02-01:true,2025-02-02:true,2025-02-03:true,2025-02-04:false',
  'the later days are stored, the last one on time'
);
select t.stored(date '2025-02-01', date '2025-02-04') as feb_before \gset

-- A second run that night: nothing new, the closed days still named.
select private.record_cost_days_at(t.at(date '2025-02-05', '00:20')) as run2 \gset
select t.check(
  jsonb_array_length(:'run2'::jsonb -> 'recorded') = 0 and not (:'run2'::jsonb ->> 'more')::boolean
    and (:'run2'::jsonb -> 'skipped_closed') = jsonb_build_object('from', '2025-01-25', 'to', '2025-01-31'),
  'idempotent while the month stays closed'
);

-- The owner reopens January.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.reopen_finance_month(date '2025-01-01', 'A correction in January');
reset role;

-- The next run fills the hole behind the latest stored day: 25 .. 31 January, all late; nothing is skipped any more.
select private.record_cost_days_at(t.at(date '2025-02-05', '01:00')) as run3 \gset
select t.check(
  (:'run3'::jsonb -> 'recorded') = (
    select jsonb_agg(jsonb_build_object('day', d::date, 'late', true) order by d)
    from generate_series(date '2025-01-25', date '2025-01-31', interval '1 day') d),
  'the reopened month''s days are recorded, oldest first, late'
);
select t.check(
  (:'run3'::jsonb -> 'skipped_closed') = 'null'::jsonb and not (:'run3'::jsonb ->> 'more')::boolean
    and (:'run3'::jsonb ->> 'through')::date = date '2025-02-04',
  'nothing skipped, nothing left; still stored through 4 February'
);
select t.check(
  (select bool_and(c.late) and count(*) = 7 from public.cost_days c where c.day between date '2025-01-25' and date '2025-01-31'),
  'the filled days carry the late mark'
);
select t.check(t.stored(date '2025-02-01', date '2025-02-04') = :'feb_before'::jsonb, 'the days already stored did not change');

-- redo_cost_day still means the stored day with the greatest date, not the hole filled last.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.redo_cost_day() as redo \gset
reset role;
select t.check((:'redo'::jsonb ->> 'day')::date = date '2025-02-04', 'redo takes 4 February, the greatest date');
select t.check(
  (select c.redone_at is null from public.cost_days c where c.day = date '2025-01-31'),
  'the hole filled last is not the one redone'
);

-- The record start moved back to 1 November 2024: 85 days without a record behind the stored ones. At most 62 a call,
-- oldest first; the next call takes the rest.
update private.cost_record_start set first_day = date '2024-11-01';
select t.stored(date '2025-01-25', date '2025-02-04') as stored_before \gset
select private.record_cost_days_at(t.at(date '2025-02-05', '02:00')) as run4 \gset
select t.check(
  jsonb_array_length(:'run4'::jsonb -> 'recorded') = 62 and (:'run4'::jsonb ->> 'more')::boolean
    and (:'run4'::jsonb -> 'recorded' -> 0 ->> 'day')::date = date '2024-11-01'
    and (:'run4'::jsonb -> 'recorded' -> 61 ->> 'day')::date = date '2025-01-01',
  'sixty-two days a call, from the oldest hole'
);
select private.record_cost_days_at(t.at(date '2025-02-05', '02:01')) as run5 \gset
select t.check(
  jsonb_array_length(:'run5'::jsonb -> 'recorded') = 23 and not (:'run5'::jsonb ->> 'more')::boolean
    and (:'run5'::jsonb -> 'recorded' -> 22 ->> 'day')::date = date '2025-01-24',
  'the next call stores the other 23'
);
select t.check(
  (select count(*) = 96 from public.cost_days c where c.day between date '2024-11-01' and date '2025-02-04'),
  'every day from the record''s start to yesterday is stored'
);
select t.check(t.stored(date '2025-01-25', date '2025-02-04') = :'stored_before'::jsonb, 'still, no stored day moved');

-- A later closed month: holes up to the last closed day stay unwritten, later ones are filled.
delete from public.cost_days c where c.day in (date '2025-01-10', date '2025-02-02');
insert into public.finance_month_closes (month_start, revenue, order_count, other_income, investor_support, expenses,
  salary_earned, result)
values (date '2025-01-01', 0, 0, 0, 0, 0, 0, 0);
select private.record_cost_days_at(t.at(date '2025-02-05', '03:00')) as run6 \gset
select t.check(
  (:'run6'::jsonb -> 'recorded') = jsonb_build_array(jsonb_build_object('day', '2025-02-02', 'late', true))
    and (:'run6'::jsonb -> 'skipped_closed') = jsonb_build_object('from', '2025-01-10', 'to', '2025-01-10'),
  'a hole in a closed month stays empty and is named; one after it is filled'
);
select t.check(not exists (select 1 from public.cost_days c where c.day = date '2025-01-10'), 'nothing written in the closed month');

-- A backlog longer than one call never pushes out the night's own day. January reopened, the record start moved back to
-- 1 June 2024: 153 days of June .. October, 10 January, 5 and 6 February are missing. The night of 7 February stores
-- 6 February first, on time, then the 61 oldest gaps.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.reopen_finance_month(date '2025-01-01', 'Another correction in January');
reset role;
update private.cost_record_start set first_day = date '2024-06-01';
select t.stored(date '2024-11-01', date '2025-02-04') as stored_before2 \gset
select private.record_cost_days_at(t.at(date '2025-02-07', '00:10')) as run7 \gset
select t.check(
  (:'run7'::jsonb -> 'recorded' -> 0) = jsonb_build_object('day', '2025-02-06', 'late', false)
    and jsonb_array_length(:'run7'::jsonb -> 'recorded') = 62 and (:'run7'::jsonb ->> 'more')::boolean,
  'yesterday first, on time, within the 62 of the call; more is left'
);
select t.check(
  (select count(*) = 61 and min(c.day) = date '2024-06-01' and max(c.day) = date '2024-07-31'
   from public.cost_days c where c.day < date '2024-11-01'),
  'the rest of the call goes to the oldest gaps'
);
select t.check(
  not exists (select 1 from public.cost_days c where c.day in (date '2025-01-10', date '2025-02-05')),
  'the newer gaps wait for the next call'
);
select t.check(t.stored(date '2024-11-01', date '2025-02-04') = :'stored_before2'::jsonb, 'no stored day moved');
-- Two more calls take the remaining 94 (62, then 32), and more turns false.
select private.record_cost_days_at(t.at(date '2025-02-07', '00:11')) as run8 \gset
select private.record_cost_days_at(t.at(date '2025-02-07', '00:12')) as run9 \gset
select t.check(
  jsonb_array_length(:'run8'::jsonb -> 'recorded') = 62 and (:'run8'::jsonb ->> 'more')::boolean
    and jsonb_array_length(:'run9'::jsonb -> 'recorded') = 32 and not (:'run9'::jsonb ->> 'more')::boolean
    and (select count(*) = date '2025-02-06' - date '2024-06-01' + 1
         from public.cost_days c where c.day between date '2024-06-01' and date '2025-02-06'),
  'every gap is filled in the end'
);

-- ======================================================================================================================
-- B and C. price moves: lines that cannot be converted, and units
-- ======================================================================================================================
select c.id as cat from public.ingredient_categories c where c.sort = 10 \gset

-- Prices as they stood before today: added without the history, so each ingredient's only rows are the ones below.
-- A tech card line is checked against the ingredient's unit when it is written, so a line that no longer converts
-- comes from a unit changed afterwards: the eggs and the oil get theirs that way, here during the setup.
alter table public.ingredients disable trigger ingredients_price_history;
alter table public.ingredients disable trigger ingredients_unit_history;
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, usual_price, pieces_per_unit) values
  ('00000000-0000-0000-0000-00000000c001', 'T курица', 'T tovuq', :'cat', 'kg', 10000, null),
  ('00000000-0000-0000-0000-00000000c002', 'T яйцо', 'T tuxum', :'cat', 'kg', 1000, null),
  ('00000000-0000-0000-0000-00000000c003', 'T масло', 'T yogʻ', :'cat', 'kg', 2000, null),
  ('00000000-0000-0000-0000-00000000c004', 'T соль', 'T tuz', :'cat', 'kg', 100, null),
  ('00000000-0000-0000-0000-00000000c005', 'T рис', 'T guruch', :'cat', 'kg', 10000, null),
  ('00000000-0000-0000-0000-00000000c006', 'T лаваш', 'T lavash', :'cat', 'pack', 30000, 30),
  ('00000000-0000-0000-0000-00000000c007', 'T мука', 'T un', :'cat', 'kg', 1000, null),
  ('00000000-0000-0000-0000-00000000c008', 'T сыр', 'T pishloq', :'cat', 'kg', null, null),
  ('00000000-0000-0000-0000-00000000c009', 'T сахар', 'T shakar', :'cat', 'kg', 5000, null),
  ('00000000-0000-0000-0000-00000000c010', 'T перец', 'T qalampir', :'cat', 'kg', 4000, null),
  ('00000000-0000-0000-0000-00000000c011', 'T лук', 'T piyoz', :'cat', 'pcs', 300, null),
  ('00000000-0000-0000-0000-00000000c013', 'T морковь', 'T sabzi', :'cat', 'kg', 2000, null);

-- D1: 1 000 g a batch with chicken 500 g, eggs 50 g (eggs are bought in pieces: a gram line cannot be converted), oil
-- 200 g, rice 300 g. D2: 500 g with oil 1 piece (oil is bought by the kg: cannot be converted). D3: onions 2 pieces.
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100) values
  ('00000000-0000-0000-0000-00000000cd01', 'T блюдо 1', 'T taom 1', 200, 100, 5, 5, 10),
  ('00000000-0000-0000-0000-00000000cd02', 'T блюдо 2', 'T taom 2', 200, 100, 5, 5, 10),
  ('00000000-0000-0000-0000-00000000cd03', 'T блюдо 3', 'T taom 3', 200, 100, 5, 5, 10);
insert into public.tech_cards (dish_id, batch_output_g) values
  ('00000000-0000-0000-0000-00000000cd01', 1000),
  ('00000000-0000-0000-0000-00000000cd02', 500),
  ('00000000-0000-0000-0000-00000000cd03', 500);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000c001', 500, 'g', 1),
  ('00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000c002', 50, 'g', 2),
  ('00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000c003', 200, 'g', 3),
  ('00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000c005', 300, 'g', 4),
  ('00000000-0000-0000-0000-00000000cd01', '00000000-0000-0000-0000-00000000c013', 100, 'g', 5),
  ('00000000-0000-0000-0000-00000000cd03', '00000000-0000-0000-0000-00000000c011', 2, 'pcs', 1);
update public.ingredients set unit = 'pcs' where id in ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-00000000c003');
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000cd02', '00000000-0000-0000-0000-00000000c003', 1, 'pcs', 1);
update public.ingredients set unit = 'kg' where id = '00000000-0000-0000-0000-00000000c003';
alter table public.ingredients enable trigger ingredients_price_history;
alter table public.ingredients enable trigger ingredients_unit_history;
select t.check(
  (select count(*) = 0 from public.ingredient_price_changes c where c.ingredient_id::text like '00000000-0000-0000-0000-00000000c0%'),
  'the setup wrote no history'
);
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000ca01', 't-units', 'T UNITS');
insert into public.program_variants (id, program_id, kcal, meals_per_day, price_per_day) values
  ('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ca01', 1500, 3, 200000);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values
  ('00000000-0000-0000-0000-00000000cb01', 1, 'breakfast', '00000000-0000-0000-0000-00000000cd01', 200),
  ('00000000-0000-0000-0000-00000000cb01', 1, 'lunch', '00000000-0000-0000-0000-00000000cd02', 250),
  ('00000000-0000-0000-0000-00000000cb01', 1, 'dinner', '00000000-0000-0000-0000-00000000cd03', 250);

-- An ingredient added with a price: its row is per the unit it was added in.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
insert into public.ingredients (name_ru, name_uz, category_id, unit, usual_price, pieces_per_unit)
values ('T тесто', 'T xamir', :'cat', 'pack', 12000, 6);

-- The manager's changes today.
update public.ingredients set usual_price = 11000 where id = '00000000-0000-0000-0000-00000000c001';
update public.ingredients set usual_price = 1200 where id = '00000000-0000-0000-0000-00000000c002';
update public.ingredients set usual_price = 3000 where id = '00000000-0000-0000-0000-00000000c003';
update public.ingredients set usual_price = 200 where id = '00000000-0000-0000-0000-00000000c004';
-- Rice: from 10 000 per kg to 500 per piece in one save.
update public.ingredients set unit = 'pcs', usual_price = 500 where id = '00000000-0000-0000-0000-00000000c005';
-- Lavash: a pack of 30 becomes a pack of 10, the price stays: a change of the unit alone.
update public.ingredients set pieces_per_unit = 10 where id = '00000000-0000-0000-0000-00000000c006';
-- Flour: kg → pieces → kg again, 1 000 → 50 → 1 100: the period's ends are both per kg.
update public.ingredients set unit = 'pcs', usual_price = 50 where id = '00000000-0000-0000-0000-00000000c007';
update public.ingredients set unit = 'kg', usual_price = 1100 where id = '00000000-0000-0000-0000-00000000c007';
-- Cheese: no price, the unit changes (nothing to log), then a first price.
update public.ingredients set unit = 'pcs' where id = '00000000-0000-0000-0000-00000000c008';
update public.ingredients set usual_price = 700 where id = '00000000-0000-0000-0000-00000000c008';
-- Sugar: pieces per unit of a kg ingredient say nothing about its price: no row.
update public.ingredients set pieces_per_unit = 12 where id = '00000000-0000-0000-0000-00000000c009';
-- Pepper: the form saves every field unchanged: no row.
update public.ingredients set unit = 'kg', usual_price = 4000, pieces_per_unit = null, name_ru = 'T перец чёрный'
where id = '00000000-0000-0000-0000-00000000c010';
-- Carrots: the price per kg is cleared, then (no price, nothing logged) the unit becomes pieces.
update public.ingredients set usual_price = null where id = '00000000-0000-0000-0000-00000000c013';
update public.ingredients set unit = 'pcs' where id = '00000000-0000-0000-0000-00000000c013';
reset role;

-- ---------- C. the history's units ----------
select i.id as dough from public.ingredients i where i.name_ru = 'T тесто' \gset
select t.check(t.history(:'dough') = 'null>12000 pack/6', 'an insert keeps its unit and pieces');
select t.check(t.history('00000000-0000-0000-0000-00000000c001') = '10000>11000 kg', 'a price change keeps its unit');
select t.check(
  t.history('00000000-0000-0000-0000-00000000c005') = '10000>500 pcs (from kg)',
  'a price changed with its unit is one row, marked with the unit before'
);
select t.check(
  t.history('00000000-0000-0000-0000-00000000c006') = 'null>30000 pack/10 (from pack/30)',
  'a change of the unit alone is a row: the same price, per another pack'
);
select t.check(
  t.history('00000000-0000-0000-0000-00000000c007') = '1000>50 pcs (from kg),50>1100 kg (from pcs)',
  'flour: two rows, each marked'
);
select t.check(t.history('00000000-0000-0000-0000-00000000c008') = 'null>700 pcs', 'no price before: no unit change');
select t.check(t.history('00000000-0000-0000-0000-00000000c009') = '', 'pieces of a kg ingredient: no row');
select t.check(t.history('00000000-0000-0000-0000-00000000c010') = '', 'a save without a change: no row');
select t.check(
  (select c.changed_by_name = 'Manager' from public.ingredient_price_changes c
   where c.ingredient_id = '00000000-0000-0000-0000-00000000c006'),
  'a unit change names its author'
);

-- The table's rules hold the encoding: old_unit only on a unit change, never on an opening row.
select t.expect_error(
  $$insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, unit, unit_changed)
    values ('00000000-0000-0000-0000-00000000c001', 1, 2, 'kg', true)$$,
  'ingredient_price_changes_old_unit'
);
select t.expect_error(
  $$insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, unit, old_unit)
    values ('00000000-0000-0000-0000-00000000c001', 1, 2, 'kg', 'pcs')$$,
  'ingredient_price_changes_old_unit'
);
select t.expect_error(
  $$insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, opening, unit, unit_changed, old_unit)
    values ('00000000-0000-0000-0000-00000000c001', null, 2, true, 'kg', true, 'pcs')$$,
  'ingredient_price_changes_unit_change'
);
-- Still append-only, the new columns included; the guard is on again after the backfill.
select t.expect_error(
  $$update public.ingredient_price_changes set unit = 'l' where ingredient_id = '00000000-0000-0000-0000-00000000c001'$$,
  'price_history_append_only'
);
select t.check(
  (select g.tgenabled = 'O' from pg_trigger g where g.tgname = 'ingredient_price_changes_guard'),
  'the append-only guard is enabled'
);

-- ---------- B and C. ingredient_price_moves ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_price_moves(:'today', :'today') as moves \gset
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select public.ingredient_price_moves(:'today', :'today') as moves_manager \gset
reset role;

-- Chicken: on the menu, every line converts: 1 000 × (200 × 500 / 1 000 g = 0.1 kg) over one menu day = +100.
select t.check(
  (select (m ->> 'change')::bigint = 1000 and (m ->> 'change_pct')::numeric = 10.0 and (m ->> 'on_menu')::boolean
     and (m ->> 'ration_effect')::bigint = 100 and m -> 'effect_unknown_reason' = 'null'::jsonb
     and not (m ->> 'unit_changed')::boolean and m ->> 'unit_before' = 'kg' and m ->> 'unit_after' = 'kg'
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c001') m),
  'chicken: a known effect'
);
-- Eggs (pieces, used in grams): on the menu, effect unknown, said why.
select t.check(
  (select (m ->> 'on_menu')::boolean and m -> 'ration_effect' = 'null'::jsonb
     and m ->> 'effect_unknown_reason' = 'unconvertible' and (m ->> 'change_pct')::numeric = 20.0
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c002') m),
  'eggs in grams: on the menu, effect unknown (unconvertible), the change itself known'
);
-- Oil: one line converts (D1, grams), one does not (D2, a piece): no effect from the convertible part alone.
select t.check(
  (select (m ->> 'on_menu')::boolean and m -> 'ration_effect' = 'null'::jsonb
     and m ->> 'effect_unknown_reason' = 'unconvertible'
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c003') m),
  'oil: one line cannot be converted, so the effect is unknown, not the convertible part'
);
-- Salt: not on the menu.
select t.check(
  (select not (m ->> 'on_menu')::boolean and m -> 'ration_effect' = 'null'::jsonb and m -> 'effect_unknown_reason' = 'null'::jsonb
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c004') m),
  'salt: not on the menu, no reason needed'
);
-- Rice: 10 000 per kg → 500 per piece is no −95 %.
select t.check(
  (select (m ->> 'price_before')::bigint = 10000 and m ->> 'unit_before' = 'kg'
     and (m ->> 'price_after')::bigint = 500 and m ->> 'unit_after' = 'pcs' and m ->> 'unit' = 'pcs'
     and (m ->> 'unit_changed')::boolean and m -> 'change' = 'null'::jsonb and m -> 'change_pct' = 'null'::jsonb
     and m -> 'ration_effect' = 'null'::jsonb and m ->> 'effect_unknown_reason' = 'unit_changed'
     and (m ->> 'on_menu')::boolean
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c005') m),
  'rice: the unit changed, no percentage, no effect, said why'
);
-- Lavash: the same price per another pack.
select t.check(
  (select (m ->> 'price_before')::bigint = 30000 and (m ->> 'pieces_per_unit_before')::int = 30
     and (m ->> 'price_after')::bigint = 30000 and (m ->> 'pieces_per_unit_after')::int = 10
     and (m ->> 'unit_changed')::boolean and m -> 'change_pct' = 'null'::jsonb and (m ->> 'changes')::int = 1
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c006') m),
  'lavash: a pack of 30 → a pack of 10 at the same price is a unit change, no percentage'
);
-- Flour: both ends per kg, so the change compares.
select t.check(
  (select (m ->> 'price_before')::bigint = 1000 and (m ->> 'price_after')::bigint = 1100
     and not (m ->> 'unit_changed')::boolean and (m ->> 'change_pct')::numeric = 10.0 and (m ->> 'changes')::int = 2
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c007') m),
  'flour: kg → pieces → kg compares the two kg prices'
);
-- Cheese: a first price, no unit change.
select t.check(
  (select m -> 'price_before' = 'null'::jsonb and not (m ->> 'unit_changed')::boolean and m -> 'change' = 'null'::jsonb
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c008') m),
  'cheese: a first price'
);
select t.check(
  t.move(:'moves', '00000000-0000-0000-0000-00000000c009') is null and t.move(:'moves', '00000000-0000-0000-0000-00000000c010') is null,
  'sugar and pepper did not move'
);
-- Carrots: no price after, and the unit changed since: a missing price is named first.
select t.check(
  (select (m ->> 'on_menu')::boolean and m -> 'price_after' = 'null'::jsonb and m ->> 'unit_after' = 'kg'
     and m ->> 'unit' = 'pcs' and m -> 'ration_effect' = 'null'::jsonb and m ->> 'effect_unknown_reason' = 'no_price'
   from t.move(:'moves', '00000000-0000-0000-0000-00000000c013') m),
  'carrots: the reason is the missing price, before the unit change'
);
-- The manager: the same moves, never an effect on a ration.
select t.check(
  (select bool_and(m -> 'ration_effect' = 'null'::jsonb) and count(*) = jsonb_array_length(:'moves'::jsonb -> 'moves')
   from jsonb_array_elements(:'moves_manager'::jsonb -> 'moves') m),
  'a manager sees the moves without an effect'
);

-- Onions: a change on an earlier day, per piece, and the unit changed since (to kg). The period compares, but the
-- tech cards now convert to kg, so the effect is unknown.
insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, changed_at, unit)
values ('00000000-0000-0000-0000-00000000c011', 300, 400, t.at(:'today'::date - 3, '10:00'), 'pcs');
update public.ingredients set unit = 'kg', usual_price = 4000 where id = '00000000-0000-0000-0000-00000000c011';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_price_moves(:'today'::date - 3, :'today'::date - 3) as moves_onion \gset
reset role;
select t.check(
  (select (m ->> 'change_pct')::numeric = 33.3 and not (m ->> 'unit_changed')::boolean and m ->> 'unit_after' = 'pcs'
     and m ->> 'unit' = 'kg' and m -> 'ration_effect' = 'null'::jsonb and m ->> 'effect_unknown_reason' = 'unit_changed'
   from t.move(:'moves_onion', '00000000-0000-0000-0000-00000000c011') m),
  'onions: the period''s change is known, the effect is not (the unit changed since)'
);

rollback;
\o
\echo cost history fixes checks passed
