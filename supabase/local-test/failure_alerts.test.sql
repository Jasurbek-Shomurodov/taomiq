-- Checks of the failure alerts' queue (0057_failure_alerts.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh. One transaction, rolled back at the end: nothing stays. A failed check raises and stops the
-- script (ON_ERROR_STOP). The checks print nothing; only the last line says they passed.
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

create function t.failures(p_scope text)
returns int
language sql
as $$
  select count(*)::int from public.telegram_outbox o where o.payload ->> 'view' = 'failure' and o.payload ->> 'scope' = p_scope
$$;

-- ---------- 1. who may call it ----------
select t.check(
  has_function_privilege('service_role', 'public.telegram_queue_failure(text,text,text,text)', 'execute'), 'the server may');
select t.check(
  not has_function_privilege('anon', 'public.telegram_queue_failure(text,text,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.telegram_queue_failure(text,text,text,text)', 'execute'),
  'no client may');

-- ---------- 2. one message per scope per hour ----------
select t.check(public.telegram_queue_failure('order_save', '23514') = 'queued', 'the first is queued');
select t.check(public.telegram_queue_failure('order_save', '57014') = 'limited', 'a second within the hour is not');
select t.check(t.failures('order_save') = 1, 'one row');
select t.check(public.telegram_queue_failure('costs_daily', 'TimeoutError') = 'queued', 'another scope has its own hour');

update public.telegram_outbox set created_at = now() - interval '59 minutes', status = 'failed'
where payload ->> 'scope' = 'order_save';
select t.check(public.telegram_queue_failure('order_save') = 'limited', 'still limited at 59 minutes, even if it was not delivered');
update public.telegram_outbox set created_at = now() - interval '61 minutes', dedupe_key = 'failure:order_save:old'
where payload ->> 'scope' = 'order_save';
select t.check(public.telegram_queue_failure('order_save') = 'queued', 'queued again after the hour');

-- ---------- 3. the row ----------
select t.check(
  (select o.kind = 'change' and o.status = 'pending' and o.payload ->> 'code' = 'TimeoutError' and o.payload ? 'at'
     and (select count(*) from jsonb_object_keys(o.payload)) = 4
   from public.telegram_outbox o where o.payload ->> 'scope' = 'costs_daily'),
  'a pending change row: view, scope, at and code, nothing for what was not given');
select public.telegram_queue_failure('admin', 'Error', '/admin/(panel)/customers/[phone]/page', null);
select t.check(
  (select o.payload ->> 'route' = '/admin/(panel)/customers/[phone]/page'
   from public.telegram_outbox o where o.payload ->> 'scope' = 'admin'),
  'a route pattern is kept');

-- ---------- 4. anything that is not a code, a route or a step is left out ----------
select t.check(
  public.telegram_queue_failure('telegram_daily', '+998901234567', '/admin/customers?q=Азиз', 'Азиз Каримов') = 'queued',
  'values of the wrong shape do not fail the alert');
select t.check(
  (select not (o.payload ?| array['code', 'route', 'step'])
   from public.telegram_outbox o where o.payload ->> 'scope' = 'telegram_daily'),
  'and are not stored');

do $$
begin
  perform public.telegram_queue_failure('Заказ 12');
  raise exception 'check failed: a bad scope is refused';
exception
  when invalid_parameter_value then null;
end;
$$;

-- ---------- 5. a change notice never joins a failure ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000057a1', 'chef57@example.test');
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000057a1', 'Алишер', 'manager');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000057a1', true);
insert into public.dishes (id, name_uz, name_ru) values ('00000000-0000-0000-0000-0000000057d1', 'Palov', 'Плов');
select t.check(
  (select count(*) from public.telegram_outbox o where o.payload ->> 'table' = 'dishes' and not o.payload ? 'view') = 1,
  'the notice is a row of its own');

rollback;
\o
\echo failure_alerts: all checks passed
