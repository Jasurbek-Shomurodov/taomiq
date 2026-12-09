-- Checks of dish composition (0035_dish_compositions.sql) on the throwaway local Postgres of scripts/test-migrations.sh,
-- which runs every supabase/local-test/*.test.sql after the migrations: the is_food column of the categories (its
-- default, the seeded packaging row, its grants) and dish_compositions (who may call it, the order heaviest first, a
-- line in pieces by its piece weight, a piece line without one last and counted, packaging left out, the three
-- states, nothing but names). One transaction, rolled back at the end: nothing stays. A failed check raises and stops
-- the script (ON_ERROR_STOP).
-- Users, ingredients and dishes are made up. The checks print nothing; only the last line says they passed.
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

-- One dish's entry of dish_compositions.
create function t.comp(p_result jsonb, p_dish uuid)
returns jsonb
language sql
as $$
  select e from jsonb_array_elements(p_result) e where e ->> 'dish_id' = p_dish::text;
$$;

-- The Russian names of a dish's items, in order, joined with commas.
create function t.names(p_entry jsonb)
returns text
language sql
as $$
  select string_agg(e ->> 'name_ru', ',' order by n) from jsonb_array_elements(p_entry -> 'items') with ordinality as x(e, n);
$$;

grant execute on all functions in schema t to anon, authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'customer@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000c2', 'Kitchen', 'admin');

-- ---------- 1. ingredient_categories.is_food ----------
select t.check(
  (select string_agg(c.name_ru, ',') from public.ingredient_categories c where not c.is_food) = 'Упаковка',
  'only the seeded packaging category is not food'
);
select t.check(
  (select column_default = 'true' and is_nullable = 'NO' from information_schema.columns
   where table_schema = 'public' and table_name = 'ingredient_categories' and column_name = 'is_food'),
  'a new category is food by default, and the column is never null'
);
select t.check(
  has_column_privilege('authenticated', 'public.ingredient_categories', 'is_food', 'insert')
    and has_column_privilege('authenticated', 'public.ingredient_categories', 'is_food', 'update'),
  'the switch can be written through the owner policies'
);

-- The owner switches a category; a manager cannot (the policies of 0022: the owner renames).
select id as veg from public.ingredient_categories where name_ru = 'Овощи и зелень' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
update public.ingredient_categories set is_food = false where id = :'veg';
reset role;
select t.check((select is_food from public.ingredient_categories where id = :'veg'), 'a manager cannot switch it');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
update public.ingredient_categories set is_food = false where id = :'veg';
update public.ingredient_categories set is_food = true where id = :'veg';
reset role;
select t.check((select is_food from public.ingredient_categories where id = :'veg'), 'the owner switches it off and on');

-- ---------- 2. data ----------
select id as food from public.ingredient_categories where name_ru = 'Прочее' \gset
select id as pack from public.ingredient_categories where name_ru = 'Упаковка' \gset

-- By the kilogram, by the litre, by the piece with and without a piece weight, and a container.
insert into public.ingredients (id, name_ru, name_uz, name_uzc, category_id, unit, piece_weight_g, usual_price) values
  ('00000000-0000-0000-0000-00000000e001', 'T курица', 'T tovuq', 'Т товуқ', :'food', 'kg', null, 48000),
  ('00000000-0000-0000-0000-00000000e002', 'T рис', 'T guruch', '', :'food', 'kg', null, 18000),
  ('00000000-0000-0000-0000-00000000e003', 'T масло', 'T yogʻ', '', :'food', 'l', null, 30000),
  ('00000000-0000-0000-0000-00000000e004', 'T яйцо', 'T tuxum', '', :'food', 'pcs', 55, 1500),
  ('00000000-0000-0000-0000-00000000e005', 'T лаваш', 'T lavash', '', :'food', 'pcs', null, 3000),
  ('00000000-0000-0000-0000-00000000e006', 'T контейнер', 'T konteyner', '', :'pack', 'pcs', 15, 1200),
  ('00000000-0000-0000-0000-00000000e007', 'T соль', 'T tuz', '', :'food', 'kg', null, 4000);

-- D1 a full card, D2 no card, D3 a card with only a container, D4 an archived ingredient.
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100) values
  ('00000000-0000-0000-0000-00000000d001', 'T плов', 'T palov', 350, 111, 11, 1, 1),
  ('00000000-0000-0000-0000-00000000d002', 'T суп', 'T shoʻrva', 300, 50, 5, 2, 3),
  ('00000000-0000-0000-0000-00000000d003', 'T пусто', 'T boʻsh', 200, 60, 2, 3, 4),
  ('00000000-0000-0000-0000-00000000d004', 'T салат', 'T salat', 200, 60, 2, 3, 4);
insert into public.tech_cards (dish_id, batch_output_g) values
  ('00000000-0000-0000-0000-00000000d001', 1000),
  ('00000000-0000-0000-0000-00000000d003', 500),
  ('00000000-0000-0000-0000-00000000d004', 500);
-- Grams: rice 300, chicken 250, 2 eggs × 55 = 110, oil 30 ml, salt 5, a lavash without a piece weight, a container.
-- Written out of order on purpose.
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e007', 5, 'g', 1),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e005', 1, 'pcs', 2),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e006', 1, 'pcs', 3),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e004', 2, 'pcs', 4),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e001', 250, 'g', 5),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e003', 30, 'ml', 6),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e002', 300, 'g', 7),
  ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000e006', 1, 'pcs', 1),
  ('00000000-0000-0000-0000-00000000d004', '00000000-0000-0000-0000-00000000e002', 100, 'g', 1),
  ('00000000-0000-0000-0000-00000000d004', '00000000-0000-0000-0000-00000000e001', 100, 'g', 2);
update public.ingredients set archived_at = now() where id = '00000000-0000-0000-0000-00000000e002';

-- ---------- 3. who may call it ----------
select t.check(
  not has_function_privilege('anon', 'public.dish_compositions(uuid[])', 'execute')
    and has_function_privilege('authenticated', 'public.dish_compositions(uuid[])', 'execute'),
  'not for anonymous visitors'
);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
select t.expect_error(
  $$select public.dish_compositions(array['00000000-0000-0000-0000-00000000d001']::uuid[])$$,
  'not_allowed'
);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
select t.expect_error($$select public.dish_compositions(null)$$, 'bad_request');
select t.expect_error(
  $$select public.dish_compositions((select array_agg(gen_random_uuid()) from generate_series(1, 301)))$$,
  'bad_request'
);

-- ---------- 4. the result, as the kitchen (an admin: no access to ingredients or prices) ----------
create temp table r as
select public.dish_compositions(array[
  '00000000-0000-0000-0000-00000000d001',
  '00000000-0000-0000-0000-00000000d002',
  '00000000-0000-0000-0000-00000000d003',
  '00000000-0000-0000-0000-00000000d004',
  '00000000-0000-0000-0000-0000000000ff'
]::uuid[]) as v;
select t.check((select count(*) = 0 from public.ingredients), 'the kitchen still cannot read the ingredients');
reset role;

select t.check((select jsonb_array_length(v) = 4 from r), 'one entry per dish; an id that is not a dish is left out');
select t.check(
  (select t.names(t.comp(v, '00000000-0000-0000-0000-00000000d001')) from r)
    = 'T рис,T курица,T яйцо,T масло,T соль,T лаваш',
  'heaviest first, pieces by their weight, the unweighable piece last, no container'
);
select t.check(
  (select t.comp(v, '00000000-0000-0000-0000-00000000d001') ->> 'state' = 'ok'
     and (t.comp(v, '00000000-0000-0000-0000-00000000d001') -> 'unordered')::int = 1 from r),
  'a full card is ok, with one line that could not be weighed'
);
select t.check(
  (select t.comp(v, '00000000-0000-0000-0000-00000000d001') -> 'items' -> 0
     = jsonb_build_object(
       'ingredient_id', '00000000-0000-0000-0000-00000000e002',
       'name_ru', 'T рис', 'name_uz', 'T guruch', 'name_uzc', ''
     ) from r),
  'an item is the id and three names, nothing else (an archived ingredient still counts)'
);
select t.check(
  (select t.comp(v, '00000000-0000-0000-0000-00000000d001') -> 'items' -> 1 ->> 'name_uzc' = 'Т товуқ' from r),
  'the Cyrillic Uzbek name is passed as stored'
);
select t.check(
  (select t.comp(v, '00000000-0000-0000-0000-00000000d002')
     = jsonb_build_object('dish_id', '00000000-0000-0000-0000-00000000d002', 'state', 'none', 'items', '[]'::jsonb, 'unordered', 0)
   from r),
  'a dish without a card: none'
);
select t.check(
  (select t.comp(v, '00000000-0000-0000-0000-00000000d003') ->> 'state' = 'empty'
     and jsonb_array_length(t.comp(v, '00000000-0000-0000-0000-00000000d003') -> 'items') = 0 from r),
  'a card holding only packaging: empty'
);
select t.check(
  (select t.names(t.comp(v, '00000000-0000-0000-0000-00000000d004')) = 'T рис,T курица' from r),
  'equal weights follow the card''s order'
);
select t.check(
  (select v::text !~ '(quantity|grams|price|48000|unit)' from r),
  'no quantity, weight, unit or price in the result'
);

-- A category switched to "not food" leaves the composition at once.
update public.ingredient_categories set is_food = false where id = :'food';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
select t.check(
  (select t.comp(public.dish_compositions(array['00000000-0000-0000-0000-00000000d001']::uuid[]),
                 '00000000-0000-0000-0000-00000000d001') ->> 'state') = 'empty',
  'nothing of a not-food category is composition'
);
reset role;

rollback;

\o
\echo dish composition checks passed
