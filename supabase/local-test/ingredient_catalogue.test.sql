-- Checks of the ingredient catalogue (0034_ingredient_catalogue.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh, which runs every supabase/local-test/*.test.sql after the migrations: the category icons
-- and the two new categories, the seeded ingredients, the icon and site columns with their checks and grants, and
-- ingredient_prices_save. One transaction, rolled back at the end: nothing stays. A failed check raises and stops the
-- script (ON_ERROR_STOP).
-- Users are made up. The checks print nothing; only the last line says they passed.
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

-- The id of a seeded ingredient by its Russian name.
create function t.ing(p_name_ru text)
returns uuid
language sql
as $$
  select i.id from public.ingredients i where i.name_ru = p_name_ru and i.archived_at is null;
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

-- ---------- 1. categories ----------
select t.check((select count(*) = 12 from public.ingredient_categories), 'ten categories of 0022 and two new ones');
select t.check(
  (select string_agg(c.icon, ',' order by c.sort) from public.ingredient_categories c)
    = 'meat,fish,milk,vegetable,apple,grain,bread,nut,oil,spice,package,basket',
  'every category has its icon, in the order of sort'
);
select t.check(
  (select c.name_uz = 'Non va pishiriqlar' and c.name_uzc = 'Нон ва пишириқлар'
   from public.ingredient_categories c where c.name_ru = 'Хлеб и выпечка'),
  'the bread category has its names'
);
select t.expect_error(
  $$update public.ingredient_categories set icon = 'pizza' where sort = 10$$,
  'ingredient_categories_icon_key'
);
select t.expect_error($$update public.ingredient_categories set icon = null where sort = 10$$, 'null value');
select t.check(
  (select column_default = '''package''::text' from information_schema.columns
   where table_schema = 'public' and table_name = 'ingredient_categories' and column_name = 'icon'),
  'a new category gets the package icon'
);

-- ---------- 2. the seed ----------
-- 144 from 0034 and the 7 the chef's tech cards needed (0040).
select t.check((select count(*) = 151 from public.ingredients), 'the seeds added 151 ingredients');
select t.check(
  (select bool_and(i.usual_price is null and i.created_by is null and i.archived_at is null and i.kcal_100 is not null)
   from public.ingredients i),
  'seeded: no price, no author, in use, with nutrition'
);
select t.check(
  (select bool_and(i.piece_weight_g is not null) from public.ingredients i where i.unit in ('pcs', 'pack')),
  'everything bought by the piece or the pack has a piece weight'
);
select t.check(
  (select count(*) = 0 from public.ingredient_categories c
   where not exists (select 1 from public.ingredients i where i.category_id = c.id)),
  'every category got seed rows'
);
select t.check(
  (select bool_and(i.icon is distinct from c.icon)
   from public.ingredients i join public.ingredient_categories c on c.id = i.category_id),
  'an ingredient has its own icon only where it differs from its category''s'
);
select t.check(
  (select bool_and(not i.show_on_site)
   from public.ingredients i join public.ingredient_categories c on c.id = i.category_id
   where c.name_ru in ('Упаковка', 'Специи и приправы')),
  'packaging and spices are off the site'
);
select t.check(
  (select bool_and(not i.show_on_site) from public.ingredients i
   where i.name_ru in ('Вода питьевая', 'Масло подсолнечное', 'Масло хлопковое', 'Соль')),
  'water, frying oil and salt are off the site'
);
select t.check(
  (select bool_and(i.show_on_site) from public.ingredients i
   where i.name_ru in ('Куриное филе', 'Киноа', 'Авокадо', 'Тыква', 'Райхон (базилик)', 'Сюзьма')),
  'the marketing ones are on the site'
);
select t.check(
  (select i.name_uz = 'Tovuq filesi' and i.name_uzc = 'Товуқ филеси' and i.unit = 'kg' and i.kcal_100 = 113
     and i.protein_100 = 23.6 and i.icon = 'poultry'
   from public.ingredients i where i.name_ru = 'Куриное филе'),
  'chicken fillet as seeded'
);
select t.check(
  (select i.unit = 'pcs' and i.piece_weight_g = 48 and i.icon = 'egg'
   from public.ingredients i where i.name_ru = 'Яйцо куриное'),
  'an egg is counted in pieces of 48 g (edible part)'
);
select t.check(
  (select count(*) = 0 from public.ingredients i where i.name_uz ~ '[''‘’`]'),
  'Latin names use the modifier letters (ʻ), never a plain apostrophe'
);

-- ---------- 3. ingredients.icon and show_on_site ----------
select t.expect_error(
  $$update public.ingredients set icon = 'cheese' where name_ru = 'Сыр твёрдый'$$,
  'ingredients_icon_key'
);
select t.expect_error(
  $$update public.ingredients set show_on_site = null where name_ru = 'Сыр твёрдый'$$,
  'null value'
);

set role anon;
select t.expect_error('select icon from public.ingredients', 'permission denied');
select t.expect_error('select icon from public.ingredient_categories', 'permission denied');
select t.expect_error($$update public.ingredients set show_on_site = false$$, 'permission denied');
reset role;

set role authenticated;
-- A customer and the kitchen (admin) see no ingredient, so they change none.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
update public.ingredients set show_on_site = false where name_ru = 'Куриное филе';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
update public.ingredients set show_on_site = false where name_ru = 'Куриное филе';
-- A manager sets an ingredient's icon and switch, and adds one with both; the category icon is the owner's.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
update public.ingredients set icon = 'herb', show_on_site = false where name_ru = 'Шпинат';
insert into public.ingredients (name_ru, name_uz, category_id, unit, icon, show_on_site)
select 'T соус', 'T sous', c.id, 'kg', 'sauce', false from public.ingredient_categories c where c.sort = 70;
update public.ingredient_categories set icon = 'sweet' where name_ru = 'Прочее';
-- The owner sets a category's icon and adds a category with one.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
update public.ingredient_categories set icon = 'coffee' where name_ru = 'Упаковка';
insert into public.ingredient_categories (name_ru, name_uz, icon) values ('T заготовки', 'T tayyorlamalar', 'drop');
reset role;
select t.check(
  (select show_on_site from public.ingredients where name_ru = 'Куриное филе'),
  'a customer and the kitchen changed nothing'
);
select t.check(
  (select icon = 'herb' and not show_on_site from public.ingredients where name_ru = 'Шпинат'),
  'a manager sets an ingredient''s icon and switch'
);
select t.check(
  (select icon = 'sauce' and not show_on_site from public.ingredients where name_ru = 'T соус'),
  'a manager adds an ingredient with its icon and switch'
);
select t.check((select icon = 'basket' from public.ingredient_categories where name_ru = 'Прочее'), 'a manager changes no category');
select t.check((select icon = 'coffee' from public.ingredient_categories where name_ru = 'Упаковка'), 'the owner sets a category icon');
select t.check(
  (select icon = 'drop' from public.ingredient_categories where name_ru = 'T заготовки'),
  'the owner adds a category with its icon'
);

-- ---------- 4. ingredient_prices_save: who ----------
set role anon;
select t.expect_error($$select public.ingredient_prices_save('[]')$$, 'permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
select t.expect_error($$select public.ingredient_prices_save('[]')$$, 'not_allowed');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
select t.expect_error($$select public.ingredient_prices_save('[]')$$, 'not_allowed');
reset role;

-- ---------- 5. ingredient_prices_save: what ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t.check(public.ingredient_prices_save('[]') = 0, 'an empty sheet changes nothing');
select t.check(
  public.ingredient_prices_save(jsonb_build_array(
    jsonb_build_object('id', t.ing('Куриное филе'), 'price', 48000),
    jsonb_build_object('id', t.ing('Киноа'), 'price', 95000),
    jsonb_build_object('id', t.ing('Соль'), 'price', null)
  )) = 2,
  'two prices set; a price that stays empty is not counted'
);
-- The same sheet again: nothing changes, no second audit line.
select t.check(
  public.ingredient_prices_save(jsonb_build_array(
    jsonb_build_object('id', t.ing('Куриное филе'), 'price', 48000),
    jsonb_build_object('id', t.ing('Киноа'), 'price', 95000)
  )) = 0,
  'saving the same prices changes nothing'
);
-- Clearing one and changing the other.
select t.check(
  public.ingredient_prices_save(jsonb_build_array(
    jsonb_build_object('id', t.ing('Куриное филе'), 'price', 52000),
    jsonb_build_object('id', t.ing('Киноа'), 'price', null)
  )) = 2,
  'a price changed and one cleared'
);

-- Refused, and nothing of the batch is written.
select t.expect_error($$select public.ingredient_prices_save('{}')$$, 'bad_request');
select t.expect_error($$select public.ingredient_prices_save(null)$$, 'bad_request');
select t.expect_error($$select public.ingredient_prices_save('[1]')$$, 'bad_request');
select t.expect_error($$select public.ingredient_prices_save('[{"id": "x", "price": 1}]')$$, 'bad_request');
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s"}]')$$, t.ing('Нут')),
  'bad_request'
);
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s", "price": 1}, {"id": "%s", "price": 2}]')$$, t.ing('Нут'), t.ing('Нут')),
  'bad_request'
);
select t.expect_error(
  format(
    $$select public.ingredient_prices_save(%L)$$,
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'price', 1)) from generate_series(1, 501))
  ),
  'bad_request'
);
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s", "price": 0}]')$$, t.ing('Нут')),
  'bad_price'
);
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s", "price": -5}]')$$, t.ing('Нут')),
  'bad_price'
);
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s", "price": 1500.5}]')$$, t.ing('Нут')),
  'bad_price'
);
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s", "price": "1500"}]')$$, t.ing('Нут')),
  'bad_price'
);
select t.expect_error(
  format($$select public.ingredient_prices_save('[{"id": "%s", "price": 100000000001}]')$$, t.ing('Нут')),
  'bad_price'
);
select t.expect_error(
  format(
    $$select public.ingredient_prices_save('[{"id": "%s", "price": 30000}, {"id": "00000000-0000-0000-0000-00000000ffff", "price": 1}]')$$,
    t.ing('Нут')
  ),
  'not_found'
);
select t.expect_error(
  format(
    $$select public.ingredient_prices_save('[{"id": "%s", "price": 30000}, {"id": "%s", "price": 0}]')$$,
    t.ing('Нут'), t.ing('Маш')
  ),
  'bad_price'
);
reset role;

select t.check(
  (select usual_price = 52000 from public.ingredients where name_ru = 'Куриное филе')
    and (select usual_price is null from public.ingredients where name_ru = 'Киноа')
    and (select bool_and(usual_price is null) from public.ingredients where name_ru in ('Нут', 'Маш')),
  'the prices are as saved, and a refused sheet wrote nothing'
);

-- The audit log: one line per save that changed something, with the manager as the actor.
select t.check(
  (select count(*) = 2 from public.audit_log a where a.subject = 'ingredients:prices'),
  'two saves changed prices: two audit lines'
);
select t.check(
  (select a.area = 'catalog' and a.action = 'changed' and a.actor_name = 'Manager'
     and a.summary -> 'count' = '2'::jsonb and a.summary -> 'more' = '0'::jsonb
     and a.summary -> 'items' = jsonb_build_array(
       jsonb_build_object('name_ru', 'Киноа', 'name_uz', 'Kinoa', 'from', 95000),
       jsonb_build_object('name_ru', 'Куриное филе', 'name_uz', 'Tovuq filesi', 'from', 48000, 'to', 52000)
     )
   from public.audit_log a where a.subject = 'ingredients:prices' order by a.id desc limit 1),
  'the audit line lists the changes, a cleared price without "to"'
);

-- A sheet of 25 changes: one transaction, 20 listed, 5 more.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.check(
  public.ingredient_prices_save(
    (select jsonb_agg(jsonb_build_object('id', i.id, 'price', 1000 + n))
     from (select i.id, row_number() over (order by i.name_ru) as n
           from public.ingredients i where i.usual_price is null order by i.name_ru limit 25) i)
  ) = 25,
  'the owner saves 25 prices at once'
);
-- The highest price the column takes; an archived ingredient keeps a price too.
update public.ingredients set archived_at = now() where name_ru = 'Перловка';
select t.check(
  public.ingredient_prices_save(jsonb_build_array(
    jsonb_build_object('id', (select id from public.ingredients where name_ru = 'Перловка'), 'price', 100000000000)
  )) = 1,
  'the largest price, on an archived ingredient'
);
reset role;
select t.check(
  (select jsonb_array_length(a.summary -> 'items') = 20 and a.summary -> 'more' = '5'::jsonb and a.actor_name = 'Owner'
   from public.audit_log a where a.subject = 'ingredients:prices' and a.summary -> 'count' = '25'::jsonb),
  'a large sheet lists 20 changes and counts the rest'
);
select t.check(
  (select usual_price = 100000000000 from public.ingredients where name_ru = 'Перловка'),
  'the archived ingredient has its price'
);

rollback;

\o
\echo ingredient catalogue checks passed
