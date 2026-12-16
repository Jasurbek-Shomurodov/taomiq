-- Checks of orders of any length with length discounts (0053_any_length_orders.sql; docs/plans/any-length-orders.md)
-- on the throwaway local Postgres of scripts/test-migrations.sh, after every migration. One transaction, rolled back at
-- the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP). Programs, levels and people are
-- made up. The checks print nothing; only the last line says they passed.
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

-- The price per day (with the best promotion) of the BALANCE 1800 level for a number of days.
create function t.price(p_days int)
returns int
language sql
as $$
  select q.price_per_day from private.order_quote('00000000-0000-0000-0000-00000000f002', p_days) q
$$;

-- The same without the promotion.
create function t.regular(p_days int)
returns int
language sql
as $$
  select q.regular_price_per_day from private.order_quote('00000000-0000-0000-0000-00000000f002', p_days) q
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

-- ---------- data ----------
select (now() at time zone 'Asia/Tashkent')::date as today \gset

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'manager@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000f1', 'Manager', 'manager');

-- The owner's screenshot: BALANCE 1800 kcal at 180 000 a day on "Programs and prices".
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000f001', 't-any', 'BALANCE');
insert into public.program_variants (id, program_id, kcal, price_per_day)
values ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000f001', 1800, 180000);

-- ---------- 1. the tiers ----------
select t.check(
  (select array_agg(array[d.days, d.markup_pct::int, d.is_trial::int] order by d.days) from public.durations d)
    = array[[2, 0, 1], [7, -5, 0], [14, -10, 0], [30, -10, 0]],
  'the tiers: trial 0 %, from 7 days −5 %, from 14 and 30 days −10 %'
);
select t.check(private.length_tier_markup(1) = 0, '1 day: no tier, no discount');
select t.check(private.length_tier_markup(2) = 0 and private.length_tier_markup(6) = 0, '2..6 days: the trial tier');
select t.check(private.length_tier_markup(7) = -5 and private.length_tier_markup(13) = -5, '7..13 days: −5 %');
select t.check(private.length_tier_markup(14) = -10 and private.length_tier_markup(29) = -10, '14..29 days: −10 %');
select t.check(private.length_tier_markup(30) = -10 and private.length_tier_markup(60) = -10, '30+ days: −10 %');

-- ---------- 2. the price of any length ----------
-- 180 000 is the level's price on "Programs and prices" and the price of an order shorter than a week.
select t.check(t.price(1) = 180000, '1 day: 180 000');
select t.check(t.price(6) = 180000, '6 days: 180 000');
-- 180 000 × 0.95 = 171 000; × 0.90 = 162 000.
select t.check(t.price(7) = 171000 and t.price(13) = 171000, '7 and 13 days: 171 000');
select t.check(t.price(14) = 162000 and t.price(45) = 162000, '14 and 45 days: 162 000');
select t.check(t.regular(13) = 171000, 'the regular price already has the length discount');
-- Rounding to 1 000, half up: 255 000 × 0.95 = 242 250 → 242 000.
update public.program_variants set price_per_day = 255000 where id = '00000000-0000-0000-0000-00000000f002';
select t.check(t.price(7) = 242000, '255 000 × 0.95 = 242 250 → 242 000');
update public.program_variants set price_per_day = 180000 where id = '00000000-0000-0000-0000-00000000f002';

-- Outside 1..60: refused.
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000f002'', 0)', 'invalid_days');
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000f002'', 61)', 'invalid_days');
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000f002'', -3)', 'invalid_days');
select t.expect_error('select * from private.order_quote(''00000000-0000-0000-0000-00000000f002'', null)', 'invalid_days');
select t.expect_error('select * from private.order_plan_price(''00000000-0000-0000-0000-00000000f002'', 61)', 'invalid_days');
select t.check(
  (select r.price_per_day = 171000 from private.order_plan_price('00000000-0000-0000-0000-00000000f002', 10) r),
  'order_plan_price takes any length too'
);

-- ---------- 3. promotions still cover exact lengths ----------
insert into public.promotions (name, name_ru, name_en, percent_off, durations) values
  ('Sinov kunlari chegirmasi', 'Скидка на пробные дни', 'Trial days deal', 10, '{2}');
select t.check(t.price(2) = 162000, 'the trial promotion: 180 000 × 0.90 = 162 000 for 2 days');
select t.check(t.price(3) = 180000 and t.price(1) = 180000, 'not for 1 or 3 days');
select t.check(t.price(7) = 171000, 'not for a week');
-- A promotion for every length stacks on the length discount: 180 000 × 0.95 × 0.80 = 136 800 → 137 000.
insert into public.promotions (name, name_ru, name_en, percent_off) values ('Hammasi', 'Все', 'All', 20);
select t.check(t.price(9) = 137000, 'a promotion for every length covers 9 days, after the length discount');
select t.check(
  (select q.regular_price_per_day = 171000 and q.discount_pct = 20 and q.promotion_name = 'Hammasi'
   from private.order_quote('00000000-0000-0000-0000-00000000f002', 9) q),
  'the quote names it'
);
delete from public.promotions;

-- ---------- 4. orders of any length ----------
select o.order_number as site_order
from public.submit_order(
  '00000000-0000-0000-0000-00000000f002', 13, false, :'today'::date + 3, 'Test Customer', '+998901113301',
  'Tashkent, Test street 1', '07:00–09:00', '', '', 'uz', '{}'::jsonb, 'test-ip'
) o \gset
select t.check(
  (select o.days = 13 and o.price_per_day = 171000 and o.total = 2223000 and o.regular_price_per_day = 171000
          and o.discount_pct = 0
   from public.orders o where o.number = :site_order),
  'a 13-day site order: 171 000 a day, 2 223 000 in all'
);
select t.expect_error(
  $q$select * from public.submit_order('00000000-0000-0000-0000-00000000f002', 61, false, (now() at time zone 'Asia/Tashkent')::date + 3, 'Test Customer', '+998901113302', 'Tashkent, Test street 1', '07:00–09:00', '', '', 'uz', '{}'::jsonb, 'test-ip')$q$,
  'invalid_days'
);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select (public.staff_create_order(
  '00000000-0000-0000-0000-00000000f002', 1, false, :'today'::date, 'Phone Customer', '+998901113303',
  'Tashkent, Test street 2', '07:00–09:00', '', '', '', 'ru'
) ->> 'number')::bigint as staff_order \gset
select t.expect_error(
  $q$select public.staff_create_order('00000000-0000-0000-0000-00000000f002', 0, false, (now() at time zone 'Asia/Tashkent')::date, 'Phone Customer', '+998901113304', 'Tashkent, Test street 2', '07:00–09:00', '', '', '', 'ru')$q$,
  'invalid_days'
);
reset role;
select t.check(
  (select o.days = 1 and o.price_per_day = 180000 and o.total = 180000
   from public.orders o where o.number = :staff_order),
  'a 1-day staff order: 180 000'
);

-- ---------- 5. the markup's range ----------
select t.expect_error('update public.durations set markup_pct = -91 where days = 7', 'durations_markup_pct_range');
select t.expect_error('update public.durations set markup_pct = 101 where days = 7', 'durations_markup_pct_range');
update public.durations set markup_pct = -90 where days = 30;
select t.check(t.price(30) = 18000, 'a 90 % length discount is the most: 18 000');

-- ---------- 6. the migration's price change is logged ----------
select t.check(
  (select count(*) >= 1 from public.audit_log a where a.area = 'catalog' and a.action = 'changed' and a.subject = 'durations:7'),
  'the 7-day tier change is in the audit log'
);

rollback;
\o
\echo any-length orders checks passed
