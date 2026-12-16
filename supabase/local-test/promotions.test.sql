-- Checks of the promotions (0045_promotions.sql) on the throwaway local Postgres of scripts/test-migrations.sh, which
-- runs every supabase/local-test/*.test.sql after the migrations (from the repository's root). One transaction, rolled
-- back at the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP). Programs, levels and
-- people are made up. The checks print nothing; only the last line says they passed.
--
-- The price cases are shared with the TypeScript side: supabase/local-test/promotion_prices.json is read here (each case
-- priced by private.order_quote) and by e2e/promotions-engine.spec.ts (each case priced by pricePerDay()), so the two
-- rules give the same price per day.
\o /dev/null
\set cases `cat supabase/local-test/promotion_prices.json`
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

-- The price per day of the BALANCE level for a number of days, with the best promotion.
create function t.price(p_days int)
returns int
language sql
as $$
  select q.price_per_day from private.order_quote('00000000-0000-0000-0000-00000000e002', p_days) q
$$;

-- The same for the LIGHT level.
create function t.light(p_days int)
returns int
language sql
as $$
  select q.price_per_day from private.order_quote('00000000-0000-0000-0000-00000000e012', p_days) q
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

-- ---------- data ----------
select (now() at time zone 'Asia/Tashkent')::date as today \gset

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'customer@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager');

insert into public.programs (id, slug, name) values
  ('00000000-0000-0000-0000-00000000e001', 't-balance', 'BALANCE'),
  ('00000000-0000-0000-0000-00000000e011', 't-light', 'LIGHT');
insert into public.program_variants (id, program_id, kcal, price_per_day) values
  ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001', 1800, 255000),
  ('00000000-0000-0000-0000-00000000e012', '00000000-0000-0000-0000-00000000e011', 1200, 199000);

-- The durations as seeded by 0001: 2 days (trial, +10 %), 7 (+10 %), 14 (+5 %), 30 (0 %). 0053 turned them into
-- length discounts (0 %, −5 %, −10 %, −10 %); these checks were written for the 0001 markups and keep them, inside this
-- rolled-back transaction. 0053's own prices are checked in any_length_orders.test.sql.
update public.durations set markup_pct = case days when 2 then 10 when 7 then 10 when 14 then 5 else 0 end;
select t.check(
  (select array_agg(array[d.days, d.markup_pct::int, d.is_trial::int] order by d.days) from public.durations d)
    = array[[2, 10, 1], [7, 10, 0], [14, 5, 0], [30, 0, 0]],
  'the durations are the 0001 ones'
);

-- ---------- 1. the seed: none here (the local trial deal is off), and the migration's statement copied ----------
select t.check((select count(*) = 0 from public.promotions), 'no promotion while the trial deal is off');

-- No promotion: the 0041 prices with the deal off. 255 000 × 1.10 = 280 500 → 281 000; × 1.05 = 267 750 → 268 000.
select t.check(t.price(2) = 281000 and t.price(7) = 281000 and t.price(14) = 268000 and t.price(30) = 255000,
  'no promotion: the regular prices');
select t.check(
  (select q.regular_price_per_day = q.price_per_day and q.discount_pct = 0 and q.promotion_id is null
          and q.promotion_name is null and q.program_name = 'BALANCE' and q.kcal = 1800
   from private.order_quote('00000000-0000-0000-0000-00000000e002', 2) q),
  'no promotion: the quote says so'
);

-- Production's deal (10 %, no last day), then section 3 of 0045 word for word: the same prices as the deal gave.
update public.settings set value = '{"enabled": true, "percent_off": 10, "ends_on": null}' where key = 'trial_deal';
insert into public.promotions (name, name_ru, name_en, percent_off, starts_on, ends_on, durations)
select
  'Sinov kunlari chegirmasi',
  'Скидка на пробные дни',
  'Trial days deal',
  private.trial_deal_pct(true),
  (now() at time zone 'Asia/Tashkent')::date,
  case when jsonb_typeof(s.value -> 'ends_on') = 'string' then (s.value ->> 'ends_on')::date end,
  array(select d.days from public.durations d where d.is_trial order by d.days)
from public.settings s
where s.key = 'trial_deal'
  and private.trial_deal_pct(true) > 0
  and exists (select 1 from public.durations d where d.is_trial)
  and not exists (select 1 from public.promotions);
select t.check(
  (select count(*) = 1 from public.promotions p
   where p.percent_off = 10 and p.durations = '{2}' and p.program_ids = '{}' and p.ends_on is null
     and p.starts_on = :'today'::date and p.active and p.code is null),
  'the trial deal became one promotion: 10 %, the 2-day trial, every program, no last day'
);
-- 255 000 × 1.10 × 0.90 = 252 450 → 252 000: what 0041 charged with the deal on. Every other length unchanged.
select t.check(t.price(2) = 252000, 'carried over: the trial costs 252 000 a day, as with the deal');
select t.check(t.price(7) = 281000 and t.price(14) = 268000 and t.price(30) = 255000, 'carried over: the rest unchanged');
-- 199 000 × 1.10 × 0.90 = 197 010 → 197 000: every program.
select t.check(t.light(2) = 197000, 'carried over: LIGHT''s trial too');
select t.check(
  (select q.regular_price_per_day = 281000 and q.discount_pct = 10 and q.promotion_name = 'Sinov kunlari chegirmasi'
   from private.order_quote('00000000-0000-0000-0000-00000000e002', 2) q),
  'the quote names the promotion and the regular price'
);
-- The old wrapper gives the same price.
select t.check(
  (select r.price_per_day = 252000 and r.program_name = 'BALANCE' and r.kcal = 1800
   from private.order_plan_price('00000000-0000-0000-0000-00000000e002', 2) r),
  'order_plan_price is order_quote''s price'
);
-- Run again, it adds nothing (a promotion exists).
insert into public.promotions (name, name_ru, name_en, percent_off, durations)
select 'x', 'x', 'x', 10, '{2}' where not exists (select 1 from public.promotions);
select t.check((select count(*) = 1 from public.promotions), 'the seed never adds a second promotion');
-- The trial deal setting no longer moves any price.
update public.settings set value = '{"enabled": true, "percent_off": 50, "ends_on": null}' where key = 'trial_deal';
select t.check(t.price(2) = 252000, 'the trial_deal setting is unused');
delete from public.promotions;

-- ---------- 2. which promotion applies ----------
-- Program and length: LIGHT only, 30 days, 20 %.
insert into public.promotions (name, name_ru, name_en, percent_off, durations, program_ids) values
  ('Light oy', 'Лайт месяц', 'Light month', 20, '{30}', '{00000000-0000-0000-0000-00000000e011}');
select t.check(t.light(30) = 159000, 'LIGHT 30 days: 199 000 × 0.80 = 159 200 → 159 000');
select t.check(t.light(14) = 209000, 'LIGHT 14 days: not covered (199 000 × 1.05 = 208 950 → 209 000)');
select t.check(t.price(30) = 255000, 'BALANCE 30 days: not covered');

-- Every length and program: the best percent wins; no stacking.
insert into public.promotions (name, name_ru, name_en, percent_off, starts_on, ends_on) values
  ('Yangi yil', 'Новый год', 'New Year', 15, :'today'::date - 3, :'today'::date + 10);
select t.check(t.price(7) = 238000, 'New Year on a week: 280 500 × 0.85 = 238 425 → 238 000');
select t.check(t.light(30) = 159000, 'LIGHT 30 days: 20 % beats 15 %, not 35 %');
select t.check(
  (select q.promotion_name = 'Light oy' and q.discount_pct = 20
   from private.order_quote('00000000-0000-0000-0000-00000000e012', 30) q),
  'the winner is named'
);

-- A tie on percent: the one ending soonest wins, then the oldest.
insert into public.promotions (name, name_ru, name_en, percent_off, ends_on, created_at) values
  ('Erta', 'Рано', 'Early', 15, :'today'::date + 2, now() + interval '1 hour');
select t.check(
  (select q.promotion_name = 'Erta' from private.order_quote('00000000-0000-0000-0000-00000000e002', 7) q),
  'tie: the one that ends soonest'
);
update public.promotions set ends_on = :'today'::date + 10 where name = 'Erta';
select t.check(
  (select q.promotion_name = 'Yangi yil' from private.order_quote('00000000-0000-0000-0000-00000000e002', 7) q),
  'tie on percent and last day: the oldest'
);

-- Dates, inclusive at both ends (Tashkent days); switched off; a code (slice 2) is never applied here.
delete from public.promotions;
insert into public.promotions (name, name_ru, name_en, percent_off, starts_on, ends_on, durations) values
  ('Bugun', 'Сегодня', 'Today', 30, :'today'::date, :'today'::date, '{7}');
select t.check(t.price(7) = 196000, 'starts and ends today: on (280 500 × 0.70 = 196 350 → 196 000)');
update public.promotions set starts_on = :'today'::date + 1, ends_on = null;
select t.check(t.price(7) = 281000, 'starts tomorrow: not yet');
update public.promotions set starts_on = :'today'::date - 5, ends_on = :'today'::date - 1;
select t.check(t.price(7) = 281000, 'ended yesterday: over');
update public.promotions set ends_on = null, active = false;
select t.check(t.price(7) = 281000, 'switched off: no promotion');
update public.promotions set active = true, code = 'SALE30';
select t.check(t.price(7) = 281000, 'a code promotion is not automatic');
select t.check(
  (select q.price_per_day = 281000 from private.order_quote('00000000-0000-0000-0000-00000000e002', 7, 'SALE30') q),
  'and not applied by its code before slice 2'
);
update public.promotions set code = null;
select t.check(t.price(7) = 196000, 'back on');

-- The plan errors (since 0053 a length is any whole number 1..60, so 61 days is the one refused).
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000e002'', 61)', 'invalid_days');
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000efff'', 2)', 'invalid_variant');
select t.expect_error('select * from private.order_plan_price(''00000000-0000-0000-0000-00000000e002'', 61)', 'invalid_days');
update public.programs set active = false where id = '00000000-0000-0000-0000-00000000e011';
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000e012'', 2)', 'invalid_variant');
update public.programs set active = true where id = '00000000-0000-0000-0000-00000000e011';
delete from public.promotions;

-- ---------- 3. the same price as TypeScript (supabase/local-test/promotion_prices.json) ----------
-- One made-up level and length per case (days 41, 42, …: a one-day range of their own, so each length is its own tier,
-- and within 0053's 1..60; the 30-day range ends at 40 so they do not overlap it, 0054), and a promotion on that level's
-- program and length.
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000e021', 't-cases', 'CASES');
update public.durations set max_days = 40 where days = 30;
insert into public.durations (days, max_days, markup_pct)
select 40 + c.n, 40 + c.n, (c.item ->> 'markup')::numeric
from jsonb_array_elements(:'cases'::jsonb) with ordinality as c(item, n);
insert into public.program_variants (program_id, kcal, price_per_day)
select '00000000-0000-0000-0000-00000000e021', 1000 + c.n * 10, (c.item ->> 'base')::int
from jsonb_array_elements(:'cases'::jsonb) with ordinality as c(item, n);
insert into public.promotions (name, name_ru, name_en, percent_off, durations, program_ids)
select 'case ' || c.n, 'case ' || c.n, 'case ' || c.n, (c.item ->> 'pct')::int, array[40 + c.n::int],
       array['00000000-0000-0000-0000-00000000e021'::uuid]
from jsonb_array_elements(:'cases'::jsonb) with ordinality as c(item, n)
where (c.item ->> 'pct')::int > 0;
select t.check((select count(*) >= 8 from jsonb_array_elements(:'cases'::jsonb)), 'the cases were read');
-- psql variables do not reach inside a DO block: the cases go through a transaction-local setting.
select set_config('t.cases', :'cases', true);
do $$
declare
  v_case record;
  v_quote record;
begin
  for v_case in
    select c.n, (c.item ->> 'regular')::int as regular, (c.item ->> 'price')::int as price, (c.item ->> 'pct')::int as pct
    from jsonb_array_elements(current_setting('t.cases')::jsonb) with ordinality as c(item, n)
  loop
    select q.* into v_quote
    from public.program_variants v, private.order_quote(v.id, 40 + v_case.n::int) q
    where v.program_id = '00000000-0000-0000-0000-00000000e021' and v.kcal = 1000 + v_case.n * 10;
    if v_quote.price_per_day is distinct from v_case.price
       or v_quote.regular_price_per_day is distinct from v_case.regular
       or v_quote.discount_pct is distinct from v_case.pct then
      raise exception 'case %: expected % / % at % %%, got % / % at % %%', v_case.n, v_case.regular, v_case.price,
        v_case.pct, v_quote.regular_price_per_day, v_quote.price_per_day, v_quote.discount_pct;
    end if;
  end loop;
end;
$$ ;
delete from public.promotions;

-- ---------- 4. an order stores its promotion ----------
insert into public.promotions (id, name, name_ru, name_en, percent_off, durations) values
  ('00000000-0000-0000-0000-00000000e0f1', 'Sinov kunlari chegirmasi', 'Скидка на пробные дни', 'Trial days deal', 10, '{2}');
select o.order_number as site_order
from public.submit_order(
  '00000000-0000-0000-0000-00000000e002', 2, false, :'today'::date + 3, 'Test Customer', '+998901112233',
  'Tashkent, Test street 1', '07:00–09:00', '', '', 'ru', '{}'::jsonb, 'test-ip'
) o \gset
select t.check(
  (select o.price_per_day = 252000 and o.total = 504000 and o.regular_price_per_day = 281000 and o.discount_pct = 10
          and o.promotion_id = '00000000-0000-0000-0000-00000000e0f1' and o.promotion_name = 'Sinov kunlari chegirmasi'
   from public.orders o where o.number = :site_order),
  'a site order keeps the promotion, its percent and the regular price'
);
select o.order_number as week_order
from public.submit_order(
  '00000000-0000-0000-0000-00000000e002', 7, false, :'today'::date + 3, 'Test Customer', '+998901112244',
  'Tashkent, Test street 1', '07:00–09:00', '', '', 'en', '{}'::jsonb, 'test-ip'
) o \gset
select t.check(
  (select o.price_per_day = 281000 and o.regular_price_per_day = 281000 and o.discount_pct = 0
          and o.promotion_id is null and o.promotion_name is null
   from public.orders o where o.number = :week_order),
  'an order without a promotion stores none'
);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select (public.staff_create_order(
  '00000000-0000-0000-0000-00000000e012', 2, false, :'today'::date, 'Phone Customer', '+998901112255',
  'Tashkent, Test street 2', '07:00–09:00', '', '', '', 'uz'
) ->> 'number')::bigint as staff_order \gset
reset role;
select t.check(
  (select o.price_per_day = 197000 and o.regular_price_per_day = 219000 and o.discount_pct = 10
          and o.promotion_name = 'Sinov kunlari chegirmasi'
   from public.orders o where o.number = :staff_order),
  'a staff order gets the same promotion (LIGHT trial: 218 900 → 219 000, −10 % → 197 000)'
);
-- Editing the promotion later never changes a placed order.
update public.promotions set percent_off = 50, name = 'Boshqa' where id = '00000000-0000-0000-0000-00000000e0f1';
select t.check(
  (select o.price_per_day = 252000 and o.promotion_name = 'Sinov kunlari chegirmasi' and o.discount_pct = 10
   from public.orders o where o.number = :site_order),
  'a placed order keeps its price and the name it was placed with'
);

-- ---------- 5. checks of the table ----------
select t.expect_error($q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('A', 'Ab', 'Ab', 10)$q$, 'check');
select t.expect_error($q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('Ab', 'Ab', 'Ab', 4)$q$, 'check');
select t.expect_error($q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('Ab', 'Ab', 'Ab', 91)$q$, 'check');
select t.expect_error(
  $q$insert into public.promotions (name, name_ru, name_en, percent_off, starts_on, ends_on) values ('Ab', 'Ab', 'Ab', 10, '2027-01-07', '2027-01-06')$q$,
  'check'
);
select t.expect_error(
  $q$insert into public.promotions (name, name_ru, name_en, percent_off, durations) values ('Ab', 'Ab', 'Ab', 10, '{2,null}')$q$, 'check'
);
select t.expect_error(
  $q$insert into public.promotions (name, name_ru, name_en, percent_off, durations) values ('Ab', 'Ab', 'Ab', 10, '{0}')$q$, 'check'
);
select t.expect_error(
  $q$insert into public.promotions (name, name_ru, name_en, percent_off, code) values ('Ab', 'Ab', 'Ab', 10, 'sale')$q$, 'check'
);
select t.expect_error(
  $q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('Ab', 'Ab', repeat('x', 61), 10)$q$, 'check'
);
-- A last day equal to the first is one day.
insert into public.promotions (name, name_ru, name_en, percent_off, starts_on, ends_on)
values ('Bir kun', 'Один день', 'One day', 5, '2027-01-07', '2027-01-07');

-- ---------- 6. who reads and writes ----------
-- Public: switched-on promotions without a code. The off one and the code one stay hidden.
update public.promotions set active = true, code = null;
insert into public.promotions (name, name_ru, name_en, percent_off, active) values ('Off', 'Off', 'Off', 10, false);
insert into public.promotions (name, name_ru, name_en, percent_off, code) values ('Kod', 'Код', 'Code', 10, 'NEWYEAR');
set role anon;
select t.check((select count(*) = 2 from public.promotions), 'a visitor reads the two public promotions');
select t.expect_error($q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('Ab', 'Ab', 'Ab', 50)$q$, 'permission denied');
select t.expect_error($q$update public.promotions set percent_off = 90$q$, 'permission denied');
reset role;
select t.check((select max(percent_off) < 90 from public.promotions), 'a visitor changes nothing');

set role authenticated;
-- A customer: the public ones only, no writes.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false);
select t.check((select count(*) = 2 from public.promotions), 'a customer reads the public promotions');
select t.expect_error($q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('Ab', 'Ab', 'Ab', 50)$q$, 'row-level security');
update public.promotions set percent_off = 90;
-- A manager: every promotion (the back office's order form), no writes.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select t.check((select count(*) = 4 from public.promotions), 'a manager reads every promotion');
select t.expect_error($q$insert into public.promotions (name, name_ru, name_en, percent_off) values ('Ab', 'Ab', 'Ab', 50)$q$, 'row-level security');
update public.promotions set percent_off = 90;
-- The owner: adds, changes and switches off.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into public.promotions (name, name_ru, name_en, percent_off, durations) values ('Egasi', 'Владелец', 'Owner', 12, '{14}');
update public.promotions set active = false where name = 'Egasi';
reset role;
select t.check((select max(percent_off) < 90 from public.promotions), 'a customer and a manager change nothing');
select t.check(
  (select count(*) = 1 from public.promotions where name = 'Egasi' and not active and percent_off = 12),
  'the owner adds and switches off'
);

-- ---------- 7. the audit log ----------
select t.check(
  (select count(*) >= 1 from public.audit_log a
   where a.area = 'catalog' and a.action = 'added' and a.subject like 'promotions:%' and a.summary ->> 'name' = 'Egasi'
     and a.actor = '00000000-0000-0000-0000-0000000000a1'),
  'adding a promotion is logged with its owner'
);
select t.check(
  (select count(*) = 1 from public.audit_log a
   where a.action = 'changed' and a.subject like 'promotions:%' and a.summary ->> 'name' = 'Egasi'
     and a.summary -> 'changes' ? 'active' and not (a.summary -> 'changes' ? 'percent_off')),
  'switching it off is logged as that one change'
);
-- A save that changes nothing logs nothing.
update public.promotions set percent_off = percent_off where name = 'Egasi';
select t.check(
  (select count(*) = 1 from public.audit_log a where a.action = 'changed' and a.summary ->> 'name' = 'Egasi'),
  'an update that changes nothing is not logged'
);

rollback;
\o
\echo promotions checks passed
