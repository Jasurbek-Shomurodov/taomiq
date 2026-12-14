-- Checks of up to eight meals a day (0047_meal_slots.sql, 0048_eight_meals.sql; docs/plans/eight-meals.md) on the
-- throwaway local Postgres of scripts/test-migrations.sh, which runs every supabase/local-test/*.test.sql after the
-- migrations. One transaction, rolled back at the end: nothing stays. A failed check raises and stops the script
-- (ON_ERROR_STOP). People and programs are made up. The calls run as the migration role with request.jwt.claim.sub
-- set, so auth.uid() is the made-up owner, as it is for a request in Supabase. The checks print nothing; only the last
-- line says they passed.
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

-- ---------- 0047: the meals, in time order ----------
select t.check(
  enum_range(null::public.meal_slot)
    = array['breakfast', 'breakfast2', 'snack1', 'lunch', 'snack2', 'lunch2', 'dinner', 'snack3']::public.meal_slot[],
  'eight meals, in time order (ORDER BY slot follows it)'
);

-- ---------- 0048 §1: the meals a count serves (menu-board.ts servedSlots) ----------
select t.check(
  private.served_slots(2) = array['breakfast', 'lunch', 'dinner']::public.meal_slot[]
    and private.served_slots(3) = array['breakfast', 'lunch', 'dinner']::public.meal_slot[]
    and private.served_slots(4) = array['breakfast', 'snack1', 'lunch', 'dinner']::public.meal_slot[]
    and private.served_slots(5) = array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner']::public.meal_slot[],
  'three to five meals: as before'
);
select t.check(
  private.served_slots(6) = array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner', 'snack3']::public.meal_slot[],
  'six: + the evening snack'
);
select t.check(
  private.served_slots(7) = array['breakfast', 'breakfast2', 'snack1', 'lunch', 'snack2', 'dinner', 'snack3']::public.meal_slot[],
  'seven: + the second breakfast'
);
select t.check(
  private.served_slots(8) = enum_range(null::public.meal_slot) and private.served_slots(9) = enum_range(null::public.meal_slot),
  'eight (and more): all eight'
);

-- ---------- data ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000048a1', 'owner@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000048a1', 'Owner', 'owner');
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000048b1', 't-eight', 'TEIGHT');
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000048d1', 'Palov', 'Плов');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000048a1', true);

-- ---------- 0048 §2 and §3: levels with 3 to 8 meals ----------
select public.add_program_level('00000000-0000-0000-0000-0000000048b1', 3500, 6, 420000) as six \gset
select public.add_program_level('00000000-0000-0000-0000-0000000048b1', 3000, 7) as seven \gset
select public.add_program_level('00000000-0000-0000-0000-0000000048b1', 4000, 8) as eight \gset
select t.check(
  (select string_agg(kcal || ':' || meals_per_day, ',' order by kcal) from public.program_variants
   where program_id = '00000000-0000-0000-0000-0000000048b1') = '3000:7,3500:6,4000:8',
  'six, seven and eight meals are added'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000048b1', 1600, 9)$$) like 'invalid_level|%',
  'never more than eight meals'
);
select t.check(
  t.error_of($$select public.add_program_level('00000000-0000-0000-0000-0000000048b1', 1600, 2)$$) like 'invalid_level|%',
  'never fewer than three'
);
select t.check(
  t.error_of(format($$select public.update_program_level(%L, 3000, 9)$$, :'seven')) like 'invalid_level|%',
  'an edit to nine meals is refused'
);
select public.update_program_level(:'seven', 3000, 8);
select public.update_program_level(:'seven', 3000, 7);
select t.check(
  (select meals_per_day = 7 from public.program_variants where id = :'seven'),
  'an edit within 3 to 8 is kept'
);

-- ---------- a full day of eight meals ----------
-- 4000 (eight meals), cycle day 1: the five meals of old first.
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select :'eight', 1, s::public.meal_slot, '00000000-0000-0000-0000-0000000048d1', 300
from unnest(array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner']) s;
select t.check(not private.menu_day_full(:'eight', 1, 8), 'five dishes of eight: not full');
select t.check(private.menu_day_full(:'eight', 1, 5), 'the same day is full for five meals');
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select :'eight', 1, s::public.meal_slot, '00000000-0000-0000-0000-0000000048d1', 200
from unnest(array['breakfast2', 'lunch2']) s;
select t.check(not private.menu_day_full(:'eight', 1, 8), 'seven of eight: not full');
select t.check(private.menu_day_full(:'eight', 1, 7) is false, 'nor for seven (it serves the evening snack, not the second lunch)');
insert into public.menu_skips (variant_id, cycle_day, slot) values (:'eight', 1, 'snack3');
select t.check(private.menu_day_full(:'eight', 1, 8), 'the evening snack skipped: full');
select t.check(
  (select string_agg(slot::text, ',' order by slot) from public.menu_items where variant_id = :'eight' and cycle_day = 1)
    = 'breakfast,breakfast2,snack1,lunch,snack2,lunch2,dinner',
  'the day''s dishes in time order'
);
select t.check(
  (select (d ->> 'full')::boolean
   from jsonb_array_elements(public.ration_costs(1) -> 'levels') l, jsonb_array_elements(l -> 'days') d
   where l ->> 'variant_id' = :'eight'),
  'ration_costs counts the day as full by the same rule'
);
-- 3500 (six meals) with the five meals of old: not full until its evening snack has a dish.
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select :'six', 1, s::public.meal_slot, '00000000-0000-0000-0000-0000000048d1', 300
from unnest(array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner']) s;
select t.check(
  (select not (d ->> 'full')::boolean
   from jsonb_array_elements(public.ration_costs(1) -> 'levels') l, jsonb_array_elements(l -> 'days') d
   where l ->> 'variant_id' = :'six'),
  'six meals, five dishes: not full'
);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
values (:'six', 1, 'snack3', '00000000-0000-0000-0000-0000000048d1', 250);
select t.check(
  (select (d ->> 'full')::boolean
   from jsonb_array_elements(public.ration_costs(1) -> 'levels') l, jsonb_array_elements(l -> 'days') d
   where l ->> 'variant_id' = :'six'),
  'six meals, six dishes: full'
);

-- A new meal count prunes the skips it no longer serves: eight → six keeps the evening snack's skip, drops the second
-- lunch's.
insert into public.menu_skips (variant_id, cycle_day, slot) values (:'eight', 2, 'lunch2'), (:'eight', 2, 'breakfast2');
update public.program_variants set meals_per_day = 6 where id = :'eight';
select t.check(
  (select string_agg(cycle_day || ':' || slot::text, ',' order by cycle_day, slot) from public.menu_skips
   where variant_id = :'eight') = '1:snack3',
  'six meals: the skips of the second breakfast and lunch go, the evening snack''s stays'
);

rollback;
\o
\echo eight meals checks passed
