-- Checks of length discounts as editable ranges (0054_length_discount_ranges.sql; docs/plans/any-length-orders.md,
-- slice 3) on the throwaway local Postgres of scripts/test-migrations.sh, after every migration. One transaction,
-- rolled back at the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP). Programs, levels
-- and people are made up. The checks print nothing; only the last line says they passed.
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

-- The rows as one comparable value: {{days, max_days (0 for none), markup, trial}, ...}.
create function t.rows()
returns int[]
language sql
as $$
  select array_agg(array[d.days, coalesce(d.max_days, 0), d.markup_pct::int, d.is_trial::int] order by d.days)
  from public.durations d
$$;

-- The price per day of the made-up 180 000 level for a number of days (no promotion exists here).
create function t.price(p_days int)
returns int
language sql
as $$
  select q.price_per_day from private.order_quote('00000000-0000-0000-0000-0000000054b2', p_days) q
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

-- ---------- data ----------
select (now() at time zone 'Asia/Tashkent')::date as today \gset

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000054a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000054a2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000054a3', 'kitchen@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000054a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000054a2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000054a3', 'Kitchen', 'admin');

insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000054b1', 't-ranges', 'BALANCE');
insert into public.program_variants (id, program_id, kcal, price_per_day)
values ('00000000-0000-0000-0000-0000000054b2', '00000000-0000-0000-0000-0000000054b1', 1800, 180000);
delete from public.promotions;

-- ---------- 1. the migration's ranges keep every price ----------
select t.check(
  t.rows() = array[[2, 6, 0, 1], [7, 13, -5, 0], [14, 29, -10, 0], [30, 0, -10, 0]],
  'the ranges: 2–6 (trial), 7–13 −5 %, 14–29 −10 %, 30+ −10 %'
);
-- The 0053 rule (the row with the greatest days not above the length) gives the same markup for every length.
select t.check(
  (select bool_and(
     private.length_tier_markup(n) = coalesce(
       (select d.markup_pct from public.durations d where d.days <= n order by d.days desc limit 1), 0)
   ) from generate_series(1, 60) n),
  'every length 1..60 keeps its 0053 markup'
);

-- ---------- 2. the table's own rules ----------
select t.expect_error('insert into public.durations (days, max_days) values (5, 8)', 'durations_no_overlap');
select t.expect_error('insert into public.durations (days, max_days) values (1, 2)', 'durations_no_overlap');
select t.expect_error('insert into public.durations (days) values (40)', 'durations_no_overlap');
select t.expect_error('update public.durations set max_days = 7 where days = 2', 'durations_no_overlap');
select t.expect_error('update public.durations set max_days = 61 where days = 30', 'durations_max_days_range');
select t.expect_error('update public.durations set max_days = 1 where days = 2', 'durations_max_days_range');
select t.expect_error('insert into public.durations (days, max_days) values (61, null)', 'durations_days_range');
select t.expect_error('insert into public.durations (days, max_days) values (0, 1)', 'durations_days');
-- A gap is fine: 1 day alone.
insert into public.durations (days, max_days) values (1, 1);
delete from public.durations where days = 1;

-- ---------- 3. the owner saves ranges with a gap ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a1', false);
select public.save_length_discounts($j$[
  {"days": 1, "max_days": 3, "discount": 10, "is_trial": false},
  {"days": 5, "max_days": 7, "discount": 5},
  {"days": 14, "max_days": null, "discount": 12.5, "is_trial": true}
]$j$::jsonb);
reset role;
select t.check(
  (select array_agg(array[d.days, coalesce(d.max_days, 0), (d.markup_pct * 10)::int, d.is_trial::int] order by d.days)
   from public.durations d) = array[[1, 3, -100, 0], [5, 7, -50, 0], [14, 0, -125, 1]],
  'the saved list replaced the table: 1–3 −10 %, 5–7 −5 %, 14+ −12.5 % (trial)'
);
select t.check(private.length_tier_markup(1) = -10 and private.length_tier_markup(3) = -10, '1..3 days: −10 %');
select t.check(private.length_tier_markup(4) = 0, 'a gap (4 days): no discount');
select t.check(private.length_tier_markup(5) = -5 and private.length_tier_markup(7) = -5, '5..7 days: −5 %');
select t.check(private.length_tier_markup(8) = 0 and private.length_tier_markup(13) = 0, 'a gap (8..13 days): no discount');
select t.check(private.length_tier_markup(14) = -12.5 and private.length_tier_markup(60) = -12.5, '14+ days: −12.5 %');
-- 180 000 × 0.90 = 162 000; × 0.95 = 171 000; × 0.875 = 157 500 → 158 000 (half up).
select t.check(t.price(2) = 162000 and t.price(4) = 180000 and t.price(6) = 171000, 'priced by the range that holds it');
select t.check(t.price(10) = 180000 and t.price(20) = 158000, 'the gap is full price; 14+ is 157 500 → 158 000');

-- An order inside a custom range is charged that range's price.
select o.order_number as site_order
from public.submit_order(
  '00000000-0000-0000-0000-0000000054b2', 3, false, :'today'::date + 3, 'Test Customer', '+998901115401',
  'Tashkent, Test street 1', '07:00–09:00', '', '', 'uz', '{}'::jsonb, 'test-ip'
) o \gset
select t.check(
  (select o.days = 3 and o.price_per_day = 162000 and o.total = 486000 from public.orders o where o.number = :site_order),
  'a 3-day site order in the 1–3 range: 162 000 a day, 486 000 in all'
);

-- ---------- 4. refused lists, and nothing changes ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a1', false);
select t.expect_error($q$select public.save_length_discounts('[{"days": 1, "max_days": 3, "discount": 10}, {"days": 3, "max_days": 7, "discount": 5}]')$q$, 'length_ranges_overlap');
select t.expect_error($q$select public.save_length_discounts('[{"days": 7, "max_days": null, "discount": 5}, {"days": 30, "max_days": null, "discount": 10}]')$q$, 'length_ranges_overlap');
select t.expect_error($q$select public.save_length_discounts('[{"days": 7, "discount": 5}, {"days": 7, "max_days": 7, "discount": 10}]')$q$, 'length_ranges_overlap');
select t.expect_error($q$select public.save_length_discounts('[{"days": 8, "max_days": 7, "discount": 5}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": 0, "max_days": 7, "discount": 5}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": 7, "max_days": 61, "discount": 5}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": 7.5, "max_days": 9, "discount": 5}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": 7, "max_days": 9, "discount": 91}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": 7, "max_days": 9, "discount": -1}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": "7", "max_days": 9, "discount": 5}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[{"days": 1, "max_days": 1, "discount": 5, "is_trial": true}, {"days": 2, "max_days": 2, "discount": 5, "is_trial": true}]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('[]')$q$, 'bad_length_ranges');
select t.expect_error($q$select public.save_length_discounts('{"days": 7}')$q$, 'bad_length_ranges');
select t.expect_error(
  format('select public.save_length_discounts(%L)', (
    select jsonb_agg(jsonb_build_object('days', n, 'max_days', n, 'discount', 1)) from generate_series(1, 13) n
  )),
  'bad_length_ranges'
);
reset role;
select t.check(
  (select array_agg(array[d.days, coalesce(d.max_days, 0)] order by d.days) from public.durations d)
    = array[[1, 3], [5, 7], [14, 0]],
  'a refused list changes nothing'
);

-- ---------- 5. who may save ----------
-- A manager: yes. The list moves a range's end into what was another range (deleted first) and adds one before it.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a2', false);
select public.save_length_discounts($j$[
  {"days": 5, "max_days": 13, "discount": 5},
  {"days": 1, "max_days": 4, "discount": 0},
  {"days": 14, "max_days": null, "discount": 10, "is_trial": true}
]$j$::jsonb);
-- Only through the function: the table's write policy stays the owner's, so a direct write changes nothing (an update
-- or a delete finds no row it may touch, an insert is refused).
update public.durations set markup_pct = 50 where days = 5;
delete from public.durations where days = 14;
select t.expect_error('insert into public.durations (days, max_days, markup_pct) values (40, 40, -90)', 'row-level security');
reset role;
select t.check(
  t.rows() = array[[1, 4, 0, 0], [5, 13, -5, 0], [14, 0, -10, 1]],
  'the manager''s list is saved: 1–4 no discount, 5–13 −5 %, 14+ −10 %; the direct writes changed nothing'
);

-- Kitchen staff (admin): no.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a3', false);
select t.expect_error($q$select public.save_length_discounts('[{"days": 1, "max_days": 60, "discount": 90}]')$q$, 'not_allowed');
select t.expect_error('insert into public.durations (days, max_days, markup_pct) values (40, 40, -90)', 'row-level security');
update public.durations set markup_pct = -90 where days = 5;
delete from public.durations where days = 14;
reset role;
select t.check(t.rows() = array[[1, 4, 0, 0], [5, 13, -5, 0], [14, 0, -10, 1]], 'kitchen staff change nothing');

-- Not signed in: the function is not theirs, and the table is read-only.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t.expect_error($q$select public.save_length_discounts('[{"days": 1, "max_days": 60, "discount": 90}]')$q$, 'permission denied');
select t.expect_error('insert into public.durations (days, max_days, markup_pct) values (40, 40, -90)', 'row-level security');
update public.durations set markup_pct = -90 where days = 5;
select t.check((select count(*) = 3 from public.durations), 'anyone may read the ranges');
reset role;
select t.check(t.rows() = array[[1, 4, 0, 0], [5, 13, -5, 0], [14, 0, -10, 1]], 'anon changes nothing');

-- A signed-in customer (no staff row): no.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000054a4', 'customer@example.test');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a4', false);
select t.expect_error($q$select public.save_length_discounts('[{"days": 1, "max_days": 60, "discount": 90}]')$q$, 'not_allowed');
reset role;

-- ---------- 6. the audit log ----------
select t.check(
  (select count(*) >= 1 from public.audit_log a
   where a.area = 'catalog' and a.action = 'changed' and a.subject = 'durations:5'
     and a.summary -> 'changes' ? 'max_days' and (a.summary ->> 'max_days')::int = 13),
  'a range''s new end is logged with max_days'
);
select t.check(
  (select count(*) >= 1 from public.audit_log a
   where a.area = 'catalog' and a.action = 'added' and a.subject = 'durations:1' and a.summary ? 'max_days'),
  'an added range is logged with its end'
);
select t.check(
  (select count(*) >= 1 from public.audit_log a
   where a.area = 'catalog' and a.action = 'deleted' and a.subject = 'durations:2'),
  'a removed range is logged'
);
-- No end is written as 0 (the log strips JSON nulls): the owner's 14–29 → 14+, and 5–13 → open and back.
select t.check(
  (select count(*) >= 1 from public.audit_log a
   where a.action = 'changed' and a.subject = 'durations:14' and (a.summary ->> 'max_days')::int = 0
     and a.summary -> 'changes' -> 'max_days' = '{"from": 29, "to": 0}'::jsonb),
  'an open range is logged with max_days 0'
);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a1', false);
select public.save_length_discounts('[{"days": 1, "max_days": 4, "discount": 0}, {"days": 5, "max_days": null, "discount": 5}]');
reset role;
select t.check(
  (select (a.summary -> 'changes' -> 'max_days') = '{"from": 13, "to": 0}'::jsonb
   from public.audit_log a where a.action = 'changed' and a.subject = 'durations:5' order by a.id desc limit 1),
  'a range made open keeps both sides of its change: 13 → 0'
);
set role authenticated;
select public.save_length_discounts($j$[
  {"days": 1, "max_days": 4, "discount": 0},
  {"days": 5, "max_days": 13, "discount": 5},
  {"days": 14, "max_days": null, "discount": 10, "is_trial": true}
]$j$::jsonb);
reset role;
-- Saving the same list again logs nothing.
select count(*) as audit_before from public.audit_log where area = 'catalog' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000054a1', false);
select public.save_length_discounts($j$[
  {"days": 1, "max_days": 4, "discount": 0},
  {"days": 5, "max_days": 13, "discount": 5},
  {"days": 14, "max_days": null, "discount": 10, "is_trial": true}
]$j$::jsonb);
reset role;
select t.check(
  (select count(*) = :audit_before from public.audit_log where area = 'catalog'),
  'an unchanged list writes no audit row'
);

rollback;
\o
\echo length-discount ranges checks passed
