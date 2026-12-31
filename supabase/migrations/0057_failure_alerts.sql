-- Failure alerts in the Telegram group (docs/plans/review-high-fixes.md, slice 6): when saving an order, a scheduled job,
-- the outbox's delivery or a back-office screen fails, the server queues one short message about it.
--
-- Additive only. One new function; no table, column, constraint, policy, trigger, grant or row is changed or dropped.
--   public.telegram_queue_failure(p_scope, p_code, p_route, p_step)   for the server (execute for service_role only, like
--     telegram_queue_digest, 0026). Queues one outbox row (0026) and returns 'queued', or returns 'limited' and queues
--     nothing when a failure of the same scope was queued in the last 60 minutes (a rolling hour, whatever became of that
--     row). Two failures at once take turns on an advisory lock per scope, so they still make one message.
--   The outbox itself is the memory of the limit, so no new table is needed. The row's kind is 'change' (always on, no
--   owner switch: 0042) with payload.view = 'failure', as the price card is a 'menu' row with view = 'prices'; a kind of
--   its own would need the check constraint of telegram_outbox.kind dropped and made again. dedupe_key
--   'failure:<scope>:<txid>' never matches the 'change:<table>:<user>:' prefix by which telegram_enqueue_change joins
--   notices, so a failure never merges with one.
--   Payload: view, scope, at (the time), code (an error code or class name), route (an app route pattern such as
--   /admin/(panel)/orders/[id]/page, never an address with its values), step (which part of a job). No error message, and
--   nothing about a customer or an order. The app sends clean values (src/lib/ops/failure.ts); each is checked here
--   again by its shape, and one that does not fit is left out rather than failing the alert.
--
-- The Supabase advisor flags security definer functions; that is intended here, as in 0026 and 0042: this one is not
-- executable by anon or authenticated.

create or replace function public.telegram_queue_failure(
  p_scope text,
  p_code text default null,
  p_route text default null,
  p_step text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_scope is null or p_scope !~ '^[a-z][a-z0-9_]{0,39}$' then
    raise exception 'bad_scope' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('telegram_failure:' || p_scope, 0));

  if exists (
    select 1
    from public.telegram_outbox o
    where o.created_at > now() - interval '1 hour'
      and o.kind = 'change'
      and o.payload ->> 'view' = 'failure'
      and o.payload ->> 'scope' = p_scope
  ) then
    return 'limited';
  end if;

  insert into public.telegram_outbox (kind, dedupe_key, payload)
  values (
    'change',
    'failure:' || p_scope || ':' || txid_current()::text,
    jsonb_strip_nulls(jsonb_build_object(
      'view', 'failure',
      'scope', p_scope,
      'at', now(),
      'code', case when p_code ~ '^[A-Za-z][A-Za-z0-9_]{0,59}$' or p_code ~ '^[A-Z0-9]{5}$' then p_code end,
      'route', case when p_route ~ '^/[A-Za-z0-9_/().@\[\]-]{0,199}$' then p_route end,
      'step', case when p_step ~ '^[a-z][a-z_]{0,39}$' then p_step end
    ))
  );
  return 'queued';
end;
$$;

revoke all on function public.telegram_queue_failure(text, text, text, text) from public, anon, authenticated;
grant execute on function public.telegram_queue_failure(text, text, text, text) to service_role;
