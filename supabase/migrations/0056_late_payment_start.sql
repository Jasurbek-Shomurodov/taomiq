-- Late payment: an order cannot be marked paid while its start date is before today (Tashkent), when it has already lost
-- days; the manager gives a new start date with the payment. Plan: docs/plans/review-high-fixes.md, slice 5.
--
-- The day counter of an order runs from orders.start_date (0009, 0028), and the kitchen cooks only for paid and active
-- orders. An order paid after its start date had therefore already lost days, and staff_edit_order refuses to move the
-- start of a paid order that has begun (schedule_locked).
--
-- ADDITIVE ONLY: two new functions and one new trigger. No table, column, row, constraint, policy, grant or existing
-- function changes; no UPDATE or DELETE of existing rows. Orders already paid, delivering, completed or cancelled are
-- not looked at: the rule applies only at the moment an order moves to paid.
--
--   1. New before-update trigger orders_check_status_start (private.check_paid_start): a move to paid needs a
--      start_date of today (Tashkent) or later, otherwise start_date_passed (23514). An order that starts today or
--      tomorrow is paid as before, whatever the hour: staff know what the kitchen can do (0018), so the order form's
--      cutoff hour does not apply. It reads the start date of the same UPDATE, so a statement that moves both passes.
--      Triggers of one event fire in name order: this one runs after orders_check_status (0004) and
--      orders_check_status_fields (0018), so a wrong step and a missing payment method are still named first. It covers
--      every path: the RPC below and the plain UPDATE of status the back office uses (0004, 0018).
--   2. New public.staff_mark_order_paid(order, payment_method, start_date): owners and managers. Marks an order that
--      awaits payment paid and, when a start date is given, moves its start, in one UPDATE; start_date is not in the
--      clients' update grant (0018), so this function is the only way. The history trigger (0018) writes the status row
--      and an 'edited' row with the old and the new start date; both reach the owner group as before (0026).
--      Pauses (0028) stay: they are calendar days the customer asked to skip, days before the new start skip nothing,
--      and one that has begun can no longer be removed, so refusing them (as staff_edit_order does) would leave such an
--      order impossible to accept. The new start itself may not be a paused day.
--
-- The new start date follows the rule of staff_create_order and staff_edit_order (0018): today up to 60 days ahead, a
-- weekday for a weekdays-only order. The back office suggests the first day a new site order could start.
--
-- The code that calls staff_mark_order_paid needs this migration; everything else works without it.
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0018 and 0028: the role check is the first statement of the public function.

-- ---------- 1. the rule ----------
create or replace function private.check_paid_start()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.start_date < (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'start_date_passed' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_paid_start() from public, anon, authenticated;

create trigger orders_check_status_start
  before update on public.orders
  for each row
  when (new.status = 'paid' and old.status is distinct from 'paid')
  execute function private.check_paid_start();

-- ---------- 2. staff_mark_order_paid ----------
-- p_start_date null: the start date stays (and must not have passed). Returns {"start_date", "end_date"}: the first
-- and the last delivery day, pauses counted. Errors:
--   not_allowed (42501), not_found (P0002);
--   invalid_transition (the order does not await payment: it moved meanwhile, or is still a request);
--   payment_method_required (23514: missing or not cash, card or transfer);
--   start_date_passed (23514: no new date given and the order's start date has passed);
--   start_date_not_passed (55000: another date given while the order's own is today or later, so an edit made
--     meanwhile is never overwritten);
--   invalid_date (as in staff_create_order: before today, over 60 days ahead, or a weekend of a weekdays-only order);
--   start_date_paused (22023: the new date is inside an active pause of the order).
create or replace function public.staff_mark_order_paid(
  p_id uuid,
  p_payment_method text,
  p_start_date date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_row public.orders;
  v_start date;
begin
  if not private.can_handle_orders() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select * into v_row from public.orders o where o.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'confirmed' then
    raise exception 'invalid_transition: % -> paid', v_row.status;
  end if;
  if p_payment_method is null or p_payment_method not in ('cash', 'card', 'transfer') then
    raise exception 'payment_method_required' using errcode = '23514';
  end if;

  v_start := coalesce(p_start_date, v_row.start_date);
  if v_start <> v_row.start_date then
    if v_row.start_date >= v_today then
      raise exception 'start_date_not_passed' using errcode = '55000';
    end if;
    if v_start < v_today
       or v_start > v_today + 60
       or (v_row.weekdays_only and extract(isodow from v_start) in (6, 7)) then
      raise exception 'invalid_date';
    end if;
    if private.order_paused_on(v_row.id, v_start) then
      raise exception 'start_date_paused' using errcode = '22023';
    end if;
  end if;

  -- One statement: the triggers check the step, the method and the start date together, and write the history.
  update public.orders o
  set status = 'paid',
      payment_method = p_payment_method,
      start_date = v_start
  where o.id = v_row.id;

  return jsonb_build_object(
    'start_date', v_start,
    'end_date', private.order_end_date_paused(v_row.id, v_start, v_row.weekdays_only, v_row.days)
  );
end;
$$;

revoke all on function public.staff_mark_order_paid(uuid, text, date) from public, anon;
grant execute on function public.staff_mark_order_paid(uuid, text, date) to authenticated;
