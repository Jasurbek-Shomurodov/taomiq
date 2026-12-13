-- Checks of the program page's ingredient list (0036_program_ingredients.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh, which runs every supabase/local-test/*.test.sql after the migrations: who may call
-- program_ingredients (anonymous visitors too) and how it is declared, what it returns (one row per level, each item
-- names, icon, category and order; never a price, quantity, unit or dish), what it leaves out (inactive programs and levels, inactive dishes,
-- archived or off-site ingredients, categories that are not food), the order by grams per portion over the menu, and
-- that the tables behind it stay closed to anonymous visitors. One transaction, rolled back at the end: nothing stays.
-- A failed check raises and stops the script (ON_ERROR_STOP).
-- Programs, dishes and ingredients are made up. The checks print nothing; only the last line says they passed.
\o /dev/null
begin;

create schema t;
grant usage on schema t to anon, authenticated;

-- Runs p_sql and passes only when it fails with an error whose message contains p_msg.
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

grant execute on all functions in schema t to anon, authenticated;

-- ---------- 1. how it is declared and who may call it ----------
select t.check(
  (select p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.program_ingredients()'::regprocedure),
  'security definer, stable, with an empty search_path'
);
select t.check(
  has_function_privilege('anon', 'public.program_ingredients()', 'execute')
    and has_function_privilege('authenticated', 'public.program_ingredients()', 'execute'),
  'anonymous visitors and signed-in people may call it'
);

-- ---------- 2. data ----------
select id as meat from public.ingredient_categories where name_ru = 'Мясо и птица' \gset
select id as grain from public.ingredient_categories where name_ru = 'Крупы, мука и бобовые' \gset
select id as veg from public.ingredient_categories where name_ru = 'Овощи и зелень' \gset
select id as fruit from public.ingredient_categories where name_ru = 'Фрукты и ягоды' \gset
select id as other from public.ingredient_categories where name_ru = 'Прочее' \gset
select id as pack from public.ingredient_categories where name_ru = 'Упаковка' \gset

-- P1 active with an active level (1500) and an inactive one (1800); P2 inactive with an active level.
insert into public.programs (id, slug, name) values
  ('00000000-0000-0000-0000-00000000aa01', 't-light', 'T LIGHT'),
  ('00000000-0000-0000-0000-00000000aa02', 't-gone', 'T GONE');
update public.programs set active = false where id = '00000000-0000-0000-0000-00000000aa02';
insert into public.program_variants (id, program_id, kcal, price_per_day, active) values
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000aa01', 1500, 200000, true),
  ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-00000000aa01', 1800, 220000, false),
  ('00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-00000000aa02', 1500, 200000, true);

-- By the kilogram, by the piece with and without a piece weight, one with its own icon, one off the site, one
-- archived, one only in an inactive dish, and a container (packaging: not food).
insert into public.ingredients (id, name_ru, name_uz, name_uzc, category_id, unit, piece_weight_g, icon, show_on_site, usual_price) values
  ('00000000-0000-0000-0000-00000000e001', 'T курица', 'T tovuq', 'Т товуқ', :'meat', 'kg', null, 'poultry', true, 48000),
  ('00000000-0000-0000-0000-00000000e002', 'T рис', 'T guruch', '', :'grain', 'kg', null, null, true, 18000),
  ('00000000-0000-0000-0000-00000000e003', 'T яйцо', 'T tuxum', '', :'meat', 'pcs', 55, 'egg', true, 1500),
  ('00000000-0000-0000-0000-00000000e004', 'T лаваш', 'T lavash', '', :'grain', 'pcs', null, null, true, 3000),
  ('00000000-0000-0000-0000-00000000e005', 'T авокадо', 'T avokado', '', :'fruit', 'kg', null, null, true, 60000),
  ('00000000-0000-0000-0000-00000000e006', 'T соль', 'T tuz', '', :'other', 'kg', null, null, false, 4000),
  ('00000000-0000-0000-0000-00000000e007', 'T контейнер', 'T konteyner', '', :'pack', 'pcs', 15, null, true, 1200),
  ('00000000-0000-0000-0000-00000000e008', 'T морковь', 'T sabzi', '', :'veg', 'kg', null, null, true, 8000),
  ('00000000-0000-0000-0000-00000000e009', 'T киноа', 'T kinoa', '', :'grain', 'kg', null, null, true, 70000);

-- D1 and D4 active with cards, D2 inactive with a card, D3 active without a card.
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100, active) values
  ('00000000-0000-0000-0000-00000000d001', 'T плов', 'T palov', 300, 111, 11, 1, 1, true),
  ('00000000-0000-0000-0000-00000000d002', 'T боул', 'T boul', 300, 120, 8, 4, 12, true),
  ('00000000-0000-0000-0000-00000000d003', 'T суп', 'T shoʻrva', 300, 50, 5, 2, 3, true),
  ('00000000-0000-0000-0000-00000000d004', 'T салат', 'T salat', 200, 60, 2, 3, 4, true);
insert into public.tech_cards (dish_id, batch_output_g) values
  ('00000000-0000-0000-0000-00000000d001', 1000),
  ('00000000-0000-0000-0000-00000000d002', 500),
  ('00000000-0000-0000-0000-00000000d004', 500);
-- D1 per batch of 1000 g: rice 300, chicken 250, 2 eggs × 55 = 110, a lavash without a piece weight, salt 5, a
-- container, an archived carrot 100. D2: quinoa. D4 per batch of 500 g: avocado 400.
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e004', 1, 'pcs', 1),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e001', 250, 'g', 2),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e003', 2, 'pcs', 3),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e002', 300, 'g', 4),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e006', 5, 'g', 5),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e007', 1, 'pcs', 6),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e008', 100, 'g', 7),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e009', 200, 'g', 1),
  ('00000000-0000-0000-0000-00000000d004', '00000000-0000-0000-0000-00000000e005', 400, 'g', 1);

-- The 1500 level: D1 300 g on days 1 and 2, D4 200 g on day 1, the inactive D2 and the cardless D3. The other levels
-- serve D1.
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values
  ('00000000-0000-0000-0000-00000000bb01', 1, 'breakfast', '00000000-0000-0000-0000-00000000d001', 300),
  ('00000000-0000-0000-0000-00000000bb01', 1, 'lunch', '00000000-0000-0000-0000-00000000d004', 200),
  ('00000000-0000-0000-0000-00000000bb01', 1, 'dinner', '00000000-0000-0000-0000-00000000d002', 300),
  ('00000000-0000-0000-0000-00000000bb01', 1, 'snack1', '00000000-0000-0000-0000-00000000d003', 300),
  ('00000000-0000-0000-0000-00000000bb01', 2, 'breakfast', '00000000-0000-0000-0000-00000000d001', 300),
  ('00000000-0000-0000-0000-00000000bb02', 1, 'breakfast', '00000000-0000-0000-0000-00000000d001', 300),
  ('00000000-0000-0000-0000-00000000bb03', 1, 'breakfast', '00000000-0000-0000-0000-00000000d001', 300);

-- Made inactive after it is on the menu (an archived dish is never on the menu, and is never active: 0023).
update public.dishes set active = false where id = '00000000-0000-0000-0000-00000000d002';
update public.ingredients set archived_at = now() where id = '00000000-0000-0000-0000-00000000e008';

-- ---------- 3. the result, as an anonymous visitor ----------
set role anon;
create temp table r as select * from public.program_ingredients();
-- The tables behind it stay closed.
select t.expect_error($$select count(*) from public.ingredients$$, 'permission denied');
select t.expect_error($$select count(*) from public.ingredient_categories$$, 'permission denied');
select t.expect_error($$select count(*) from public.tech_card_lines$$, 'permission denied');
reset role;

select t.check(
  (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
   where a.attrelid = 'r'::regclass and a.attnum > 0 and not a.attisdropped) = 'variant_id,items',
  'one row per level: the level and its items'
);
select t.check(
  (select count(*) = 1 from r where variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'the level has exactly one row'
);
-- The items, one row each, in the order the array holds them.
create temp table x as
select r.variant_id, e.item, e.n, e.item ->> 'name_ru' as name_ru, (e.item ->> 'rank')::int as rank
from r, jsonb_array_elements(r.items) with ordinality as e(item, n);
select t.check(
  (select bool_and(
     (select string_agg(k, ',' order by k) from jsonb_object_keys(x.item) k)
       = 'category_id,category_name_en,category_name_ru,category_name_uz,category_name_uzc,category_sort,icon,'
         'ingredient_id,name_en,name_ru,name_uz,name_uzc,rank'
   ) from x),
  'an item is only names, icon, category and order: no price, quantity, grams, unit or dish'
);
select t.check(
  (select count(*) = 0 from r
   where variant_id in ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-00000000bb03')),
  'nothing for an inactive level or a level of an inactive program'
);
-- Per portion over the menu: rice 300 × 300/1000 × 2 = 180, avocado 400 × 200/500 = 160, chicken 150, eggs 66, the
-- lavash cannot be weighed. Without the portions the avocado (400 g once) would come after the chicken (250 g twice).
select t.check(
  (select string_agg(name_ru, ',' order by n) from x where variant_id = '00000000-0000-0000-0000-00000000bb01')
    = 'T рис,T авокадо,T курица,T яйцо,T лаваш',
  'heaviest per portion over the menu first, the unweighable last; no salt (off the site), container (not food), '
  'archived carrot, or quinoa (only in an inactive dish)'
);
select t.check(
  (select array_agg(rank order by n) = array[1, 2, 3, 4, 5] from x where variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'rank counts 1, 2, 3 … within the level, and the array is in that order'
);
select t.check(
  (select item ->> 'icon' = 'poultry' and item ->> 'name_uzc' = 'Т товуқ' and item ->> 'category_name_ru' = 'Мясо и птица'
     and (item -> 'category_sort')::int = 10
   from x where item ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000e001'),
  'an own icon, the Cyrillic name as stored, the category'
);
select t.check(
  (select x.item ->> 'icon' = k.icon and x.item ->> 'category_id' = k.id::text and x.item ->> 'category_name_uz' = k.name_uz
     and x.item ->> 'category_name_uzc' = k.name_uzc
   from x join public.ingredient_categories k on k.id = :'grain'
   where x.item ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000e002'),
  'without an own icon, the category''s'
);
select t.check(
  (select (select jsonb_agg(to_jsonb(r)) from r)::text !~ '(price|quantity|grams|"unit"|48000|18000|d001)'),
  'no price, quantity, weight, unit or dish anywhere in the result'
);

-- A category switched to "not food" and an ingredient switched off the site leave at once.
update public.ingredient_categories set is_food = false where id = :'fruit';
update public.ingredients set show_on_site = false where id = '00000000-0000-0000-0000-00000000e003';
set role anon;
select t.check(
  (select string_agg(e ->> 'name_ru', ',' order by (e ->> 'rank')::int)
   from public.program_ingredients() p, jsonb_array_elements(p.items) e
   where p.variant_id = '00000000-0000-0000-0000-00000000bb01') = 'T рис,T курица,T лаваш',
  'not food and off the site are left out at once, and the rest close up'
);
reset role;

-- A signed-in customer gets the same.
set role authenticated;
select t.check(
  (select jsonb_array_length(items) = 3 from public.program_ingredients() where variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'signed in: the same list'
);
reset role;

rollback;

\o
\echo program ingredient checks passed
