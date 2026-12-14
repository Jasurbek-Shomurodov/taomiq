-- Checks of menu cycles up to 60 days (0052_menu_cycle_sixty.sql; docs/plans/menu-cycle-length.md) on the throwaway
-- local Postgres of scripts/test-migrations.sh, after every migration. One transaction, rolled back at the end: nothing
-- stays. A failed check raises and stops the script (ON_ERROR_STOP). People and programs are made up; the calls run as
-- the migration role with request.jwt.claim.sub set, so auth.uid() is the made-up owner. The checks print nothing; only
-- the last line says they passed. The rest of the cycle length is checked in menu_cycle_length.test.sql.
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

-- The cycle days ration_costs() lists for a level, as "5,45".
create function t.cost_days(p_variant uuid)
returns text
language sql
as $$
  select coalesce(string_agg(d ->> 'cycle_day', ',' order by (d ->> 'cycle_day')::int), '')
  from jsonb_array_elements(public.ration_costs() -> 'levels') l, jsonb_array_elements(l -> 'days') d
  where l ->> 'variant_id' = p_variant::text;
$$;

-- Today in Tashkent, as set_menu_cycle sees it (now() is fixed inside the transaction).
create function t.today()
returns date
language sql
as $$
  select (now() at time zone 'Asia/Tashkent')::date;
$$;

-- ---------- §1: the cycle-day checks are 1..60 ----------
select t.check(
  (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'menu_items_cycle_day_check')
      like '%cycle_day >= 1%cycle_day <= 60%'
    and (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'menu_skips_cycle_day_check')
      like '%cycle_day >= 1%cycle_day <= 60%'
    and (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'cost_days_cycle_day_check')
      like '%cycle_day >= 1%cycle_day <= 60%',
  'menu_items, menu_skips and cost_days: days 1..60'
);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000052a1', 'owner@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000052a1', 'Owner', 'owner');
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000052b1', 't-sixty', 'TSIXTY');
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000052d1', 'Palov', 'Плов');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000052a1', true);
select public.add_program_level('00000000-0000-0000-0000-0000000052b1', 1600, 3, 200000) as level \gset

insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select :'level', d, s::public.meal_slot, '00000000-0000-0000-0000-0000000052d1', 300
from unnest(array[5, 45]) d, unnest(array['breakfast', 'lunch', 'dinner']) s;
select t.check(
  t.error_of(format(
    $$insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values (%L, 61, 'lunch', %L, 300)$$,
    :'level', '00000000-0000-0000-0000-0000000052d1'
  )) like '%menu_items_cycle_day_check%',
  'menu_items: day 61 is refused'
);
insert into public.menu_skips (variant_id, cycle_day, slot) values (:'level', 60, 'lunch');
select t.check(
  t.error_of(format($$insert into public.menu_skips (variant_id, cycle_day, slot) values (%L, 61, 'lunch')$$, :'level'))
    like '%menu_skips_cycle_day_check%',
  'menu_skips: day 61 is refused'
);

-- ---------- §2: the cap is 60 ----------
select t.check(
  t.error_of($$insert into public.settings (key, value) values ('cycle_days', '61')$$) like 'bad_setting|cycle_days',
  'cycle_days 61 is refused'
);
select t.check(t.error_of('select public.set_menu_cycle(61)') like 'invalid_cycle|%', '61 days is refused');
select t.check(private.cycle_days() = 30, 'still 30 days');
select t.check(t.cost_days(:'level') = '5', 'at 30 days: day 45 is out of the cycle');

-- Today is day 7: lengthening to 60 keeps it, and day 45 joins the cycle.
insert into public.settings (key, value) values ('cycle_anchor', to_jsonb(to_char(t.today() - 6, 'YYYY-MM-DD')))
on conflict (key) do update set value = excluded.value;
select public.set_menu_cycle(60) as answer \gset
select t.check(private.cycle_days() = 60, 'the length is 60');
select t.check((:'answer'::jsonb ->> 'today_day')::int = 7, 'today keeps day 7');
select t.check(t.cost_days(:'level') = '5,45', 'at 60 days: day 45 is in');
select t.check(t.error_of('select public.ration_costs(60)') is null, 'ration_costs(60) at 60 days');
select t.check(t.error_of('select public.ration_costs(61)') like 'bad_request|%', 'ration_costs(61): past the cycle');
select t.check(
  (select max(private.cycle_day(t.today() + n, private.cycle_anchor())) from generate_series(0, 130) n) = 60,
  'the dates run through days 1..60'
);

-- A stored 45 reads as 45; back to 10, the rows of days 45 and 60 stay.
update public.settings set value = '45' where key = 'cycle_days';
select t.check(private.cycle_days() = 45, 'a stored 45 reads as 45');
select public.set_menu_cycle(10);
select t.check(
  (select count(*) from public.menu_items where variant_id = :'level') = 6
    and exists (select 1 from public.menu_skips where variant_id = :'level' and cycle_day = 60),
  'shortening deletes nothing'
);

rollback;
\o
\echo menu cycle sixty checks passed
