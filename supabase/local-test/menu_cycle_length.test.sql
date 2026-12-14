-- Checks of the editable menu cycle length (0049_menu_cycle_length.sql; docs/plans/menu-cycle-length.md) on the
-- throwaway local Postgres of scripts/test-migrations.sh, which runs every supabase/local-test/*.test.sql after the
-- migrations. One transaction, rolled back at the end: nothing stays. A failed check raises and stops the script
-- (ON_ERROR_STOP). People and programs are made up. The calls run as the migration role with request.jwt.claim.sub
-- set, so auth.uid() is the made-up owner (or admin), as it is for a request in Supabase. The checks print nothing;
-- only the last line says they passed. Lengths and days here are within 1..30, so the checks hold with 0049 alone and
-- after 0052 (cycles up to 60, checked in menu_cycle_sixty.test.sql); the 30-day cap is checked while it is in place.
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

-- The cycle days ration_costs() lists for a level, as "5,20".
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

-- ---------- §3 and §4: the length and the cycle day ----------
select t.check(not exists (select 1 from public.settings where key = 'cycle_days'), 'no cycle_days row is inserted');
select t.check(private.cycle_days() = 30, 'no row: 30 days');
select t.check(
  private.cycle_day(date '2026-12-01', date '2026-12-01', 10) = 1
    and private.cycle_day(date '2026-12-10', date '2026-12-01', 10) = 10
    and private.cycle_day(date '2026-12-11', date '2026-12-01', 10) = 1
    and private.cycle_day(date '2026-11-30', date '2026-12-01', 10) = 10,
  'a cycle of 10: 1..10, then 1 again; the day before the anchor is 10'
);
select t.check(
  private.cycle_day(date '2027-01-29', date '2026-12-01', 60) = 60
    and private.cycle_day(date '2027-01-30', date '2026-12-01', 60) = 1
    and private.cycle_day(date '2026-10-02', date '2026-12-01', 60) = 1,
  'a cycle of 60: day 60 on the 60th date, then 1'
);
select t.check(
  private.cycle_day(date '2026-12-31', date '2026-12-01') = 1
    and private.cycle_day(date '2026-12-30', date '2026-12-01') = 30,
  'two arguments: the stored length (30 by default)'
);

-- ---------- §2: the setting's own check ----------
select t.check(
  t.error_of($$insert into public.settings (key, value) values ('cycle_days', '0')$$) like 'bad_setting|cycle_days',
  'cycle_days 0 is refused'
);
select t.check(
  t.error_of($$insert into public.settings (key, value) values ('cycle_days', '61')$$) like 'bad_setting|cycle_days',
  'cycle_days 61 is refused'
);
select t.check(
  t.error_of($$insert into public.settings (key, value) values ('cycle_days', '10.5')$$) like 'bad_setting|cycle_days',
  'a fraction is refused'
);
select t.check(
  t.error_of($$insert into public.settings (key, value) values ('cycle_days', '"10"')$$) like 'bad_setting|cycle_days',
  'a string is refused'
);

-- ---------- the menu rows ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000049a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000049a2', 'admin@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000049a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000049a2', 'Admin', 'admin');
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000049b1', 't-cycle', 'TCYCLE');
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000049d1', 'Palov', 'Плов');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000049a1', true);
select public.add_program_level('00000000-0000-0000-0000-0000000049b1', 1600, 3, 200000) as level \gset

insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select :'level', d, s::public.meal_slot, '00000000-0000-0000-0000-0000000049d1', 300
from unnest(array[5, 20]) d, unnest(array['breakfast', 'lunch', 'dinner']) s;
select t.check(
  t.error_of(format(
    $$insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g) values (%L, 61, 'lunch', %L, 300)$$,
    :'level', '00000000-0000-0000-0000-0000000049d1'
  )) like '%menu_items_cycle_day_check%',
  'menu_items: day 61 is refused'
);
insert into public.menu_skips (variant_id, cycle_day, slot) values (:'level', 30, 'lunch');
select t.check(
  t.error_of(format($$insert into public.menu_skips (variant_id, cycle_day, slot) values (%L, 61, 'lunch')$$, :'level'))
    like '%menu_skips_cycle_day_check%',
  'menu_skips: day 61 is refused'
);

-- ---------- §5: set_menu_cycle, the owner only ----------
select t.check(not has_function_privilege('anon', 'public.set_menu_cycle(int)', 'execute'), 'anon cannot call set_menu_cycle');
select t.check(has_function_privilege('authenticated', 'public.set_menu_cycle(int)', 'execute'), 'authenticated can call it');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000049a2', true);
select t.check(t.error_of('select public.set_menu_cycle(10)') like 'not_allowed|%', 'an admin is refused');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000049a1', true);
select t.check(t.error_of('select public.set_menu_cycle(0)') like 'invalid_cycle|%', '0 days is refused');
select t.check(t.error_of('select public.set_menu_cycle(61)') like 'invalid_cycle|%', '61 days is refused');
select t.check(t.error_of('select public.set_menu_cycle(null)') like 'invalid_cycle|%', 'no length is refused');
select t.check(private.cycle_days() = 30, 'a refused call changes nothing');

-- The cap is 30 while the cycle-day checks are 1..30 (0049 without 0052).
do $$
begin
  if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'menu_items_cycle_day_check')
       like '%cycle_day <= 30%' then
    perform t.check(
      t.error_of($q$insert into public.settings (key, value) values ('cycle_days', '31')$q$) like 'bad_setting|cycle_days',
      'cycle_days 31 is refused before 0052'
    );
    perform t.check(t.error_of('select public.set_menu_cycle(31)') like 'invalid_cycle|%', '31 days is refused before 0052');
    perform t.check(t.error_of('select public.set_menu_cycle(30)') is null, '30 days is accepted');
    perform t.check(
      (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'menu_skips_cycle_day_check')
          like '%cycle_day <= 30%'
        and (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'cost_days_cycle_day_check')
          like '%cycle_day <= 30%',
      'the cycle-day checks stay 1..30 before 0052'
    );
  end if;
end;
$$;

-- Today is day 7 of 30: shortening to 10 keeps it day 7, and the anchor stays.
insert into public.settings (key, value) values ('cycle_anchor', to_jsonb(to_char(t.today() - 6, 'YYYY-MM-DD')))
on conflict (key) do update set value = excluded.value;
select t.check(private.cycle_day(t.today(), private.cycle_anchor()) = 7, 'today is day 7 of 30');
select coalesce(max(id), 0) as mark from public.audit_log \gset
select public.set_menu_cycle(10) as answer \gset
select t.check(private.cycle_days() = 10, 'the length is 10');
select t.check(private.cycle_day(t.today(), private.cycle_anchor()) = 7, 'today keeps day 7');
select t.check(private.cycle_anchor() = t.today() - 6, 'the anchor did not move');
select t.check(
  (:'answer'::jsonb ->> 'today_day')::int = 7 and (:'answer'::jsonb ->> 'previous_days')::int = 30
    and (:'answer'::jsonb ->> 'days')::int = 10,
  'the answer: day 7, from 30 to 10 days'
);
select t.check(
  private.cycle_day(t.today() + 3, private.cycle_anchor()) = 10 and private.cycle_day(t.today() + 4, private.cycle_anchor()) = 1,
  'tomorrow on follows the new length'
);
select t.check(
  (select count(*) from public.audit_log a where a.id > :mark and a.subject = 'settings:cycle_days' and a.action = 'added'
     and a.actor = '00000000-0000-0000-0000-0000000049a1') = 1
    and not exists (select 1 from public.audit_log a where a.id > :mark and a.subject = 'settings:cycle_anchor'),
  'the audit log has the new length by the owner, and no anchor change'
);

-- The same length again changes nothing.
select public.set_menu_cycle(10) as answer \gset
select t.check(
  (select count(*) from public.audit_log a where a.id > :mark and a.subject like 'settings:cycle_%') = 1,
  'the same length writes nothing'
);

-- ---------- shortening hides the days past the length; lengthening brings them back ----------
select t.check(t.cost_days(:'level') = '5', 'ration_costs: only day 5 at 10 days');
select t.check(
  (select (l ->> 'days_not_full')::int from jsonb_array_elements(public.ration_costs() -> 'levels') l
   where l ->> 'variant_id' = :'level') = 9,
  'ration_costs: 9 of the 10 days are not full'
);
select t.check(t.error_of('select public.ration_costs(20)') like 'bad_request|%', 'ration_costs(20): past the cycle');
select t.check(t.error_of('select public.ration_costs(10)') is null, 'ration_costs(10): the last day');
select t.check(
  (select count(*) from public.telegram_menu_costs(20)) = 0 and (select count(*) from public.telegram_menu_costs(5)) > 0,
  'telegram_menu_costs: day 20 is out, day 5 is in'
);
select t.check(
  (select max(private.cycle_day(t.today() + n, private.cycle_anchor())) from generate_series(0, 70) n) = 10,
  'no date maps to a day past 10 (the kitchen cooks days 1..10)'
);
select t.check(
  (select count(*) from public.menu_items where variant_id = :'level') = 6
    and exists (select 1 from public.menu_skips where variant_id = :'level' and cycle_day = 30),
  'nothing is deleted: the rows of day 20 and the skip of day 30 stay'
);

-- Today is day 14 of 30: shortening to 10 makes today day 1.
select public.set_menu_cycle(30);
select t.check(private.cycle_day(t.today(), private.cycle_anchor()) = 7, 'back to 30: today is still day 7');
select t.check(t.cost_days(:'level') = '5,20', 'lengthened to 30: day 20 is back');
update public.settings set value = to_jsonb(to_char(t.today() - 13, 'YYYY-MM-DD')) where key = 'cycle_anchor';
select public.set_menu_cycle(10) as answer \gset
select t.check(private.cycle_day(t.today(), private.cycle_anchor()) = 1, 'today was day 14: it becomes day 1');
select t.check(private.cycle_anchor() = t.today(), 'the anchor is today');
select t.check(
  (:'answer'::jsonb ->> 'today_day')::int = 1 and (:'answer'::jsonb ->> 'previous_today_day')::int = 14,
  'the answer says day 14 became day 1'
);
select t.check(
  exists (select 1 from public.audit_log a where a.subject = 'settings:cycle_anchor' and a.action = 'changed'),
  'the anchor change is in the audit log'
);

select public.set_menu_cycle(25);
select t.check(t.cost_days(:'level') = '5,20', 'lengthened to 25: day 20 is back');
select t.check(t.error_of('select public.ration_costs(25)') is null, 'ration_costs(25) at 25 days');

-- A direct write of another length by the owner's form path passes the check too.
update public.settings set value = '12' where key = 'cycle_days';
select t.check(private.cycle_days() = 12, 'a stored 12 reads as 12');

rollback;
\o
\echo menu cycle length checks passed
