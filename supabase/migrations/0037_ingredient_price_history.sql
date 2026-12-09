-- Price history: every change of an ingredient's usual price is kept with its day, the old and the new price and who
-- made it, so a past figure can say which price it used and the price sheet can say when a price last moved.
-- Plan: docs/plans/cost-history.md, slice 1.
--
-- Additive. No existing table, column, row, policy, grant or function is changed or dropped:
--   1. New table public.ingredient_price_changes (append-only): ingredient, old_price, new_price (whole UZS per purchase
--      unit, null = no price), opening (the price the ingredient already had when the history began), changed_at,
--      changed_by (→ auth.users, set null when the account goes) and changed_by_name (a snapshot of the staff display
--      name only, '' when there is none; never an email, unlike private.write_audit of 0019, because managers read
--      this table). Check: old and new differ.
--      RLS on: owners and managers read (private.can_handle_stock(), the readers of public.ingredients); no client
--      writes at all. The server's secret key may read it, never write it (insert, update, delete and truncate revoked
--      from service_role). A row guard keeps it append-only for every role (the only update let through is the "on
--      delete set null" of a removed account) and a statement trigger refuses TRUNCATE, as audit_log does (0019).
--   2. New trigger ingredients_price_history on public.ingredients (after insert, and after update of usual_price):
--      one row when an ingredient is added with a price or its price really changes. It fires for every writer: the
--      ingredient form, the purchase form's quick add, the price sheet (ingredient_prices_save, 0034) and anything
--      later. security definer, so it writes the table no client can.
--   3. New function public.ingredient_price_last_changed() (security definer; owners and managers only: not_allowed,
--      42501): per ingredient, when its price last changed, for the price sheet. Opening rows are not changes.
--   4. Backfill (an insert into the new table only, no existing row is touched): every ingredient that already has a
--      price gets one opening row (old_price null, opening true, changed_by null), dated now, so its history has a
--      start. When that price was really set is not known, so the screens show it as "the price when the history
--      began", never as a change on that day.
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0022, 0023 and 0034: the role check is the first statement of the function.

-- ---------- 1. ingredient_price_changes ----------
create table public.ingredient_price_changes (
  id bigint generated always as identity primary key,
  ingredient_id uuid not null references public.ingredients (id),
  old_price bigint check (old_price is null or (old_price > 0 and old_price <= 100000000000)),
  new_price bigint check (new_price is null or (new_price > 0 and new_price <= 100000000000)),
  -- The price the ingredient had when the history began (the backfill below); old_price is then null.
  opening boolean not null default false,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null,
  changed_by_name text not null default '' check (char_length(changed_by_name) <= 320),
  constraint ingredient_price_changes_differ check (old_price is distinct from new_price),
  constraint ingredient_price_changes_opening check (not opening or old_price is null)
);

create index ingredient_price_changes_ingredient_idx
  on public.ingredient_price_changes (ingredient_id, changed_at desc, id desc);
create index ingredient_price_changes_at_idx on public.ingredient_price_changes (changed_at desc, id desc);
-- The foreign key's column, so removing an account never scans the whole history.
create index ingredient_price_changes_changed_by_idx
  on public.ingredient_price_changes (changed_by) where changed_by is not null;

alter table public.ingredient_price_changes enable row level security;

revoke all on table public.ingredient_price_changes from anon, authenticated;
grant select on table public.ingredient_price_changes to authenticated;
revoke insert, update, delete, truncate on table public.ingredient_price_changes from service_role;

create policy "stock reads ingredient price changes" on public.ingredient_price_changes
  for select to authenticated
  using ((select private.can_handle_stock()));

-- Append-only: the only update let through is the "on delete set null" of a removed account.
create or replace function private.guard_price_change_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.changed_by is null
     and (to_jsonb(new) - 'changed_by') = (to_jsonb(old) - 'changed_by') then
    return new;
  end if;
  raise exception 'price_history_append_only' using errcode = '55000';
end;
$$;

revoke all on function private.guard_price_change_row() from public;

create trigger ingredient_price_changes_guard
  before update or delete on public.ingredient_price_changes
  for each row execute function private.guard_price_change_row();

create or replace function private.guard_price_change_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'price_history_append_only' using errcode = '55000';
end;
$$;

revoke all on function private.guard_price_change_truncate() from public;

create trigger ingredient_price_changes_no_truncate
  before truncate on public.ingredient_price_changes
  for each statement execute function private.guard_price_change_truncate();

-- ---------- 2. the trigger on ingredients ----------
-- One row per real change. The actor is the signed-in user (null for the server's secret key or a migration); the
-- name is the staff display name only, '' when there is none: never an email (managers read this table).
create or replace function private.log_ingredient_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_actor uuid;
  v_name text := '';
begin
  if tg_op = 'INSERT' then
    if new.usual_price is null then
      return null;
    end if;
  elsif new.usual_price is not distinct from old.usual_price then
    return null;
  end if;

  if v_uid is not null then
    select u.id, coalesce(btrim(s.name), '')
      into v_actor, v_name
    from auth.users u
    left join public.staff s on s.user_id = u.id
    where u.id = v_uid;
  end if;

  insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, changed_by, changed_by_name)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.usual_price end,
    new.usual_price,
    v_actor,
    left(coalesce(v_name, ''), 320)
  );
  return null;
end;
$$;

revoke all on function private.log_ingredient_price() from public, anon, authenticated;

create trigger ingredients_price_history
  after insert or update of usual_price on public.ingredients
  for each row execute function private.log_ingredient_price();

-- ---------- 3. ingredient_price_last_changed ----------
-- [{ ingredient_id, changed_at }]: the latest real change (not the opening row) of every ingredient that has one.
create or replace function public.ingredient_price_last_changed()
returns table (ingredient_id uuid, changed_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_handle_stock() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  return query
    select distinct on (c.ingredient_id) c.ingredient_id, c.changed_at
    from public.ingredient_price_changes c
    where not c.opening
    order by c.ingredient_id, c.changed_at desc, c.id desc;
end;
$$;

revoke all on function public.ingredient_price_last_changed() from public, anon;
grant execute on function public.ingredient_price_last_changed() to authenticated;

-- ---------- 4. backfill: the opening price ----------
insert into public.ingredient_price_changes (ingredient_id, old_price, new_price, opening, changed_by, changed_by_name)
select i.id, null, i.usual_price, true, null, ''
from public.ingredients i
where i.usual_price is not null;
