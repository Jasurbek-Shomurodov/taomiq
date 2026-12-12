-- Checks of ingredient nutrition and dish numbers from tech cards (0033_ingredient_nutrition.sql) on the throwaway
-- local Postgres of scripts/test-migrations.sh, which runs every supabase/local-test/*.test.sql after the migrations.
-- Three transactions, each rolled back at the end: nothing stays. The last two hold the checks of who takes the
-- advisory lock, which need a transaction that has not taken it yet. A failed check raises and stops the script
-- (ON_ERROR_STOP).
-- Users, ingredients and dishes are made up. The checks print nothing; only the last line says they passed.
\o /dev/null
begin;

create schema t;
grant usage on schema t to anon, authenticated, service_role;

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

-- A dish's four stored numbers as one text, e.g. '184.1/15.8/4.4/19.8'.
create function t.stored(p_dish uuid)
returns text
language sql
as $$
  select d.kcal_100 || '/' || d.protein_100 || '/' || d.fat_100 || '/' || d.carbs_100 from public.dishes d where d.id = p_dish;
$$;

-- The card's lines replaced through tech_card_save, as the signed-in owner or manager.
create function t.save_card(p_dish uuid, p_batch int, p_lines jsonb)
returns void
language sql
as $$
  select public.tech_card_save(
    p_dish, p_batch, '', '', p_lines, (select c.updated_at from public.tech_cards c where c.dish_id = p_dish)
  );
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

-- ---------- data ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'customer@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000c2', 'Kitchen', 'admin');

select id as cat from public.ingredient_categories order by sort limit 1 \gset

-- Chicken and rice by the kilogram, oil by the litre, eggs by the piece, buns by the pack, salt without nutrition.
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, kcal_100, protein_100, fat_100, carbs_100, piece_weight_g) values
  ('00000000-0000-0000-0000-00000000e001', 'T курица', 'T tovuq', :'cat', 'kg', 165, 31, 3.6, 0, null),
  ('00000000-0000-0000-0000-00000000e002', 'T рис', 'T guruch', :'cat', 'kg', 344, 6.7, 0.7, 78.9, null),
  ('00000000-0000-0000-0000-00000000e003', 'T масло', 'T yogʻ', :'cat', 'l', 899, 0, 99.9, 0, null),
  ('00000000-0000-0000-0000-00000000e004', 'T яйцо', 'T tuxum', :'cat', 'pcs', 157, 12.7, 11.5, 0.7, 55),
  ('00000000-0000-0000-0000-00000000e005', 'T булочка', 'T bulochka', :'cat', 'pack', 270, 8, 3, 52, null),
  ('00000000-0000-0000-0000-00000000e006', 'T соль', 'T tuz', :'cat', 'kg', null, null, null, null, null);

-- D1 gets a full card, D2 stays without a card, D3 gets a card without lines, D4 a card with a line in pieces.
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100) values
  ('00000000-0000-0000-0000-00000000d001', 'T плов', 'T palov', 350, 111, 11, 1, 1),
  ('00000000-0000-0000-0000-00000000d002', 'T суп', 'T shoʻrva', 300, 50, 5, 2, 3),
  ('00000000-0000-0000-0000-00000000d003', 'T салат', 'T salat', 200, 60, 2, 3, 4),
  ('00000000-0000-0000-0000-00000000d004', 'T сэндвич', 'T sendvich', 250, 200, 9, 8, 20);

-- ---------- 1. the new columns and their checks ----------
select t.check(
  (select not nutrition_from_card from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'a dish is on "by hand" by default'
);
select t.check(
  (select num_nulls(kcal_100, protein_100, fat_100, carbs_100, piece_weight_g) = 5
   from public.ingredients where id = '00000000-0000-0000-0000-00000000e006'),
  'an ingredient has no nutrition by default'
);
select t.expect_error(
  $$update public.ingredients set kcal_100 = 900.1 where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_kcal_100_range'
);
select t.expect_error(
  $$update public.ingredients set kcal_100 = -1 where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_kcal_100_range'
);
select t.expect_error(
  $$update public.ingredients set kcal_100 = 'NaN' where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_kcal_100_range'
);
select t.expect_error(
  $$update public.ingredients set protein_100 = -0.1 where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_protein_100_range'
);
select t.expect_error(
  $$update public.ingredients set fat_100 = -0.1 where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_fat_100_range'
);
select t.expect_error(
  $$update public.ingredients set carbs_100 = 101, protein_100 = 0, fat_100 = 0 where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_carbs_100_range'
);
select t.expect_error(
  $$update public.ingredients set kcal_100 = 10 where id = '00000000-0000-0000-0000-00000000e006'$$,
  'ingredients_nutrition_all_or_none'
);
select t.expect_error(
  $$update public.ingredients set carbs_100 = null where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_nutrition_all_or_none'
);
select t.expect_error(
  $$update public.ingredients set protein_100 = 40, fat_100 = 40, carbs_100 = 20.1 where id = '00000000-0000-0000-0000-00000000e001'$$,
  'ingredients_nutrition_sum'
);
select t.expect_error(
  $$update public.ingredients set piece_weight_g = 0 where id = '00000000-0000-0000-0000-00000000e004'$$,
  'ingredients_piece_weight_range'
);
select t.expect_error(
  $$update public.ingredients set piece_weight_g = 100000.1 where id = '00000000-0000-0000-0000-00000000e004'$$,
  'ingredients_piece_weight_range'
);
-- The edges are allowed: 900 kcal, a sum of exactly 100, all zeros (packaging), 0.1 g.
update public.ingredients set kcal_100 = 900, protein_100 = 0, fat_100 = 100, carbs_100 = 0 where id = '00000000-0000-0000-0000-00000000e003';
update public.ingredients set kcal_100 = 0, protein_100 = 0, fat_100 = 0, carbs_100 = 0, piece_weight_g = 0.1 where id = '00000000-0000-0000-0000-00000000e005';
update public.ingredients set kcal_100 = 899, protein_100 = 0, fat_100 = 99.9, carbs_100 = 0 where id = '00000000-0000-0000-0000-00000000e003';
update public.ingredients set kcal_100 = 270, protein_100 = 8, fat_100 = 3, carbs_100 = 52, piece_weight_g = null where id = '00000000-0000-0000-0000-00000000e005';

-- Bought by the litre, the values are per 100 ml: 100 ml of honey weighs about 142 g and holds about 116 g of carbs.
-- Each of the three may reach 150 there and their sum is not limited; kcal stays within 900.
update public.ingredients set kcal_100 = 432, protein_100 = 0.4, fat_100 = 0, carbs_100 = 116 where id = '00000000-0000-0000-0000-00000000e003';
update public.ingredients set protein_100 = 150, fat_100 = 150, carbs_100 = 150 where id = '00000000-0000-0000-0000-00000000e003';
select t.expect_error(
  $$update public.ingredients set carbs_100 = 150.1 where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_carbs_100_range'
);
select t.expect_error(
  $$update public.ingredients set protein_100 = 150.1 where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_protein_100_range'
);
select t.expect_error(
  $$update public.ingredients set fat_100 = 150.1 where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_fat_100_range'
);
select t.expect_error(
  $$update public.ingredients set kcal_100 = 900.1 where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_kcal_100_range'
);
-- The row is checked as a whole: the unit cannot leave the litre while the values do not fit grams.
update public.ingredients set kcal_100 = 432, protein_100 = 0.4, fat_100 = 0, carbs_100 = 116 where id = '00000000-0000-0000-0000-00000000e003';
select t.expect_error(
  $$update public.ingredients set unit = 'kg' where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_carbs_100_range'
);
update public.ingredients set protein_100 = 40, fat_100 = 40, carbs_100 = 30 where id = '00000000-0000-0000-0000-00000000e003';
select t.expect_error(
  $$update public.ingredients set unit = 'kg' where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_nutrition_sum'
);
select t.expect_error(
  $$update public.ingredients set unit = 'pcs' where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_nutrition_sum'
);
-- With values that fit both, the unit changes freely, there and back; and a unit and its values change in one write.
update public.ingredients set protein_100 = 40, fat_100 = 40, carbs_100 = 20 where id = '00000000-0000-0000-0000-00000000e003';
update public.ingredients set unit = 'kg' where id = '00000000-0000-0000-0000-00000000e003';
select t.expect_error(
  $$update public.ingredients set carbs_100 = 20.1 where id = '00000000-0000-0000-0000-00000000e003'$$,
  'ingredients_nutrition_sum'
);
update public.ingredients set unit = 'l', carbs_100 = 116 where id = '00000000-0000-0000-0000-00000000e003';
update public.ingredients set unit = 'kg', kcal_100 = 304, protein_100 = 0.3, fat_100 = 0, carbs_100 = 82 where id = '00000000-0000-0000-0000-00000000e003';
update public.ingredients set unit = 'l', kcal_100 = 899, protein_100 = 0, fat_100 = 99.9, carbs_100 = 0 where id = '00000000-0000-0000-0000-00000000e003';

-- ---------- 2. who writes an ingredient's nutrition ----------
set role anon;
select t.expect_error('select kcal_100 from public.ingredients', 'permission denied');
select t.expect_error($$update public.ingredients set piece_weight_g = 60$$, 'permission denied');
reset role;

set role authenticated;
-- A customer and the kitchen (admin) see no ingredient, so they change none.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
update public.ingredients set piece_weight_g = 60 where id = '00000000-0000-0000-0000-00000000e004';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
update public.ingredients set piece_weight_g = 60 where id = '00000000-0000-0000-0000-00000000e004';
select t.check((select count(*) from public.ingredients) = 0, 'the kitchen reads no ingredient row');
-- A manager adds an ingredient with its nutrition and edits it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
insert into public.ingredients (name_ru, name_uz, category_id, unit, kcal_100, protein_100, fat_100, carbs_100, piece_weight_g)
values ('T банан', 'T banan', :'cat', 'pcs', 96, 1.5, 0.5, 21, 120);
update public.ingredients set kcal_100 = 95, piece_weight_g = 118.5 where name_uz = 'T banan';
-- The checks are the table's, whoever writes.
select t.expect_error($$update public.ingredients set kcal_100 = 901 where name_uz = 'T banan'$$, 'ingredients_kcal_100_range');
reset role;
select t.check(
  (select piece_weight_g = 55 from public.ingredients where id = '00000000-0000-0000-0000-00000000e004'),
  'a customer and the kitchen changed nothing'
);
select t.check(
  (select kcal_100 = 95 and piece_weight_g = 118.5 from public.ingredients where name_uz = 'T banan'),
  'a manager writes nutrition and piece weight'
);

-- ---------- 3. the rule: states and values ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.save_card('00000000-0000-0000-0000-00000000d001', 1200, $$[
  {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 500, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e002", "quantity": 300, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e003", "quantity": 20, "unit": "ml"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e004", "quantity": 2, "unit": "pcs"}
]$$);
select t.save_card('00000000-0000-0000-0000-00000000d004', 400, $$[
  {"ingredient_id": "00000000-0000-0000-0000-00000000e005", "quantity": 2, "unit": "pcs"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 150, "unit": "g"}
]$$);
reset role;
insert into public.tech_cards (dish_id, batch_output_g) values ('00000000-0000-0000-0000-00000000d003', 500);

-- (500×165 + 300×344 + 20×899 + 110×157) ÷ 1200 = 184.125, and so on for the other three.
select t.check(
  (select state = 'ok' and lines = 4 and batch_output_g = 1200 and kcal_100 = 184.1 and protein_100 = 15.8
      and fat_100 = 4.4 and carbs_100 = 19.8 and missing_nutrition = 0 and missing_piece = 0
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d001')),
  'a full card is calculated per 100 g of the cooked dish'
);
select t.check(
  (select state = 'none' and lines = 0 and kcal_100 is null and batch_output_g is null
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d002')),
  'a dish without a card: none'
);
select t.check(
  (select state = 'empty' and lines = 0 and kcal_100 is null
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d003')),
  'a card without lines: empty'
);
select t.check(
  (select state = 'piece' and missing_piece = 1 and missing_nutrition = 0 and kcal_100 is null and protein_100 is null
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d004')),
  'a line in pieces without a piece weight: piece, never zero'
);
select t.check(
  (select count(*) = (select count(*) from public.dishes) from private.tech_card_nutrition()),
  'without an argument: one row per dish'
);
select t.check(
  (select count(*) = 1 from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d001')),
  'with an argument: that dish only'
);

-- An ingredient without nutrition comes before a missing piece weight.
set role authenticated;
select t.save_card('00000000-0000-0000-0000-00000000d004', 400, $$[
  {"ingredient_id": "00000000-0000-0000-0000-00000000e005", "quantity": 2, "unit": "pcs"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 150, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e006", "quantity": 5, "unit": "g"}
]$$);
reset role;
select t.check(
  (select state = 'nutrition' and missing_nutrition = 1 and missing_piece = 1 and lines = 3
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d004')),
  'an ingredient without nutrition: nutrition'
);
-- A batch output far too small for the ingredients gives no possible food: range, not a number.
update public.ingredients set kcal_100 = 0, protein_100 = 0, fat_100 = 0, carbs_100 = 0 where id = '00000000-0000-0000-0000-00000000e006';
update public.ingredients set piece_weight_g = 60 where id = '00000000-0000-0000-0000-00000000e005';
update public.tech_cards set batch_output_g = 20 where dish_id = '00000000-0000-0000-0000-00000000d004';
select t.check(
  (select state = 'range' and kcal_100 is null and missing_nutrition = 0 and missing_piece = 0
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d004')),
  'an impossible result: range'
);
update public.tech_cards set batch_output_g = 400 where dish_id = '00000000-0000-0000-0000-00000000d004';
-- (120×270 + 150×165 + 5×0) ÷ 400 = 142.875; protein (120×8 + 150×31) ÷ 400 = 14.025; fat 2.25; carbs 15.6.
select t.check(
  (select state = 'ok' and kcal_100 = 142.9 and protein_100 = 14.0 and fat_100 = 2.3 and carbs_100 = 15.6
   from private.tech_card_nutrition('00000000-0000-0000-0000-00000000d004')),
  'pieces × piece weight, and zeros count as known'
);

-- ---------- 4. a dish by hand is never touched ----------
select t.check(t.stored('00000000-0000-0000-0000-00000000d001') = '111.0/11.0/1.0/1.0', 'a dish by hand keeps its typed numbers');
select t.check(t.stored('00000000-0000-0000-0000-00000000d004') = '200.0/9.0/8.0/20.0', 'a dish by hand keeps its typed numbers (2)');

-- ---------- 5. the dishes trigger: "from the card" stores the card's numbers ----------
select updated_at as d1_before from public.dishes where id = '00000000-0000-0000-0000-00000000d001' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
-- The kitchen (admin) edits dishes; it reads no ingredient, and the trigger still calculates.
update public.dishes set nutrition_from_card = true where id = '00000000-0000-0000-0000-00000000d001';
reset role;
select t.check(t.stored('00000000-0000-0000-0000-00000000d001') = '184.1/15.8/4.4/19.8', 'switching on writes the card''s numbers');
-- Whatever the client sends.
set role authenticated;
update public.dishes set kcal_100 = 999, protein_100 = 1, fat_100 = 1, carbs_100 = 1, name_ru = 'T плов 2'
where id = '00000000-0000-0000-0000-00000000d001';
reset role;
select t.check(
  (select t.stored(id) = '184.1/15.8/4.4/19.8' and name_ru = 'T плов 2' from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'typed numbers are replaced by the card''s, the other columns are written'
);
-- No card, or a card that cannot be calculated: the row is written as sent.
update public.dishes set nutrition_from_card = true, kcal_100 = 51 where id = '00000000-0000-0000-0000-00000000d002';
update public.dishes set nutrition_from_card = true where id = '00000000-0000-0000-0000-00000000d003';
select t.check(t.stored('00000000-0000-0000-0000-00000000d002') = '51.0/5.0/2.0/3.0', 'no card: the numbers stay as sent');
select t.check(t.stored('00000000-0000-0000-0000-00000000d003') = '60.0/2.0/3.0/4.0', 'an empty card: the numbers stay');
-- A new dish on "from the card" has no card yet.
insert into public.dishes (id, name_ru, name_uz, kcal_100, nutrition_from_card)
values ('00000000-0000-0000-0000-00000000d005', 'T новое', 'T yangi', 12, true);
select t.check(t.stored('00000000-0000-0000-0000-00000000d005') = '12.0/0.0/0.0/0.0', 'a new dish is written as sent');
-- Switching back to "by hand" lets the typed numbers through.
update public.dishes set nutrition_from_card = false, kcal_100 = 300 where id = '00000000-0000-0000-0000-00000000d005';
select t.check(t.stored('00000000-0000-0000-0000-00000000d005') = '300.0/0.0/0.0/0.0', 'by hand again: typed numbers are stored');

-- ---------- 6. the dish follows its card and its ingredients ----------
-- An ingredient's nutrition changes: chicken 165 → 177 kcal. (500×177 + 300×344 + 20×899 + 110×157) ÷ 1200 = 189.125.
update public.dishes set updated_at = now() - interval '1 day' where id in (
  '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d004'
);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
update public.ingredients set kcal_100 = 177 where id = '00000000-0000-0000-0000-00000000e001';
reset role;
select t.check(t.stored('00000000-0000-0000-0000-00000000d001') = '189.1/15.8/4.4/19.8', 'an ingredient''s nutrition reaches the dish');
select t.check(
  (select updated_at > now() - interval '1 hour' from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'a recalculated dish gets a new updated_at'
);
select t.check(
  (select t.stored(id) = '200.0/9.0/8.0/20.0' and updated_at < now() - interval '1 hour'
   from public.dishes where id = '00000000-0000-0000-0000-00000000d004'),
  'a dish by hand with the same ingredient is not written'
);
-- A piece weight changes: an egg 55 → 60 g. kcal (88500 + 103200 + 17980 + 120×157) ÷ 1200 = 190.433.
update public.ingredients set piece_weight_g = 60 where id = '00000000-0000-0000-0000-00000000e004';
select t.check(
  (select kcal_100 = 190.4 from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'a piece weight reaches the dish'
);
-- A change that is not nutrition (the usual price) writes no dish.
update public.dishes set updated_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-00000000d001';
update public.ingredients set usual_price = 45000, kcal_100 = 177 where id = '00000000-0000-0000-0000-00000000e001';
select t.check(
  (select updated_at < now() - interval '1 hour' from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'an unchanged nutrition writes no dish'
);
-- The nutrition is taken away: the card is no longer 'ok' and the dish keeps its last numbers.
update public.ingredients set kcal_100 = null, protein_100 = null, fat_100 = null, carbs_100 = null
where id = '00000000-0000-0000-0000-00000000e002';
select t.check(
  (select kcal_100 = 190.4 from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'an unknown card leaves the last numbers'
);
update public.ingredients set kcal_100 = 344, protein_100 = 6.7, fat_100 = 0.7, carbs_100 = 78.9
where id = '00000000-0000-0000-0000-00000000e002';

-- The recipe changes through tech_card_save: new lines and a new cooked weight.
-- (400×177 + 300×344 + 60×157) ÷ 1000 = 183.42; protein (12400 + 2010 + 762) ÷ 1000 = 15.172; fat 2.34; carbs 23.712.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.save_card('00000000-0000-0000-0000-00000000d001', 1000, $$[
  {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 400, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e002", "quantity": 300, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e004", "quantity": 1, "unit": "pcs"}
]$$);
reset role;
select t.check(t.stored('00000000-0000-0000-0000-00000000d001') = '183.4/15.2/2.3/23.7', 'a saved recipe reaches the dish');
-- Only the cooked weight: ÷ 1100.
set role authenticated;
select t.save_card('00000000-0000-0000-0000-00000000d001', 1100, $$[
  {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 400, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e002", "quantity": 300, "unit": "g"},
  {"ingredient_id": "00000000-0000-0000-0000-00000000e004", "quantity": 1, "unit": "pcs"}
]$$);
reset role;
select t.check(t.stored('00000000-0000-0000-0000-00000000d001') = '166.7/13.8/2.1/21.6', 'a new cooked weight reaches the dish');
-- A first card for a dish already on "from the card" (D2), and lines for the empty card (D3).
set role authenticated;
select t.save_card('00000000-0000-0000-0000-00000000d002', 1000, $$[
  {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 200, "unit": "g"}
]$$);
reset role;
select t.check(t.stored('00000000-0000-0000-0000-00000000d002') = '35.4/6.2/0.7/0.0', 'a first card reaches a dish that waited for it');
-- Lines written one statement at a time (update, delete), as the triggers see them.
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000e002', 100, 'g', 1),
  ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000e003', 50, 'ml', 2);
-- (100×344 + 50×899) ÷ 500 = 158.7; protein 1.34; fat (70 + 4995) ÷ 500 = 10.13; carbs 15.78.
select t.check(t.stored('00000000-0000-0000-0000-00000000d003') = '158.7/1.3/10.1/15.8', 'inserted lines reach the dish');
update public.tech_card_lines set quantity = 200
where dish_id = '00000000-0000-0000-0000-00000000d003' and ingredient_id = '00000000-0000-0000-0000-00000000e002';
select t.check(
  (select kcal_100 = 227.5 from public.dishes where id = '00000000-0000-0000-0000-00000000d003'),
  'an updated line reaches the dish'
);
delete from public.tech_card_lines
where dish_id = '00000000-0000-0000-0000-00000000d003' and ingredient_id = '00000000-0000-0000-0000-00000000e003';
select t.check(t.stored('00000000-0000-0000-0000-00000000d003') = '137.6/2.7/0.3/31.6', 'a deleted line reaches the dish');
delete from public.tech_card_lines where dish_id = '00000000-0000-0000-0000-00000000d003';
select t.check(t.stored('00000000-0000-0000-0000-00000000d003') = '137.6/2.7/0.3/31.6', 'a card emptied keeps the last numbers');
-- A statement that touches no line takes no part.
delete from public.tech_card_lines where dish_id = '00000000-0000-0000-0000-00000000d003';

-- ---------- 7. dish_nutrition ----------
set role anon;
select t.expect_error('select * from public.dish_nutrition()', 'permission denied');
select t.expect_error($$select public.tech_card_nutrition_preview(1000, 300, '[]')$$, 'permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
select t.expect_error('select * from public.dish_nutrition()', 'not_allowed');
select t.expect_error($$select public.tech_card_nutrition_preview(1000, 300, '[]')$$, 'not_allowed');
select t.expect_error('select * from private.tech_card_nutrition()', 'permission denied');
select t.expect_error($$select private.refresh_card_nutrition(null, null)$$, 'permission denied');
-- The kitchen reads it: nutrition is not money.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
select t.check(
  -- The test's five dishes (0040 seeds the chef's dishes too).
  (select count(*) = 5 from public.dish_nutrition() where dish_id::text like '00000000-0000-0000-0000-00000000d00_'),
  'every dish has a row'
);
select t.check(
  (select state = 'ok' and from_card and differs = false and kcal_100 = 166.7 and lines = 3
   from public.dish_nutrition() where dish_id = '00000000-0000-0000-0000-00000000d001'),
  'a dish on "from the card" equals its card'
);
select t.check(
  (select state = 'ok' and not from_card and differs and kcal_100 = 147.4
   from public.dish_nutrition() where dish_id = '00000000-0000-0000-0000-00000000d004'),
  'a dish by hand whose numbers are not the card''s: differs'
);
select t.check(
  (select state = 'empty' and from_card and differs is null and kcal_100 is null
   from public.dish_nutrition() where dish_id = '00000000-0000-0000-0000-00000000d003'),
  'an unknown card: differs is null'
);
select t.check(
  (select state = 'none' and not from_card and differs is null
   from public.dish_nutrition() where dish_id = '00000000-0000-0000-0000-00000000d005'),
  'a dish without a card: none'
);

-- ---------- 8. tech_card_nutrition_preview ----------
-- The saved recipe of D1 gives the saved numbers; the portion is from the values per 100 g (166.7 × 3.5 = 583.45).
select t.check(
  (select p ->> 'state' = 'ok' and (p ->> 'complete')::boolean
      and (p ->> 'kcal_100')::numeric = 166.7 and (p ->> 'protein_100')::numeric = 13.8
      and (p ->> 'fat_100')::numeric = 2.1 and (p ->> 'carbs_100')::numeric = 21.6
      and (p ->> 'kcal_portion')::numeric = 583.5 and (p ->> 'protein_portion')::numeric = 48.3
      and jsonb_array_length(p -> 'lines') = 3
      and (p #>> '{lines,0,grams}')::numeric = 400 and (p #>> '{lines,0,kcal}')::numeric = 708
      and (p #>> '{lines,2,grams}')::numeric = 60 and (p #>> '{lines,2,kcal}')::numeric = 94.2
      and p #>> '{lines,0,problem}' is null
   from public.tech_card_nutrition_preview(1100, 350, $$[
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": "400", "unit": "g"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e002", "quantity": 300, "unit": "g"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e004", "quantity": 1, "unit": "pcs"}
   ]$$) p),
  'the preview of a saved recipe gives the saved numbers'
);
-- Every problem a line can have; the totals are then unknown.
select t.check(
  (select p ->> 'state' = 'invalid' and not (p ->> 'complete')::boolean and p ->> 'kcal_100' is null
      and p #>> '{lines,0,problem}' = 'ingredient' and p #>> '{lines,1,problem}' = 'ingredient'
      and p #>> '{lines,2,problem}' = 'quantity' and p #>> '{lines,3,problem}' = 'quantity'
      and p #>> '{lines,4,problem}' = 'unit' and p #>> '{lines,5,problem}' = 'ingredient'
      and p #>> '{lines,0,kcal}' is null
   from public.tech_card_nutrition_preview(1000, 300, $$[
     {"ingredient_id": "00000000-0000-0000-0000-0000000000ff", "quantity": 1, "unit": "g"},
     {"ingredient_id": "not-a-uuid", "quantity": 1, "unit": "g"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": "NaN", "unit": "g"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 0.0001, "unit": "g"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 1, "unit": "kg"},
     7
   ]$$) p),
  'a line that cannot be read is a problem, never an error'
);
reset role;
update public.ingredients set kcal_100 = null, protein_100 = null, fat_100 = null, carbs_100 = null
where id = '00000000-0000-0000-0000-00000000e006';
update public.ingredients set piece_weight_g = null where id = '00000000-0000-0000-0000-00000000e005';
set role authenticated;
select t.check(
  (select p ->> 'state' = 'nutrition' and p #>> '{lines,0,problem}' = 'nutrition' and p #>> '{lines,1,problem}' = 'piece'
      and p #>> '{lines,2,problem}' is null and (p #>> '{lines,2,kcal}')::numeric = 177 and p ->> 'kcal_100' is null
   from public.tech_card_nutrition_preview(1000, 300, $$[
     {"ingredient_id": "00000000-0000-0000-0000-00000000e006", "quantity": 5, "unit": "g"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e005", "quantity": 2, "unit": "pcs"},
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 100, "unit": "g"}
   ]$$) p),
  'missing nutrition and a missing piece weight are named per line'
);
select t.check(
  (select p ->> 'state' = 'piece' and p ->> 'kcal_100' is null
   from public.tech_card_nutrition_preview(1000, 300, $$[
     {"ingredient_id": "00000000-0000-0000-0000-00000000e005", "quantity": 2, "unit": "pcs"}
   ]$$) p),
  'only a missing piece weight: piece'
);
select t.check(
  (select p ->> 'state' = 'empty' and not (p ->> 'complete')::boolean from public.tech_card_nutrition_preview(1000, 300, '[]') p),
  'no lines: empty'
);
select t.check(
  (select p ->> 'state' = 'batch' and p ->> 'kcal_100' is null and (p #>> '{lines,0,kcal}')::numeric = 177
   from public.tech_card_nutrition_preview(0, 300, $$[
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 100, "unit": "g"}
   ]$$) p),
  'no batch output: batch, the lines are still shown'
);
select t.check(
  (select p ->> 'state' = 'range' and p ->> 'kcal_100' is null
   from public.tech_card_nutrition_preview(10, 300, $$[
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 1000, "unit": "g"}
   ]$$) p),
  'an impossible result: range'
);
select t.check(
  (select p ->> 'state' = 'ok' and (p ->> 'kcal_100')::numeric = 17.7 and p ->> 'kcal_portion' is null
   from public.tech_card_nutrition_preview(1000, 0, $$[
     {"ingredient_id": "00000000-0000-0000-0000-00000000e001", "quantity": 100, "unit": "g"}
   ]$$) p),
  'no portion: the values per 100 g only'
);
select t.expect_error('select public.tech_card_nutrition_preview(1000, 300, null)', 'bad_request');
select t.expect_error($$select public.tech_card_nutrition_preview(1000, 300, '{}')$$, 'bad_request');
reset role;

-- ---------- 9. what was there before still works ----------
-- The cost functions of 0023 read the same cards.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.check(
  (select count(*) = 5 from public.dish_costs() where dish_id::text like '00000000-0000-0000-0000-00000000d00_'),
  'dish_costs still returns every dish'
);
select t.check(
  (select jsonb_array_length(public.tech_card_recipes(array['00000000-0000-0000-0000-00000000d001']::uuid[])) = 1),
  'tech_card_recipes still returns the card'
);
reset role;
-- Archiving a dish on "from the card" (0023's trigger and the new ones on one row).
update public.dishes set archived_at = now() where id = '00000000-0000-0000-0000-00000000d001';
select t.check(
  (select not active and t.stored(id) = '166.7/13.8/2.1/21.6' from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'an archived dish is switched off and keeps its numbers'
);
-- A dish removed with its card and lines (the cascade fires the line trigger on a dish that is gone).
delete from public.dishes where id = '00000000-0000-0000-0000-00000000d002';
select t.check(
  (select count(*) = 0 from public.tech_card_lines where dish_id = '00000000-0000-0000-0000-00000000d002'),
  'a deleted dish takes its card and lines'
);

rollback;

-- ---------- 10. who takes the advisory lock ----------
-- A second transaction, so nothing above has taken the lock yet. The data is written with the triggers off
-- (session_replication_role), so the setup takes no lock either.
begin;

create function pg_temp.held()
returns int
language sql
as $$
  select count(*)::int from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid();
$$;

create function pg_temp.check(p_ok boolean, p_what text)
returns void
language plpgsql
as $$
begin
  if p_ok is not true then
    raise exception 'check failed: %', p_what;
  end if;
end;
$$;

set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'customer@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000c2', 'Kitchen', 'admin');
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, kcal_100, protein_100, fat_100, carbs_100)
select '00000000-0000-0000-0000-00000000e001', 'L курица', 'L tovuq', c.id, 'kg', 165, 31, 3.6, 0
from public.ingredient_categories c order by c.sort limit 1;
insert into public.dishes (id, name_ru, name_uz, nutrition_from_card) values
  ('00000000-0000-0000-0000-00000000d001', 'L плов', 'L palov', true),
  ('00000000-0000-0000-0000-00000000d002', 'L суп', 'L shoʻrva', true);
insert into public.tech_cards (dish_id, batch_output_g) values
  ('00000000-0000-0000-0000-00000000d001', 1000),
  ('00000000-0000-0000-0000-00000000d002', 1000);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e001', 200, 'g'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e001', 300, 'g');
set local session_replication_role = origin;
select pg_temp.check(pg_temp.held() = 0, 'the setup took no lock');
-- Every dish, the seeded ones of 0040 too.
select count(*) as dishes_before from public.dishes \gset

-- The public key: statements that change no row (row level security) take no lock, so they cannot queue staff saves.
set role anon;
update public.dishes set name_ru = name_ru;
delete from public.dishes;
reset role;
select pg_temp.check(pg_temp.held() = 0, 'anon takes no lock');
-- A signed-in customer.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
update public.dishes set name_ru = name_ru;
delete from public.dishes;
reset role;
select pg_temp.check(pg_temp.held() = 0, 'a customer takes no lock');
select pg_temp.check((select count(*) = :dishes_before from public.dishes), 'and changed nothing');

-- A dish delete, even with a card and lines, never takes the lock: nothing is calculated for it, and the cascade's
-- line trigger finds no dish left. So a delete holds its dish row without ever waiting for the lock.
delete from public.dishes where id = '00000000-0000-0000-0000-00000000d002';
select pg_temp.check(
  (select count(*) = 0 from public.tech_card_lines where dish_id = '00000000-0000-0000-0000-00000000d002'),
  'the dish went with its card and lines'
);
select pg_temp.check(pg_temp.held() = 0, 'a dish delete takes no lock');
-- A staff member's delete as well (the kitchen may delete a dish through the API).
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
delete from public.dishes where id = '00000000-0000-0000-0000-0000000000ff';
reset role;
select pg_temp.check(pg_temp.held() = 0, 'a staff delete takes no lock');

-- Staff take it for an insert or update, before any row: even a statement that matches no row.
set role authenticated;
update public.dishes set name_ru = name_ru where false;
reset role;
select pg_temp.check(pg_temp.held() = 1, 'a staff update takes the lock');
select pg_temp.check(
  (select kcal_100 = 0 from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'which by itself writes nothing'
);
-- And a real write then calculates: 200 g × 165 ÷ 1000 g = 33.
set role authenticated;
update public.dishes set name_ru = 'L плов 2' where id = '00000000-0000-0000-0000-00000000d001';
reset role;
select pg_temp.check(
  (select kcal_100 = 33 and name_ru = 'L плов 2' from public.dishes where id = '00000000-0000-0000-0000-00000000d001'),
  'a staff update is calculated under the lock'
);

rollback;

-- A role that is not the API's (the service role; postgres here) takes it too: it can change rows.
begin;
create function pg_temp.held()
returns int
language sql
as $$
  select count(*)::int from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid();
$$;
set role service_role;
update public.dishes set name_ru = name_ru where false;
reset role;
do $$
begin
  if pg_temp.held() <> 1 then
    raise exception 'check failed: the service role takes the lock';
  end if;
end;
$$;
rollback;

\o
\echo ingredient nutrition checks passed
