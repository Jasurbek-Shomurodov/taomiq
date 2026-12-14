-- Calorie levels: add a level, change its calories and meals, archive and restore it, delete one nothing refers to;
-- and the owner's switch that lets managers do that (never prices); a level's meals skipped on a day (the menu board's
-- per-level tick) and the full-day rule that counts them. Plan: docs/plans/calorie-levels.md, slices 1 to 3 (the
-- switch's screen, the managers' view and the board's ticks are slices 2 and 3; their database part is here).
--
-- Additive. No table, column, row, policy or grant is dropped; no DELETE, UPDATE or TRUNCATE of existing rows. Two new
-- check constraints are validated against the rows already there (on production, 14 December 2026, every level has
-- archived_at null and no level on the site has price 0, so both pass; if one did not, this migration fails and
-- changes nothing). Independent of 0045 (promotions): neither reads nor replaces anything of the other, either order
-- works.
--   1. program_variants.archived_at timestamptz (null: not archived) and two checks:
--        program_variants_archived_hidden   archived_at is null or not active   (an archived level is never on the site)
--        program_variants_active_priced     not active or price_per_day > 0     (on the site needs a price)
--      Ordering already requires v.active (private.order_plan_price 0041, private.order_quote 0045), so an archived
--      level cannot be ordered.
--   2. Settings key levels_managers (JSON boolean, default false: the row is inserted only when missing) with its own
--      value check, trigger settings_check_levels_managers (0041's pattern: one key, bad_setting 23514). Writes stay owner
--      only (0003 "staff write settings"); the audit trigger of 0019 records it like every key.
--   3. New private.can_edit_levels(): the owner, or a manager while levels_managers is true. Same shape as
--      private.is_owner() (0003).
--   4. New private helpers: level_live_orders(variant) (orders in new / confirmed / paid / active) and
--      sort_program_levels(program) (sort = 1.. by kcal over the program's levels, archived ones included).
--   5. New security definer RPCs, executable by authenticated only, each refusing (not_allowed, 42501) anyone but
--      private.can_edit_levels(). A level on the site (active) is the owner's: update, archive and delete refuse anyone
--      else with level_on_site (55000), so a manager never takes a level off the site or changes one customers buy. Direct writes to the table stay owner only (policy "staff write variants", 0003), so
--      the owner's Programs form keeps saving prices and "on the site" as before. Each locks the program row, then the
--      level row (for update), before its checks, and re-numbers sort when it adds, deletes or changes calories:
--        add_program_level(program, kcal, meals, price default null) returns uuid   a new level, hidden (active false);
--            price only from the owner (anyone else: not_allowed; stored 0). invalid_level (22023: kcal 500..6000,
--            meals 3..5 (servedSlots serves at least breakfast, lunch and dinner), price >= 0, no such program),
--            duplicate_kcal / duplicate_kcal_archived (23505).
--        update_program_level(id, kcal, meals)          not_found (P0002), archived (55000), invalid_level,
--            live_orders (55000, detail: the count) when the calories or the meals change while the level has a live
--            order (a paying customer keeps the days they bought), duplicate_kcal / duplicate_kcal_archived.
--        archive_program_level(id)                      archived_at = now(), active = false; live_orders (55000, detail:
--            the count) while the level has a live order. Archiving an archived level changes nothing.
--        restore_program_level(id) returns int          archived_at = null, active = false (the owner turns it on).
--            Menu rows of the level whose dish was archived meanwhile are removed (the menu never serves an archived
--            dish, 0023); the answer is how many.
--        delete_program_level(id)                       has_orders (23503, detail: the count) or has_cost_history
--            (23503) when anything refers to it; else the level goes, its menu rows with it (menu_items cascade, 0001).
--        program_level_usage() returns (variant_id, live_orders, orders, cost_days)   per level: what the Programs page
--            needs to offer Archive and Delete. Counts only, no order data.
--   6. New trigger program_variants_check_delete (before delete): has_orders / has_cost_history as above, for every
--      delete, the owner's direct one and a program's cascade included.
--   6b. New triggers orders_check_variant (before insert) and orders_check_variant_change (before an update that
--      changes variant_id or kcal) with private.check_order_variant(): the
--      order's level is locked (for share) and must exist, be active, not archived and have the order's kcal, else
--      invalid_variant (as order pricing raises it). Pricing reads the level without a lock, so without this an order
--      in flight could land on a level being archived, re-caloried or deleted; with it, whichever comes second waits
--      and then sees the other. submit_order and staff_create_order (0043, 0045) already price only active levels and
--      copy the level's kcal, and nothing changes an order's level, so no existing path is refused.
--   6c. private.check_dish_archive() (0023 §1, never redefined since): menu rows of archived levels no longer keep a
--      dish from being archived.
--   7. private.audit_program_variant() (0019 §3i, never redefined since; CREATE OR REPLACE, same signature, security,
--      grants and trigger): the summary also carries meals_per_day and archived; a change of kcal, meals_per_day or
--      archived_at is logged too (it was price_per_day and active only). The Telegram change notice (0042,
--      telegram_from_audit, not changed) passes the changes on as before: "BALANCE 1800 → 1900 ккал", archived,
--      restored (src/lib/telegram/render.ts).
--   8. public.ration_costs(int) (0023 §4f, never redefined since; CREATE OR REPLACE, same signature, outputs, security
--      and grants): archived levels are left out of the list, and a day is full by the rule of 9b.
--   9. New table public.menu_skips (variant_id → program_variants on delete cascade, cycle_day 1..30, slot meal_slot;
--      primary key all three): a meal a level does not get on one cycle day (the board's per-level tick). RLS on: public
--      read (nothing private; the site tells a full day with it, as it reads menu_items), staff insert and delete
--      (private.is_staff(), as "staff write menu" of menu_items, 0001 / 0002). No update (a skip is there or not). A dish
--      wins: trigger menu_skips_check_dish refuses a skip where the level has a dish (menu_skip_has_dish, 23514), and
--      trigger menu_items_drop_skip (after a menu row is inserted or moved) removes the level's skip in that meal.
--   9b. New private.served_slots(meals) (menu-board.ts servedSlots in SQL) and private.menu_day_full(variant, day,
--      meals): a level's day is full when every meal its count serves and that is not skipped has a dish. Trigger
--      program_variants_prune_skips (after a change of meals_per_day, any path): the level's skips of meals the new
--      count does not serve are removed, the rest stay. (A runtime delete of skips, not a delete of existing rows by
--      this migration: the table is new.)
--   10. private.cost_compute(date, date) (0038 §3a, never redefined since; same signature, outputs, security and
--      grants): a level's ration cost needs a full day by 9b (was: at least meals_per_day dishes).
--   11. public.telegram_menu_costs(int) (0042 §8, never redefined since; same signature, outputs, security and grants):
--      the same full-day rule for the menu card's cost.
-- Functions that list levels and are left as they are, because they already read only levels on the site (v.active,
-- false for every archived level): ingredient_price_moves (0039), program_ingredients (0043), telegram_queue_menu (0042;
-- telegram_menu_costs only changes its full-day rule, 11, and src/lib/telegram/menuDay.ts keeps active levels), order
-- pricing (0041, 0045). Order-driven reads (the kitchen's ration counts 0028, the cost-day snapshot 0038 / 0039, reports 0021)
-- follow the orders and are not changed.
--
-- The Supabase advisor flags security definer functions executable by authenticated; that is intended for the RPCs of
-- 5, which check the caller themselves.

-- ---------- 1. archived_at and the two checks ----------

alter table public.program_variants add column archived_at timestamptz;

alter table public.program_variants
  add constraint program_variants_archived_hidden check (archived_at is null or not active),
  add constraint program_variants_active_priced check (not active or price_per_day > 0);

-- ---------- 2. levels_managers ----------

create or replace function private.check_levels_managers_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key <> 'levels_managers' then
    return new;
  end if;
  if jsonb_typeof(new.value) <> 'boolean' then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  return new;
end;
$$;

revoke all on function private.check_levels_managers_setting() from public;

create trigger settings_check_levels_managers
  before insert or update on public.settings
  for each row execute function private.check_levels_managers_setting();

insert into public.settings (key, value) values ('levels_managers', 'false')
on conflict (key) do nothing;

-- ---------- 3. can_edit_levels ----------

create or replace function private.can_edit_levels()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff s
    where s.user_id = (select auth.uid())
      and (
        s.role = 'owner'
        or (
          s.role = 'manager'
          and coalesce((
            select case when jsonb_typeof(x.value) = 'boolean' then (x.value #>> '{}')::boolean end
            from public.settings x
            where x.key = 'levels_managers'
          ), false)
        )
      )
  );
$$;

revoke all on function private.can_edit_levels() from public;
grant execute on function private.can_edit_levels() to anon, authenticated;

-- ---------- 4. helpers ----------

-- Orders the kitchen still cooks or will cook for a level.
create or replace function private.level_live_orders(p_variant_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.orders o
  where o.variant_id = p_variant_id and o.status in ('new', 'confirmed', 'paid', 'active');
$$;

revoke all on function private.level_live_orders(uuid) from public, anon, authenticated;

-- sort = 1, 2, … by kcal over a program's levels (archived ones too). Only rows whose number changes are written.
create or replace function private.sort_program_levels(p_program_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.program_variants v
  set sort = r.n
  from (
    select x.id, row_number() over (order by x.kcal, x.id)::int as n
    from public.program_variants x
    where x.program_id = p_program_id
  ) r
  where v.id = r.id and v.sort is distinct from r.n;
$$;

revoke all on function private.sort_program_levels(uuid) from public, anon, authenticated;

-- ---------- 5. the RPCs ----------

create or replace function public.add_program_level(p_program_id uuid, p_kcal int, p_meals int, p_price int default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_archived timestamptz;
  v_id uuid;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The price is the owner's: anyone else adds a level at 0, hidden, until the owner prices it.
  if p_price is not null and not private.is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_program_id is null
     or p_kcal is null or p_kcal not between 500 and 6000
     or p_meals is null or p_meals not between 3 and 5
     or (p_price is not null and p_price < 0) then
    raise exception 'invalid_level' using errcode = '22023';
  end if;

  perform 1 from public.programs p where p.id = p_program_id for no key update;
  if not found then
    raise exception 'invalid_level' using errcode = '22023';
  end if;

  select v.archived_at into v_archived
  from public.program_variants v
  where v.program_id = p_program_id and v.kcal = p_kcal;
  if found then
    if v_archived is not null then
      raise exception 'duplicate_kcal_archived' using errcode = '23505';
    end if;
    raise exception 'duplicate_kcal' using errcode = '23505';
  end if;

  insert into public.program_variants (program_id, kcal, meals_per_day, price_per_day, sort, active)
  values (p_program_id, p_kcal, p_meals, coalesce(p_price, 0), 0, false)
  returning id into v_id;

  perform private.sort_program_levels(p_program_id);
  return v_id;
end;
$$;

revoke all on function public.add_program_level(uuid, int, int, int) from public, anon;
grant execute on function public.add_program_level(uuid, int, int, int) to authenticated;

create or replace function public.update_program_level(p_id uuid, p_kcal int, p_meals int)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_program uuid;
  v_row public.program_variants;
  v_live int;
  v_other timestamptz;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_kcal is null or p_kcal not between 500 and 6000 or p_meals is null or p_meals not between 3 and 5 then
    raise exception 'invalid_level' using errcode = '22023';
  end if;

  -- The program first, then the level: the same order as add_program_level, so two calls never wait on each other.
  select v.program_id into v_program from public.program_variants v where v.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.programs p where p.id = v_program for no key update;
  select * into v_row from public.program_variants v where v.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.archived_at is not null then
    raise exception 'archived' using errcode = '55000';
  end if;
  if v_row.kcal = p_kcal and v_row.meals_per_day = p_meals then
    return;
  end if;
  -- A level on the site is the owner's to change: a manager asks the owner to take it off first.
  if v_row.active and not private.is_owner() then
    raise exception 'level_on_site' using errcode = '55000';
  end if;

  -- A paying customer keeps the level they bought: its calories and its meals.
  v_live := private.level_live_orders(p_id);
  if v_live > 0 then
    raise exception 'live_orders' using errcode = '55000', detail = v_live::text;
  end if;

  if v_row.kcal <> p_kcal then
    select v.archived_at into v_other
    from public.program_variants v
    where v.program_id = v_row.program_id and v.kcal = p_kcal and v.id <> p_id;
    if found then
      if v_other is not null then
        raise exception 'duplicate_kcal_archived' using errcode = '23505';
      end if;
      raise exception 'duplicate_kcal' using errcode = '23505';
    end if;
  end if;

  update public.program_variants v set kcal = p_kcal, meals_per_day = p_meals where v.id = p_id;
  if v_row.kcal <> p_kcal then
    perform private.sort_program_levels(v_row.program_id);
  end if;
end;
$$;

revoke all on function public.update_program_level(uuid, int, int) from public, anon;
grant execute on function public.update_program_level(uuid, int, int) to authenticated;

create or replace function public.archive_program_level(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_program uuid;
  v_row public.program_variants;
  v_live int;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select v.program_id into v_program from public.program_variants v where v.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.programs p where p.id = v_program for no key update;
  -- Locked before the count. An order placed meanwhile locks the level too (orders_check_variant, 6b): if it got
  -- there first, this waits for it and then counts it as a live order; if this got there first, the order waits and
  -- is then refused (invalid_variant), the level being archived.
  select * into v_row from public.program_variants v where v.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.archived_at is not null then
    return;
  end if;
  if v_row.active and not private.is_owner() then
    raise exception 'level_on_site' using errcode = '55000';
  end if;
  v_live := private.level_live_orders(p_id);
  if v_live > 0 then
    raise exception 'live_orders' using errcode = '55000', detail = v_live::text;
  end if;
  update public.program_variants v set archived_at = now(), active = false where v.id = p_id;
end;
$$;

revoke all on function public.archive_program_level(uuid) from public, anon;
grant execute on function public.archive_program_level(uuid) to authenticated;

create or replace function public.restore_program_level(p_id uuid)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_program uuid;
  v_archived timestamptz;
  v_dropped int := 0;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select v.program_id into v_program from public.program_variants v where v.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.programs p where p.id = v_program for no key update;
  select v.archived_at into v_archived from public.program_variants v where v.id = p_id for update;
  if v_archived is null then
    return 0;
  end if;
  -- Dishes archived while the level was: their rows go, as the menu never serves an archived dish. The dishes are
  -- locked first (as 0023's check_menu_dish does), so a dish archived at this moment either is seen here or, waiting,
  -- sees this level back on the menu and is refused (dish_on_menu).
  perform 1 from public.dishes d
  where d.id in (select m.dish_id from public.menu_items m where m.variant_id = p_id)
  for share;
  delete from public.menu_items m
  using public.dishes d
  where m.variant_id = p_id and d.id = m.dish_id and d.archived_at is not null;
  get diagnostics v_dropped = row_count;
  -- Back hidden: the owner checks its price and menu and turns it on.
  update public.program_variants v set archived_at = null, active = false where v.id = p_id;
  return v_dropped;
end;
$$;

revoke all on function public.restore_program_level(uuid) from public, anon;
grant execute on function public.restore_program_level(uuid) to authenticated;

create or replace function public.delete_program_level(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_program uuid;
  v_orders int;
  v_active boolean;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select v.program_id into v_program from public.program_variants v where v.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.programs p where p.id = v_program for no key update;
  select v.active into v_active from public.program_variants v where v.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_active and not private.is_owner() then
    raise exception 'level_on_site' using errcode = '55000';
  end if;
  select count(*)::int into v_orders from public.orders o where o.variant_id = p_id;
  if v_orders > 0 then
    raise exception 'has_orders' using errcode = '23503', detail = v_orders::text;
  end if;
  if exists (select 1 from public.cost_day_levels c where c.variant_id = p_id) then
    raise exception 'has_cost_history' using errcode = '23503';
  end if;
  delete from public.program_variants v where v.id = p_id;
  perform private.sort_program_levels(v_program);
end;
$$;

revoke all on function public.delete_program_level(uuid) from public, anon;
grant execute on function public.delete_program_level(uuid) to authenticated;

create or replace function public.program_level_usage()
returns table (variant_id uuid, live_orders int, orders int, cost_days int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
  select
    v.id,
    coalesce(o.live, 0)::int,
    coalesce(o.total, 0)::int,
    coalesce(c.days, 0)::int
  from public.program_variants v
  left join (
    select
      x.variant_id as id,
      count(*) filter (where x.status in ('new', 'confirmed', 'paid', 'active')) as live,
      count(*) as total
    from public.orders x
    group by x.variant_id
  ) o on o.id = v.id
  left join (
    select y.variant_id as id, count(*) as days
    from public.cost_day_levels y
    group by y.variant_id
  ) c on c.id = v.id;
end;
$$;

revoke all on function public.program_level_usage() from public, anon;
grant execute on function public.program_level_usage() to authenticated;

-- ---------- 6. no delete while anything refers to a level ----------

create or replace function private.check_program_level_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders int;
begin
  select count(*)::int into v_orders from public.orders o where o.variant_id = old.id;
  if v_orders > 0 then
    raise exception 'has_orders' using errcode = '23503', detail = v_orders::text;
  end if;
  if exists (select 1 from public.cost_day_levels c where c.variant_id = old.id) then
    raise exception 'has_cost_history' using errcode = '23503';
  end if;
  return old;
end;
$$;

revoke all on function private.check_program_level_delete() from public, anon, authenticated;

create trigger program_variants_check_delete
  before delete on public.program_variants
  for each row execute function private.check_program_level_delete();

-- ---------- 6b. an order's level is locked while the order is written ----------
-- Order pricing (private.order_plan_price 0041, private.order_quote 0045) reads the level without a lock. Here the
-- level row is locked for share as the order is written, so an archive, a calorie change or a delete of that level
-- (each locks it for update) and the order cannot both pass: whichever comes second waits, then sees the first. The
-- order is refused with pricing's own invalid_variant (the site and the back office already put it into words).
create or replace function private.check_order_variant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_level record;
begin
  select v.active, v.archived_at, v.kcal into v_level
  from public.program_variants v
  where v.id = new.variant_id
  for share;
  if not found or not v_level.active or v_level.archived_at is not null or v_level.kcal <> new.kcal then
    raise exception 'invalid_variant';
  end if;
  return new;
end;
$$;

revoke all on function private.check_order_variant() from public, anon, authenticated;

create trigger orders_check_variant
  before insert on public.orders
  for each row execute function private.check_order_variant();

-- Nothing changes an order's level today; if something ever does, the new level is checked the same way.
create trigger orders_check_variant_change
  before update of variant_id, kcal on public.orders
  for each row
  when (old.variant_id is distinct from new.variant_id or old.kcal is distinct from new.kcal)
  execute function private.check_order_variant();

-- ---------- 6c. a dish on an archived level only can be archived (0023 §1) ----------
-- The 0023 body; the count of menu places leaves out archived levels. Their rows stay until the level is restored,
-- when restore_program_level removes the ones whose dish is archived by then.
create or replace function private.check_dish_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places int;
begin
  if new.archived_at is not null and old.archived_at is null then
    select count(*)::int into v_places
    from public.menu_items m
    join public.program_variants v on v.id = m.variant_id
    where m.dish_id = new.id and v.archived_at is null;
    if v_places > 0 then
      raise exception 'dish_on_menu' using errcode = '55000', detail = v_places::text;
    end if;
    new.active := false;
  end if;
  return new;
end;
$$;

revoke all on function private.check_dish_archive() from public;

-- ---------- 7. audit (0019 §3i) ----------
-- The 0019 body; the summary also carries meals_per_day and archived, and a change of kcal, meals_per_day or
-- archived_at is logged too. sort (re-numbered by the RPCs above) is still not logged.
create or replace function private.audit_program_variant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.program_variants;
  v_program text;
  v_summary jsonb;
  v_changes jsonb;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  -- On a program removed with its levels, the program is already gone: no name then.
  select p.name into v_program from public.programs p where p.id = v_row.program_id;

  v_summary := jsonb_build_object(
    'variant_id', v_row.id,
    'program_id', v_row.program_id,
    'program_name', v_program,
    'kcal', v_row.kcal,
    'meals_per_day', v_row.meals_per_day,
    'price_per_day', v_row.price_per_day,
    'active', v_row.active,
    'archived', v_row.archived_at is not null
  );

  if tg_op = 'INSERT' then
    perform private.write_audit('catalog', 'added', 'program_variants:' || v_row.id, v_summary);
  elsif tg_op = 'DELETE' then
    perform private.write_audit('catalog', 'deleted', 'program_variants:' || v_row.id, v_summary);
  else
    v_changes := private.audit_changes(
      to_jsonb(old),
      to_jsonb(new),
      array['price_per_day', 'active', 'kcal', 'meals_per_day', 'archived_at']
    );
    if v_changes <> '{}'::jsonb then
      perform private.write_audit(
        'catalog', 'changed', 'program_variants:' || v_row.id, v_summary || jsonb_build_object('changes', v_changes)
      );
    end if;
  end if;
  return null;
end;
$$;

revoke all on function private.audit_program_variant() from public;

-- ---------- 8. ration_costs (0023 §4f) ----------
-- The 0023 body; archived levels are left out (lv: v.archived_at is null), and a day is full by the rule of 9b
-- (private.menu_day_full) instead of "at least meals_per_day dishes".
create or replace function public.ration_costs(p_cycle_day int default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days int := case when p_cycle_day is null then 30 else 1 end;
  v_result jsonb;
begin
  if not private.is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_cycle_day is not null and (p_cycle_day < 1 or p_cycle_day > 30) then
    raise exception 'bad_request' using errcode = '22023';
  end if;

  with costs as materialized (
    select r.dish_id, case when r.state = 'ok' then r.batch_cost end as batch_cost, r.batch_output_g
    from private.tech_card_rows() r
  ),
  items as (
    select
      mi.variant_id,
      mi.cycle_day,
      count(*)::int as items,
      count(*) filter (where c.batch_cost is null)::int as missing,
      sum(private.cost_of_grams(c.batch_cost, c.batch_output_g, mi.weight_g)) as cost
    from public.menu_items mi
    left join costs c on c.dish_id = mi.dish_id
    where p_cycle_day is null or mi.cycle_day = p_cycle_day
    group by mi.variant_id, mi.cycle_day
  ),
  days as (
    select
      it.*,
      f.full,
      case when f.full and it.missing = 0 then it.cost end as day_cost
    from items it
    join public.program_variants v on v.id = it.variant_id
    cross join lateral (select private.menu_day_full(it.variant_id, it.cycle_day, v.meals_per_day) as full) f
  ),
  lv as (
    select
      v.id, v.kcal, v.price_per_day, v.meals_per_day, (v.active and p.active) as active, v.sort,
      p.sort as program_sort, p.name,
      (select count(*)::int from days d where d.variant_id = v.id) as days_with_menu,
      (select count(*)::int from days d where d.variant_id = v.id and d.day_cost is not null) as days_complete,
      v_days - (select count(*)::int from days d where d.variant_id = v.id and d.full) as days_not_full,
      (select count(*)::int from days d where d.variant_id = v.id and d.full and d.day_cost is null) as days_no_cost,
      (select avg(d.day_cost) from days d where d.variant_id = v.id and d.day_cost is not null) as avg_cost
    from public.program_variants v
    join public.programs p on p.id = v.program_id
    where v.archived_at is null
  )
  select jsonb_build_object('levels', coalesce(jsonb_agg(jsonb_build_object(
    'variant_id', lv.id,
    'program_name', lv.name,
    'kcal', lv.kcal,
    'price_per_day', lv.price_per_day,
    'meals_per_day', lv.meals_per_day,
    'active', lv.active,
    'days_with_menu', lv.days_with_menu,
    'days_complete', lv.days_complete,
    'days_not_full', lv.days_not_full,
    'days_no_cost', lv.days_no_cost,
    'avg_cost', private.uzs(lv.avg_cost),
    'avg_margin', private.uzs(lv.price_per_day - lv.avg_cost),
    'avg_margin_pct', case when lv.price_per_day > 0 and lv.avg_cost is not null
      then round((lv.price_per_day - lv.avg_cost) * 100 / lv.price_per_day, 1) end,
    'days', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'cycle_day', d.cycle_day,
        'items', d.items,
        'missing', d.missing,
        'full', d.full,
        'cost', private.uzs(d.day_cost),
        'margin', private.uzs(lv.price_per_day - d.day_cost),
        'margin_pct', case when lv.price_per_day > 0 and d.day_cost is not null
          then round((lv.price_per_day - d.day_cost) * 100 / lv.price_per_day, 1) end
      ) order by d.cycle_day), '[]'::jsonb)
      from days d
      where d.variant_id = lv.id
    )
  ) order by lv.program_sort, lv.sort, lv.kcal, lv.id), '[]'::jsonb))
  into v_result
  from lv;

  return v_result;
end;
$$;

revoke all on function public.ration_costs(int) from public, anon;
grant execute on function public.ration_costs(int) to authenticated;

-- ---------- 9. menu_skips: a calorie level's meal it does not get on one day ----------
-- The menu board's per-level tick (docs/plans/calorie-levels.md, slice 3). A level needs, on a cycle day, the meals its
-- count serves (9b, private.served_slots) less the ones skipped here, plus any meal it has a dish in (menu_items). A
-- needed meal without a dish is a meal still to fill: the day is not full. Unticking a level's meal writes a skip and
-- removes its dish there; ticking it removes the skip. Nothing private: the site reads it to tell a full day (public
-- read, as menu_items, 0001). Written by staff, as menu_items ("staff write menu", 0001 / 0002). Goes with its level
-- (on delete cascade).
create table public.menu_skips (
  variant_id uuid not null references public.program_variants (id) on delete cascade,
  cycle_day int not null check (cycle_day between 1 and 30),
  slot public.meal_slot not null,
  primary key (variant_id, cycle_day, slot)
);

alter table public.menu_skips enable row level security;

revoke all on table public.menu_skips from anon, authenticated;
grant select on table public.menu_skips to anon, authenticated;
grant insert, delete on table public.menu_skips to authenticated;

create policy "public read menu skips" on public.menu_skips
  for select to anon, authenticated
  using (true);

create policy "staff add menu skips" on public.menu_skips
  for insert to authenticated
  with check ((select private.is_staff()));

create policy "staff remove menu skips" on public.menu_skips
  for delete to authenticated
  using ((select private.is_staff()));

-- A dish wins: a level's meal is a dish or a skip, never both. A skip is refused where the level has a dish
-- (menu_skip_has_dish, 23514), and a dish put in a meal removes the level's skip there.
create or replace function private.check_menu_skip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.menu_items m
    where m.variant_id = new.variant_id and m.cycle_day = new.cycle_day and m.slot = new.slot
  ) then
    raise exception 'menu_skip_has_dish' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_menu_skip() from public, anon, authenticated;

create trigger menu_skips_check_dish
  before insert on public.menu_skips
  for each row execute function private.check_menu_skip();

create or replace function private.drop_menu_skip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.menu_skips k
  where k.variant_id = new.variant_id and k.cycle_day = new.cycle_day and k.slot = new.slot;
  return null;
end;
$$;

revoke all on function private.drop_menu_skip() from public, anon, authenticated;

create trigger menu_items_drop_skip
  after insert or update of variant_id, cycle_day, slot on public.menu_items
  for each row execute function private.drop_menu_skip();

-- ---------- 9b. the meals a level needs, and a full day ----------

-- The meals a meal count serves (src/lib/admin/menu-board.ts servedSlots): five or more → all five; four → without the
-- second snack; three or fewer → breakfast, lunch and dinner.
create or replace function private.served_slots(p_meals int)
returns public.meal_slot[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_meals >= 5 then array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner']::public.meal_slot[]
    when p_meals = 4 then array['breakfast', 'snack1', 'lunch', 'dinner']::public.meal_slot[]
    else array['breakfast', 'lunch', 'dinner']::public.meal_slot[]
  end;
$$;

revoke all on function private.served_slots(int) from public, anon, authenticated;

-- Whether a level's cycle day is full: every meal its count serves and that is not skipped has a dish (src/lib/admin/
-- menu-board.ts dayComplete). A meal it has a dish in beyond its count is needed and has one. Callers also ask for at
-- least one dish (a day with every meal skipped and nothing on it is not a menu day).
create or replace function private.menu_day_full(p_variant_id uuid, p_cycle_day int, p_meals int)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from unnest(private.served_slots(p_meals)) s(slot)
    where not exists (
        select 1 from public.menu_items m
        where m.variant_id = p_variant_id and m.cycle_day = p_cycle_day and m.slot = s.slot
      )
      and not exists (
        select 1 from public.menu_skips k
        where k.variant_id = p_variant_id and k.cycle_day = p_cycle_day and k.slot = s.slot
      )
  );
$$;

revoke all on function private.menu_day_full(uuid, int, int) from public, anon, authenticated;

-- A level's skips of meals its new count no longer serves go when its meal count changes (by update_program_level or
-- the owner's Programs form): the skips still inside the count stay.
create or replace function private.prune_menu_skips()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.menu_skips k
  where k.variant_id = new.id and not (k.slot = any (private.served_slots(new.meals_per_day)));
  return null;
end;
$$;

revoke all on function private.prune_menu_skips() from public, anon, authenticated;

create trigger program_variants_prune_skips
  after update of meals_per_day on public.program_variants
  for each row
  when (old.meals_per_day is distinct from new.meals_per_day)
  execute function private.prune_menu_skips();

-- ---------- 10. private.cost_compute (0038 §3a) ----------
-- The 0038 body (never redefined since; CREATE OR REPLACE, same signature, outputs, security and grants); a level's
-- ration cost needs a full day by the rule of 9b instead of "at least meals_per_day dishes".
create or replace function private.cost_compute(p_from date, p_to date)
returns table (
  o_day date,
  o_cycle_day int,
  o_rations int,
  o_no_menu_rations int,
  o_levels jsonb,
  o_dishes jsonb,
  o_needs jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with anchor as (
    select private.cycle_anchor() as a
  ),
  rc as materialized (
    select r.variant_id, r.day as d, r.rations as n, private.cycle_day(r.day, (select a from anchor)) as cd
    from private.ration_counts(p_from, p_to, array['paid', 'active', 'completed'], true) r
  ),
  cards as materialized (
    select * from private.tech_card_rows()
  ),
  menu as materialized (
    select rc.d, rc.variant_id, rc.n, mi.dish_id, mi.weight_g
    from rc
    join public.menu_items mi on mi.variant_id = rc.variant_id and mi.cycle_day = rc.cd
  ),
  lv as materialized (
    select
      rc.d,
      rc.variant_id,
      rc.n,
      coalesce(p.name, '') as program_name,
      v.kcal,
      v.price_per_day,
      v.meals_per_day,
      m.items,
      m.missing,
      case
        when v.meals_per_day is not null and m.items > 0 and m.missing = 0
          and private.menu_day_full(rc.variant_id, rc.cd, v.meals_per_day)
        then m.cost
      end as cost
    from rc
    left join public.program_variants v on v.id = rc.variant_id
    left join public.programs p on p.id = v.program_id
    cross join lateral (
      select
        count(*)::int as items,
        count(*) filter (where c.state is distinct from 'ok')::int as missing,
        sum(private.cost_of_grams(case when c.state = 'ok' then c.batch_cost end, c.batch_output_g, mi.weight_g)) as cost
      from public.menu_items mi
      left join cards c on c.dish_id = mi.dish_id
      where mi.variant_id = rc.variant_id and mi.cycle_day = rc.cd
    ) m
  ),
  dd as materialized (
    select
      x.d, x.dish_id, x.portions, x.grams, coalesce(c.state, 'none') as state, c.batch_output_g,
      ds.name_ru, ds.name_uz, ds.name_uzc
    from (
      select m.d, m.dish_id, sum(m.n)::int as portions, sum(m.n::bigint * m.weight_g)::bigint as grams
      from menu m
      group by m.d, m.dish_id
    ) x
    left join cards c on c.dish_id = x.dish_id
    left join public.dishes ds on ds.id = x.dish_id
  ),
  nd as (
    select dd.d, l.ingredient_id, round(sum(dd.grams * q.qty / dd.batch_output_g), 6) as quantity
    from dd
    join public.tech_card_lines l on l.dish_id = dd.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) q
    where dd.state in ('ok', 'price')
    group by dd.d, l.ingredient_id
  )
  select
    days.d,
    private.cycle_day(days.d, (select a from anchor)),
    (select sum(rc.n)::int from rc where rc.d = days.d),
    (select coalesce(sum(lv.n), 0)::int from lv where lv.d = days.d and lv.items = 0),
    (
      select jsonb_agg(jsonb_build_object(
        'variant_id', lv.variant_id,
        'program_name', lv.program_name,
        'kcal', lv.kcal,
        'price_per_day', lv.price_per_day,
        'meals_per_day', lv.meals_per_day,
        'menu_items', lv.items,
        'rations', lv.n,
        'missing', lv.missing,
        'cost', lv.cost
      ) order by lv.program_name, lv.kcal, lv.variant_id)
      from lv
      where lv.d = days.d
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object(
        'dish_id', dd.dish_id,
        'name_ru', coalesce(dd.name_ru, ''),
        'name_uz', coalesce(dd.name_uz, ''),
        'name_uzc', coalesce(dd.name_uzc, ''),
        'state', dd.state,
        'portions', dd.portions,
        'grams', dd.grams
      ) order by dd.grams desc, dd.dish_id), '[]'::jsonb)
      from dd
      where dd.d = days.d
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object('ingredient_id', nd.ingredient_id, 'quantity', nd.quantity)
        order by nd.ingredient_id), '[]'::jsonb)
      from nd
      where nd.d = days.d
    )
  from (select distinct rc.d from rc) days
  order by days.d;
$$;

revoke all on function private.cost_compute(date, date) from public, anon, authenticated;

-- ---------- 11. telegram_menu_costs (0042 §8) ----------
-- The 0042 body (never redefined since; CREATE OR REPLACE, same signature, outputs, security and grants); a level's day
-- cost needs a full day by the rule of 9b instead of "at least meals_per_day dishes".
create or replace function public.telegram_menu_costs(p_cycle_day int)
returns table (
  variant_id uuid,
  price_per_day bigint,
  meals_per_day int,
  items int,
  missing int,
  cost bigint,
  margin bigint,
  margin_pct numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with costs as materialized (
    select r.dish_id, case when r.state = 'ok' then r.batch_cost end as batch_cost, r.batch_output_g
    from private.tech_card_rows() r
  ),
  it as (
    select
      mi.variant_id,
      count(*)::int as items,
      count(*) filter (where c.batch_cost is null)::int as missing,
      sum(private.cost_of_grams(c.batch_cost, c.batch_output_g, mi.weight_g)) as cost
    from public.menu_items mi
    left join costs c on c.dish_id = mi.dish_id
    where mi.cycle_day = p_cycle_day
    group by mi.variant_id
  ),
  lv as (
    select
      v.id,
      v.price_per_day,
      v.meals_per_day,
      coalesce(it.items, 0) as items,
      coalesce(it.missing, 0) as missing,
      case
        when it.items > 0 and it.missing = 0 and private.menu_day_full(v.id, p_cycle_day, v.meals_per_day) then it.cost
      end as day_cost
    from public.program_variants v
    left join it on it.variant_id = v.id
  )
  select
    lv.id,
    lv.price_per_day::bigint,
    lv.meals_per_day,
    lv.items,
    lv.missing,
    private.uzs(lv.day_cost),
    private.uzs(lv.price_per_day - lv.day_cost),
    case when lv.price_per_day > 0 and lv.day_cost is not null
      then round((lv.price_per_day - lv.day_cost) * 100 / lv.price_per_day, 1) end
  from lv
  where p_cycle_day between 1 and 30;
$$;

revoke all on function public.telegram_menu_costs(int) from public, anon, authenticated;
grant execute on function public.telegram_menu_costs(int) to service_role;
