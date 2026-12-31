-- Checks of 0056_late_payment_start.sql (docs/plans/review-high-fixes.md, slice 5) on the throwaway local Postgres of
-- scripts/test-migrations.sh. One transaction, rolled back at the end. now() is the transaction's start throughout, so
-- the checks hold on any day and at any hour. Users and orders are made up.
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

-- The first day on or after p_day that is (or is not) a weekend.
create function t.next_day(p_day date, p_weekend boolean)
returns date
language sql
as $$
  select g.d::date from generate_series(p_day::timestamp, p_day::timestamp + interval '7 days', interval '1 day') g(d)
  where (extract(isodow from g.d) in (6, 7)) = p_weekend order by g.d limit 1;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000056a1', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000056a2', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000056a3', 'admin@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000056a1', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000056a2', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000056a3', 'Cook', 'admin');
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-0000000056f1', 't-late', 'BALANCE');
insert into public.program_variants (id, program_id, kcal, price_per_day)
values ('00000000-0000-0000-0000-0000000056f2', '00000000-0000-0000-0000-0000000056f1', 1800, 255000);

select (now() at time zone 'Asia/Tashkent')::date as today \gset

create function t.order(p_status text, p_start date, p_days int, p_weekdays boolean)
returns uuid
language sql
as $$
  insert into public.orders (status, variant_id, program_name, kcal, days, weekdays_only, start_date, price_per_day, total,
    customer_name, phone, address, delivery_window)
  values (p_status, '00000000-0000-0000-0000-0000000056f2', 'BALANCE', 1800, p_days, p_weekdays, p_start, 255000,
    255000 * p_days, 'Test Late', '+998900000056', 'Test street 56', '07:00–09:00')
  returning id;
$$;

grant execute on all functions in schema t to anon, authenticated;

select t.order('confirmed', :'today'::date - 3, 7, false) as late \gset
select t.order('confirmed', :'today'::date - 3, 5, true) as late_weekdays \gset
select t.order('confirmed', :'today'::date - 3, 7, false) as late_paused \gset
select t.order('confirmed', :'today'::date - 1, 7, false) as day_before \gset
select t.order('confirmed', :'today'::date, 7, false) as on_time \gset
select t.order('confirmed', :'today'::date + 1, 7, false) as tomorrow \gset
select t.order('confirmed', :'today'::date + 4, 7, false) as ahead \gset
select t.order('new', :'today'::date - 3, 7, false) as request \gset
select t.order('paid', :'today'::date - 3, 7, false) as running \gset
-- One pause that has begun and reaches past today, and one later: neither blocks the payment.
insert into public.order_pauses (order_id, from_date, to_date, source) values
  (:'late_paused', :'today'::date - 1, :'today'::date + 1, 'customer'),
  (:'late_paused', :'today'::date + 4, :'today'::date + 5, 'staff');

-- ---------- 1. who may call it ----------
set role anon;
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'cash', :'today'), 'permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a3', false);
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'cash', :'today'), 'not_allowed');
select set_config('request.jwt.claim.sub', '', false);
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'cash', :'today'), 'not_allowed');

-- ---------- 2. the plain status update, as the back office sends it ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a1', false);
select t.expect_error(format('update public.orders set status = ''paid'', payment_method = ''cash'' where id = %L', :'late'), 'start_date_passed');
select t.expect_error(format('update public.orders set status = ''paid'', payment_method = ''cash'' where id = %L', :'day_before'), 'start_date_passed');
-- A wrong step and a missing method keep their own names.
select t.expect_error(format('update public.orders set status = ''paid'', payment_method = ''cash'' where id = %L', :'request'), 'invalid_transition');
select t.expect_error(format('update public.orders set status = ''paid'' where id = %L', :'late'), 'payment_method_required');
-- The start date itself is not the clients' to write.
select t.expect_error(format('update public.orders set start_date = %L where id = %L', :'today', :'late'), 'permission denied');
-- Today and tomorrow pass at any hour, and nothing else about an order is held back by a passed start.
update public.orders set status = 'paid', payment_method = 'card' where id in (:'on_time', :'tomorrow');
update public.orders set staff_note = 'note' where id in (:'late', :'running');
update public.orders set status = 'active' where id = :'running';
select t.check((select status = 'paid' and start_date = :'today'::date from public.orders where id = :'on_time'), 'starts today: paid, start kept');
select t.check((select status = 'paid' and start_date = :'today'::date + 1 from public.orders where id = :'tomorrow'), 'starts tomorrow: paid, start kept');
select t.check((select status = 'active' and start_date = :'today'::date - 3 from public.orders where id = :'running'), 'a running order moves on as before');

-- ---------- 3. staff_mark_order_paid: what it refuses ----------
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L)', :'late', 'cash'), 'start_date_passed');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'cash', :'today'::date - 3), 'start_date_passed');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'cash', :'today'::date - 1), 'invalid_date');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'cash', :'today'::date + 61), 'invalid_date');
select t.expect_error(format('select public.staff_mark_order_paid(%L, null, %L)', :'late', :'today'), 'payment_method_required');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late', 'gold', :'today'), 'payment_method_required');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late_weekdays', 'cash', t.next_day(:'today', true)), 'invalid_date');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'late_paused', 'cash', :'today'), 'start_date_paused');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'ahead', 'cash', :'today'), 'start_date_not_passed');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'request', 'cash', :'today'), 'invalid_transition');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', :'on_time', 'cash', :'today'::date + 2), 'invalid_transition');
select t.expect_error(format('select public.staff_mark_order_paid(%L, %L, %L)', '00000000-0000-0000-0000-000000005600', 'cash', :'today'), 'not_found');
select t.check(
  (select bool_and(status = 'confirmed' and payment_method is null and start_date = :'today'::date - 3)
   from public.orders where id in (:'late', :'late_weekdays', :'late_paused')),
  'a refusal changes nothing'
);

-- ---------- 4. what it does ----------
select public.staff_mark_order_paid(:'late', 'cash', :'today') as late_answer \gset
select t.check(
  :'late_answer'::jsonb = jsonb_build_object('start_date', :'today'::date, 'end_date', :'today'::date + 6),
  'the first and the last day'
);
select t.check(
  (select status = 'paid' and payment_method = 'cash' and start_date = :'today'::date and paid_at is not null
          and days = 7 and total = 1785000 from public.orders where id = :'late'),
  'paid, moved, the days and the price kept'
);
select t.check(
  (select count(*) = 1 from public.order_events where order_id = :'late' and kind = 'status' and from_status = 'confirmed'
     and to_status = 'paid' and actor_name = 'Manager' and detail = '{"payment_method": "cash"}'),
  'the history has the status move'
);
select t.check(
  (select count(*) = 1 from public.order_events where order_id = :'late' and kind = 'edited' and actor_name = 'Manager'
     and detail = jsonb_build_object('start_date', jsonb_build_object('from', :'today'::date - 3, 'to', :'today'::date))),
  'the history has the old and the new start date'
);
-- The kitchen counts from the new start: day 1 of 7 on it, nothing the day before, day 7 on the last.
select t.check(
  (select k.day_index = 1 from public.kitchen_orders_v2(:'today') k join public.orders o using (number) where o.id = :'late'),
  'day 1 on the new start'
);
select t.check(
  not exists (select 1 from public.kitchen_orders_v2(:'today'::date - 1) k join public.orders o using (number) where o.id = :'late'),
  'nothing before the new start'
);
select t.check(
  (select k.day_index = 7 from public.kitchen_orders_v2(:'today'::date + 6) k join public.orders o using (number) where o.id = :'late'),
  'day 7 on the last day'
);

-- Weekdays only: five weekdays from a weekday, the last one a week later at most.
select t.next_day(:'today', false) as weekday \gset
select public.staff_mark_order_paid(:'late_weekdays', 'transfer', :'weekday') as weekdays_answer \gset
select t.check(
  (:'weekdays_answer'::jsonb ->> 'end_date')::date = :'weekday'::date + case when extract(isodow from :'weekday'::date) = 1 then 4 else 6 end,
  'weekdays only: five weekdays'
);

-- Pauses: the first day after the pause that has begun; the later pause still moves the end by its two days.
select public.staff_mark_order_paid(:'late_paused', 'card', :'today'::date + 2) as paused_answer \gset
select t.check(
  :'paused_answer'::jsonb = jsonb_build_object('start_date', :'today'::date + 2, 'end_date', :'today'::date + 2 + 6 + 2),
  'pauses are kept: the later one moves the end'
);
select t.check((select count(*) = 2 from public.order_pauses where order_id = :'late_paused' and cancelled_at is null), 'both pauses stay');

-- No date, or its own date, while the start is still ahead: an ordinary payment. An owner may too.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a2', false);
select public.staff_mark_order_paid(:'ahead', 'cash', :'today'::date + 4);
select t.check((select status = 'paid' and start_date = :'today'::date + 4 from public.orders where id = :'ahead'), 'ahead: paid, start kept');
select t.check(
  not exists (select 1 from public.order_events where order_id = :'ahead' and kind = 'edited'),
  'ahead: no edit in the history'
);
reset role;

rollback;
\o
\echo late payment start checks passed
