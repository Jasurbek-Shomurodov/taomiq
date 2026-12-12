-- Checks of the trial deal (0041_trial_deal.sql) on the throwaway local Postgres of scripts/test-migrations.sh, which
-- runs every supabase/local-test/*.test.sql after the migrations. One transaction, rolled back at the end: nothing
-- stays. A failed check raises and stops the script (ON_ERROR_STOP). The program and level are made up. The checks
-- print nothing; only the last line says they passed.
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

-- The price per day of the made-up level for a number of days.
create function t.price(p_days int)
returns int
language sql
as $$
  select r.price_per_day from private.order_plan_price('00000000-0000-0000-0000-00000000d002', p_days) r
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

-- ---------- data ----------
select (now() at time zone 'Asia/Tashkent')::date as today \gset

insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000d001', 't-deal', 'BALANCE');
insert into public.program_variants (id, program_id, kcal, price_per_day)
values ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000d001', 1800, 255000);

-- The durations as on production (0001): 2 days (trial, +10 %), 7 (+10 %), 14 (+5 %), 30 (0 %).
select t.check(
  (select array_agg(array[d.days, d.markup_pct::int, d.is_trial::int] order by d.days) from public.durations d)
    = array[[2, 10, 1], [7, 10, 0], [14, 5, 0], [30, 0, 0]],
  'the durations are the seeded ones'
);

-- ---------- 1. the row: there, and off ----------
select t.check(
  (select value from public.settings where key = 'trial_deal')
    = '{"enabled": false, "percent_off": 20, "ends_on": null}'::jsonb,
  'trial_deal is inserted switched off'
);

-- ---------- 2. deal off: the 0018 prices ----------
-- 255 000 × 1.10 = 280 500 → 281 000 (half up); 255 000 × 1.05 = 267 750 → 268 000; 30 days: 255 000.
select t.check(t.price(2) = 281000, 'off: the trial costs 281 000 a day');
select t.check(t.price(7) = 281000, 'off: a week costs 281 000 a day');
select t.check(t.price(14) = 268000, 'off: 14 days cost 268 000 a day');
select t.check(t.price(30) = 255000, 'off: 30 days cost 255 000 a day');
select t.check(private.trial_deal_pct(true) = 0, 'off: no percent for the trial');

-- Switched off with a percent and a future end date: still no deal.
update public.settings set value = jsonb_build_object('enabled', false, 'percent_off', 50, 'ends_on', (:'today'::date + 5)::text)
where key = 'trial_deal';
select t.check(t.price(2) = 281000, 'off with a percent: the regular trial price');

-- ---------- 3. deal on, 20 % ----------
-- 255 000 × 1.10 × 0.80 = 224 400 → 224 000. Only the trial changes.
update public.settings set value = '{"enabled": true, "percent_off": 20, "ends_on": null}' where key = 'trial_deal';
select t.check(private.trial_deal_pct(true) = 20, 'on: 20 % for the trial');
select t.check(private.trial_deal_pct(false) = 0, 'on: nothing for other durations');
select t.check(private.trial_deal_pct(null) = 0, 'on: nothing for an unknown duration kind');
select t.check(t.price(2) = 224000, 'on: the trial costs 224 000 a day');
select t.check(t.price(7) = 281000, 'on: a week still costs 281 000 a day');
select t.check(t.price(14) = 268000, 'on: 14 days still cost 268 000 a day');
select t.check(t.price(30) = 255000, 'on: 30 days still cost 255 000 a day');

-- Half up at the thousand: 245 000 × 1.10 × 0.85 = 229 075 → 229 000; 250 000 × 1.10 × 0.90 = 247 500 → 248 000.
update public.program_variants set price_per_day = 245000 where id = '00000000-0000-0000-0000-00000000d002';
update public.settings set value = '{"enabled": true, "percent_off": 15, "ends_on": null}' where key = 'trial_deal';
select t.check(t.price(2) = 229000, '15 %: 229 075 rounds to 229 000');
update public.program_variants set price_per_day = 250000 where id = '00000000-0000-0000-0000-00000000d002';
update public.settings set value = '{"enabled": true, "percent_off": 10, "ends_on": null}' where key = 'trial_deal';
select t.check(t.price(2) = 248000, '10 %: 247 500 rounds half up to 248 000');
update public.program_variants set price_per_day = 255000 where id = '00000000-0000-0000-0000-00000000d002';

-- ---------- 4. the end date (Tashkent day, inclusive) ----------
update public.settings set value = jsonb_build_object('enabled', true, 'percent_off', 20, 'ends_on', :'today'::text)
where key = 'trial_deal';
select t.check(t.price(2) = 224000, 'ends today: still on');
update public.settings set value = jsonb_build_object('enabled', true, 'percent_off', 20, 'ends_on', (:'today'::date + 30)::text)
where key = 'trial_deal';
select t.check(t.price(2) = 224000, 'ends later: on');
update public.settings set value = jsonb_build_object('enabled', true, 'percent_off', 20, 'ends_on', (:'today'::date - 1)::text)
where key = 'trial_deal';
select t.check(private.trial_deal_pct(true) = 0, 'ended yesterday: no percent');
select t.check(t.price(2) = 281000, 'ended yesterday: the regular trial price');

-- ---------- 5. the plan errors are unchanged ----------
select t.expect_error('select * from private.order_plan_price(''00000000-0000-0000-0000-00000000d002'', 3)', 'invalid_days');
select t.expect_error(
  'select * from private.order_plan_price(''00000000-0000-0000-0000-00000000dfff'', 2)', 'invalid_variant'
);

-- ---------- 6. invalid values are refused (bad_setting, 23514) ----------
select t.expect_error($q$update public.settings set value = '"on"' where key = 'trial_deal'$q$, 'bad_setting');
select t.expect_error($q$update public.settings set value = '[true, 20, null]' where key = 'trial_deal'$q$, 'bad_setting');
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 20}' where key = 'trial_deal'$q$, 'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 20, "ends_on": null, "x": 1}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": "yes", "percent_off": 20, "ends_on": null}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 4, "ends_on": null}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 91, "ends_on": null}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 20.5, "ends_on": null}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": -20, "ends_on": null}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": "20", "ends_on": null}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 20, "ends_on": "2026-02-30"}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 20, "ends_on": "31.12.2026"}' where key = 'trial_deal'$q$,
  'bad_setting'
);
select t.expect_error(
  $q$update public.settings set value = '{"enabled": true, "percent_off": 20, "ends_on": 20261231}' where key = 'trial_deal'$q$,
  'bad_setting'
);
-- A fresh row is checked too (the owner's upsert after a delete).
delete from public.settings where key = 'trial_deal';
select t.check(private.trial_deal_pct(true) = 0, 'no row: no percent');
select t.check(t.price(2) = 281000, 'no row: the regular trial price');
select t.expect_error(
  $q$insert into public.settings (key, value) values ('trial_deal', '{"enabled": true, "percent_off": 95, "ends_on": null}')$q$,
  'bad_setting'
);
-- The edges are accepted.
insert into public.settings (key, value) values ('trial_deal', '{"enabled": true, "percent_off": 5, "ends_on": "2028-02-29"}');
update public.settings set value = '{"enabled": true, "percent_off": 90, "ends_on": null}' where key = 'trial_deal';
-- 255 000 × 1.10 × 0.10 = 28 050 → 28 000.
select t.check(t.price(2) = 28000, '90 %: 28 000 a day');

-- Other keys are not this check's business.
update public.settings set value = '15' where key = 'order_cutoff_hour';

-- ---------- 7. who reads and writes it ----------
-- Public read (the site shows the deal); writes stay owner only (0003), so a visitor cannot switch it on.
set role anon;
select t.check(
  (select count(*) from public.settings where key = 'trial_deal') = 1,
  'a visitor can read trial_deal'
);
update public.settings set value = '{"enabled": true, "percent_off": 50, "ends_on": null}' where key = 'trial_deal';
reset role;
select t.check(
  (select (value ->> 'percent_off')::int from public.settings where key = 'trial_deal') = 90,
  'a visitor cannot change trial_deal'
);

rollback;
\o
\echo trial deal checks passed
