-- Checks of a main dish's level copies going off, on, into the archive and back with it (0055_restore_dish_copies.sql;
-- docs/plans/review-high-fixes.md, slice 2) on the throwaway local Postgres of scripts/test-migrations.sh, after every
-- migration. One transaction, rolled back at the end: nothing stays. A failed check raises and stops the script
-- (ON_ERROR_STOP). Programs, levels and dishes are made up. Only the last line says the checks passed.
\o /dev/null
begin;

create schema t;

-- The state of the dishes a (main), b, c (its copies) and x (another main dish's copy), as "a:on b:off c:archived x:on".
create function t.state()
returns text
language sql
as $$
  select string_agg(
    d.code || ':' || case when d.archived_at is not null then 'archived' when d.active then 'on' else 'off' end,
    ' ' order by d.code)
  from public.dishes d where d.code in ('a', 'b', 'c', 'x')
$$;

create function t.expect(p_state text, p_what text)
returns void
language plpgsql
as $$
begin
  if t.state() is distinct from p_state then
    raise exception 'check failed: %: expected "%", got "%"', p_what, p_state, t.state();
  end if;
end;
$$;

-- ---------- data ----------
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000c001', 't-copies', 'COPIES');
insert into public.program_variants (id, program_id, kcal, price_per_day) values
  ('00000000-0000-0000-0000-00000000c011', '00000000-0000-0000-0000-00000000c001', 1200, 100000),
  ('00000000-0000-0000-0000-00000000c012', '00000000-0000-0000-0000-00000000c001', 1500, 100000);
insert into public.dishes (id, code, name_ru, name_uz, base_dish_id, level_variant_id) values
  ('00000000-0000-0000-0000-00000000c0a0', 'a', 'Плов', 'Palov', null, null),
  ('00000000-0000-0000-0000-00000000c0e0', 'e', 'Суп', 'Sho''rva', null, null);
insert into public.dishes (code, name_ru, name_uz, base_dish_id, level_variant_id) values
  ('b', 'Плов', 'Palov', '00000000-0000-0000-0000-00000000c0a0', '00000000-0000-0000-0000-00000000c011'),
  ('c', 'Плов', 'Palov', '00000000-0000-0000-0000-00000000c0a0', '00000000-0000-0000-0000-00000000c012'),
  ('x', 'Суп', 'Sho''rva', '00000000-0000-0000-0000-00000000c0e0', '00000000-0000-0000-0000-00000000c011');
select t.expect('a:on b:on c:on x:on', 'the start');

-- ---------- 1. off and on ----------
update public.dishes set active = false where code = 'a';
select t.expect('a:off b:off c:off x:on', 'the main dish off: its copies off, another dish''s copy untouched');
update public.dishes set name_ru = 'Плов 2' where code = 'a';
select t.expect('a:off b:off c:off x:on', 'an edit while the main dish is off switches nothing on');
update public.dishes set active = true where code = 'a';
select t.expect('a:on b:on c:on x:on', 'the main dish on: its copies on');

-- ---------- 2. a copy switched off by itself ----------
update public.dishes set active = false where code = 'b';
-- The dish form sends every column, active included.
update public.dishes set name_ru = 'Плов 3', active = true where code = 'a';
select t.expect('a:on b:off c:on x:on', 'a save of a main dish that stays on leaves the copy off');
do $$ begin
  if (select count(*) from public.dishes where code in ('b', 'c') and name_ru = 'Плов 3') <> 2 then
    raise exception 'check failed: the copies'' names follow the main dish';
  end if;
end $$;
update public.dishes set active = false where code = 'a';
update public.dishes set active = true where code = 'a';
select t.expect('a:on b:on c:on x:on', 'off and on again: every copy on, also the one switched off by itself');

-- ---------- 3. the archive and back ----------
-- Times as the app sends them (setDishArchived: the server's clock, not the transaction's).
update public.dishes set archived_at = '2026-12-01 10:00:00.123+00' where code = 'a';
select t.expect('a:archived b:archived c:archived x:on', 'archived: its copies too');
-- Archived a second time (a stale window): the copies take the new time, so they still come back.
update public.dishes set archived_at = '2026-12-02 10:00:00.456+00' where code = 'a';
update public.dishes set archived_at = null where code = 'a';
select t.expect('a:off b:off c:off x:on', 'restored: its copies too, all off until switched on');
update public.dishes set active = true where code = 'a';
select t.expect('a:on b:on c:on x:on', 'then on: its copies on');

-- Restored and switched on in one statement.
update public.dishes set archived_at = '2026-12-03 10:00:00+00' where code = 'a';
update public.dishes set archived_at = null, active = true where code = 'a';
select t.expect('a:on b:on c:on x:on', 'restored and on at once');

-- ---------- 4. a copy archived by itself ----------
update public.dishes set archived_at = '2026-12-04 10:00:00+00' where code = 'b';
select t.expect('a:on b:archived c:on x:on', 'one copy archived by itself');
update public.dishes set active = false where code = 'a';
update public.dishes set active = true where code = 'a';
select t.expect('a:on b:archived c:on x:on', 'off and on: the archived copy stays archived, no failure');
update public.dishes set archived_at = '2026-12-05 10:00:00+00' where code = 'a';
update public.dishes set archived_at = null where code = 'a';
update public.dishes set active = true where code = 'a';
select t.expect('a:on b:archived c:on x:on', 'archive and back: only the copy archived with it is restored');

rollback;
\o
\echo 'restore_dish_copies: all checks passed'
