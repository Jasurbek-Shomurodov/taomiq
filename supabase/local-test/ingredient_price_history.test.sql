-- Checks of the price history (0037_ingredient_price_history.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh: one row per real change of a usual price, from every writer (an insert, the form's
-- update, the price sheet's ingredient_prices_save), who made it, the append-only guards, who may read it, and
-- ingredient_price_last_changed. One transaction, rolled back at the end: nothing stays. A failed check raises and stops
-- the script (ON_ERROR_STOP). Users are made up. The checks print nothing; only the last line says they passed.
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

-- The changes of one ingredient as "old>new@name" in order, e.g. "null>40000@Owner,40000>50000@Manager".
create function t.history(p_id uuid)
returns text
language sql
as $$
  select coalesce(string_agg(
    coalesce(c.old_price::text, 'null') || '>' || coalesce(c.new_price::text, 'null') || '@' || c.changed_by_name,
    ',' order by c.changed_at, c.id), '')
  from public.ingredient_price_changes c
  where c.ingredient_id = p_id;
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'customer@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000c2', 'Kitchen', 'admin');

select c.id as cat from public.ingredient_categories c where c.sort = 10 \gset

-- ---------- 1. the backfill ----------
-- The seed of 0034 has no prices, so the history starts empty here; on production every priced ingredient got one
-- opening row.
select t.check((select count(*) = 0 from public.ingredient_price_changes), 'no price, no opening row');
select t.check(
  (select count(*) = 0 from public.ingredient_price_changes c where c.opening and c.old_price is not null),
  'an opening row never has an old price'
);

-- ---------- 2. every writer records a change ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into public.ingredients (name_ru, name_uz, category_id, unit, usual_price)
values ('T рис', 'T guruch', :'cat', 'kg', 40000);
insert into public.ingredients (name_ru, name_uz, category_id, unit)
values ('T соль', 'T tuz', :'cat', 'kg');
reset role;
select i.id as rice from public.ingredients i where i.name_ru = 'T рис' \gset
select i.id as salt from public.ingredients i where i.name_ru = 'T соль' \gset

select t.check(t.history(:'rice') = 'null>40000@Owner', 'an ingredient added with a price: one change, by the owner');
select t.check(t.history(:'salt') = '', 'an ingredient added without a price: no change');
select t.check(
  (select c.changed_by = '00000000-0000-0000-0000-0000000000a1' and not c.opening
   from public.ingredient_price_changes c where c.ingredient_id = :'rice'),
  'the change names its author and is not an opening row'
);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
-- The form saves every field: a change of the name with the same price records nothing.
update public.ingredients set name_ru = 'T рис девзира', usual_price = 40000 where id = :'rice';
-- The form changes the price.
update public.ingredients set usual_price = 45000 where id = :'rice';
-- The price sheet: one changed, one set for the first time, then one cleared.
select public.ingredient_prices_save(jsonb_build_array(
  jsonb_build_object('id', :'rice', 'price', 50000),
  jsonb_build_object('id', :'salt', 'price', 3000)
));
select public.ingredient_prices_save(jsonb_build_array(jsonb_build_object('id', :'salt', 'price', null)));
-- The same price again: nothing.
select public.ingredient_prices_save(jsonb_build_array(jsonb_build_object('id', :'rice', 'price', 50000)));
reset role;

select t.check(
  t.history(:'rice') = 'null>40000@Owner,40000>45000@Manager,45000>50000@Manager',
  'the form and the sheet record each real change, in order, by the manager'
);
select t.check(t.history(:'salt') = 'null>3000@Manager,3000>null@Manager', 'a price set and cleared');

-- The server's secret key (no signed-in user): recorded without an author.
select set_config('request.jwt.claim.sub', '', false);
update public.ingredients set usual_price = 52000 where id = :'rice';
select t.check(
  (select c.changed_by is null and c.changed_by_name = '' from public.ingredient_price_changes c
   where c.ingredient_id = :'rice' and c.new_price = 52000),
  'a change without a signed-in user has no author'
);

-- A staff member without a display name: the name stays empty, never the account's email (managers read the table).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b9', 'noname@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000b9', '', 'manager');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b9', false);
update public.ingredients set usual_price = 53000 where id = :'rice';
reset role;
select t.check(
  (select c.changed_by = '00000000-0000-0000-0000-0000000000b9' and c.changed_by_name = ''
   from public.ingredient_price_changes c where c.ingredient_id = :'rice' and c.new_price = 53000),
  'no display name: the name is empty, not the email'
);
select t.check(
  not exists (select 1 from public.ingredient_price_changes c where c.changed_by_name like '%@%'),
  'no email anywhere in the history'
);

-- ---------- 3. the table's own rules ----------
select t.expect_error(
  format($$insert into public.ingredient_price_changes (ingredient_id, old_price, new_price) values (%L, 5, 5)$$, :'rice'),
  'ingredient_price_changes_differ'
);
select t.expect_error(
  format($$insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, opening) values (%L, 5, 6, true)$$, :'rice'),
  'ingredient_price_changes_opening'
);
select t.expect_error(
  format($$update public.ingredient_price_changes set new_price = 1 where ingredient_id = %L$$, :'rice'),
  'price_history_append_only'
);
select t.expect_error(
  format($$delete from public.ingredient_price_changes where ingredient_id = %L$$, :'rice'),
  'price_history_append_only'
);
select t.expect_error('truncate public.ingredient_price_changes', 'price_history_append_only');

-- A removed account: its changes stay, without the account, with the name.
delete from auth.users where id = '00000000-0000-0000-0000-0000000000b2';
select t.check(
  (select count(*) = 4 and bool_and(c.changed_by is null and c.changed_by_name = 'Manager')
   from public.ingredient_price_changes c where c.changed_by_name = 'Manager'),
  'a removed account''s changes are kept with its name'
);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager');

-- ---------- 4. who reads, nobody writes ----------
set role anon;
select t.expect_error('select count(*) from public.ingredient_price_changes', 'permission denied');
select t.expect_error('select * from public.ingredient_price_last_changed()', 'permission denied');
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
select t.check((select count(*) = 0 from public.ingredient_price_changes), 'a customer reads nothing');
select t.expect_error('select * from public.ingredient_price_last_changed()', 'not_allowed');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
select t.check((select count(*) = 0 from public.ingredient_price_changes), 'the kitchen reads nothing');
select t.expect_error('select * from public.ingredient_price_last_changed()', 'not_allowed');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t.check((select count(*) = 7 from public.ingredient_price_changes), 'a manager reads the history');
select t.expect_error(
  format($$insert into public.ingredient_price_changes (ingredient_id, new_price) values (%L, 1)$$, :'rice'),
  'permission denied'
);
select t.expect_error('delete from public.ingredient_price_changes', 'permission denied');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.check((select count(*) = 7 from public.ingredient_price_changes), 'the owner reads the history');
reset role;

set role service_role;
select t.check((select count(*) = 7 from public.ingredient_price_changes), 'the secret key reads the history');
select t.expect_error(
  format($$insert into public.ingredient_price_changes (ingredient_id, new_price) values (%L, 1)$$, :'rice'),
  'permission denied'
);
reset role;

-- ---------- 5. ingredient_price_last_changed ----------
-- An opening row is not a change: an ingredient with only that one is not listed.
insert into public.ingredients (name_ru, name_uz, category_id, unit) values ('T мука', 'T un', :'cat', 'kg');
select i.id as flour from public.ingredients i where i.name_ru = 'T мука' \gset
insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, opening) values (:'flour', null, 9000, true);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t.check(
  (select count(*) = 2 from public.ingredient_price_last_changed()),
  'one row per ingredient with a real change'
);
select t.check(
  (select l.changed_at = now() from public.ingredient_price_last_changed() l where l.ingredient_id = :'rice'),
  'the latest change of the rice'
);
select t.check(
  not exists (select 1 from public.ingredient_price_last_changed() l where l.ingredient_id = :'flour'),
  'an opening row alone is not a change'
);
reset role;

rollback;
\o
\echo ingredient price history checks passed
