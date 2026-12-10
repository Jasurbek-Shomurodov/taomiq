-- Three fixes of the cost history (0037 price history, 0038 daily record) after its code review.
-- Plan: docs/plans/cost-history.md, "As built (fixes, 0039)".
--
--   A. Holes behind the latest stored day are filled. The catch-up of 0038 resumed after the latest stored day, so a day
--      skipped because its month was closed stayed empty for ever, even after reopen_finance_month, while Finance and
--      Usage called it "not recorded yet". It now stores every day without a record after the later of the day before
--      the record began and the last closed day, up to yesterday.
--   B. ingredient_price_moves said "not on the menu" for an ingredient that is on a menu dish's tech card in a unit that
--      cannot be converted to its purchase unit, and left such lines out of the effect on a ration silently.
--   C. A price history row carried no unit, so 10 000 per kg → 500 per piece read as −95 %.
--
-- Additive, with ONE BACKFILL UPDATE OF NEW COLUMNS and THREE REPLACED FUNCTIONS. No table, column, row (but the
-- backfill below), policy, grant or constraint is dropped or changed; no type changes:
--   1. New columns on public.ingredient_price_changes (all nullable or with a constant default, so existing rows stay
--      valid), each a snapshot of the ingredient when the row was written:
--        unit, pieces_per_unit          the unit new_price is per (kg, l, pcs, pack) and, for a pack, how many pieces it
--                                       holds; null only on a row written without the trigger (never by the app)
--        unit_changed                   (not null, default false) the row's price is per another unit than the price
--                                       before it, so the two cannot be compared. Only when there was a price before
--                                       (a price set for the first time compares with nothing). A pack counts as another
--                                       unit when its number of pieces changed; for kg, l and pcs pieces_per_unit does
--                                       not change what the price is per, so a change of it alone is no unit change
--        old_unit, old_pieces_per_unit  the unit the price before was per; set only when unit_changed (null: the same
--                                       as unit and pieces_per_unit)
--      A row with unit_changed and old_price null is a change of the unit alone: the price did not change, only what it
--      is per (the 0037 check old_price <> new_price forbids repeating it), so the price before is new_price per
--      old_unit. Checks keep this unambiguous: old_unit only on such rows, never on an opening row, and a unit-only row
--      always has a new_price.
--   2. New private.same_price_unit(unit, pieces, unit, pieces): whether two prices are per the same unit (a pack also
--      needs the same number of pieces).
--   3. private.log_ingredient_price (0037, the trigger function) replaced: it fills the new columns, and marks a price
--      change that comes with a unit change (unit_changed, old_unit, old_pieces_per_unit).
--   4. New trigger ingredients_unit_history on public.ingredients (after update of unit, pieces_per_unit), the same
--      function: writes one row when the unit alone changes while a price is set (unit_changed, old_price null). A save
--      that changes the price and the unit together is written once, by ingredients_price_history (0037).
--   5. private.record_cost_days_at (0038) replaced (same argument, same result keys): it finds the earliest day without
--      a record after greatest(the record's first day − 1, private.finance_locked_through()) and stores every day
--      without a record from there up to yesterday (late by the 03:00 rule of 0038, so a filled hole is marked late),
--      at most 62 a call (more: whether days are left): yesterday first when it is missing, then the oldest gaps. Days up to the last closed day are still never written;
--      skipped_closed now names the first and the last day without a record in the closed months on or after the
--      record's first day (null when there is none), every call while such days exist. Idempotent and safe twice at
--      once (the same advisory lock). redo_cost_day (0038) is not changed: it still re-records the stored day with the
--      greatest date, never a hole filled later.
--   6. public.ingredient_price_moves (0038) replaced (same arguments, every result key kept, new keys added):
--        on_menu                  now true when any line of a menu dish's tech card uses the ingredient, whether or not
--                                 its quantity converts to the purchase unit
--        change, change_pct       also null when the unit changed between price_before and price_after
--        ration_effect            also null when a line cannot be converted, or the unit changed (in the period or
--                                 since: the price after must be per the ingredient's unit now, which the tech cards
--                                 convert to)
--        new: unit_before, pieces_per_unit_before   the unit price_before is per
--             unit_after, pieces_per_unit_after     the unit price_after is per (unit stays the unit now)
--             unit_changed                          both prices are known and per different units
--             effect_unknown_reason                 null when the effect is known or the ingredient is not on the menu;
--                                                   else, the first that holds: no_price (no price before or
--                                                   after), unit_changed, or unconvertible (a tech card line in a
--                                                   unit that cannot be converted)
--   7. Backfill (the one UPDATE, of the new columns only, on the rows where they are null): every existing row gets
--      unit and pieces_per_unit from the ingredient as it is now. Production has kept the history only since 0037
--      (the same day), so that is the unit those rows were per. The append-only guard of 0037
--      (ingredient_price_changes_guard) is switched off for this one statement and on again at once, the three in one
--      do-block so they are atomic however the file is run (as 0016 does for its backfill, here in a block); it is not changed, and no client can update the table at all.
--
-- ingredient_price_last_changed (0037) is not changed: it gives a date per ingredient, no price; a unit change counts as
-- a change there, as it should.
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0037 and 0038: the role check is the first statement of each public function.

-- ---------- 1. the unit of each price history row ----------
alter table public.ingredient_price_changes
  add column unit text check (unit is null or unit in ('kg', 'l', 'pcs', 'pack')),
  add column pieces_per_unit int check (pieces_per_unit is null or (pieces_per_unit between 1 and 100000)),
  add column unit_changed boolean not null default false,
  add column old_unit text check (old_unit is null or old_unit in ('kg', 'l', 'pcs', 'pack')),
  add column old_pieces_per_unit int check (old_pieces_per_unit is null or (old_pieces_per_unit between 1 and 100000)),
  add constraint ingredient_price_changes_old_unit
    check (unit_changed = (old_unit is not null) and (unit_changed or old_pieces_per_unit is null)),
  add constraint ingredient_price_changes_unit_change
    check (not unit_changed or (not opening and unit is not null and (old_price is not null or new_price is not null)));

-- ---------- 2. same_price_unit ----------
create or replace function private.same_price_unit(p_unit_a text, p_pieces_a int, p_unit_b text, p_pieces_b int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_unit_a is not distinct from p_unit_b
    and (p_unit_a is distinct from 'pack' or p_pieces_a is not distinct from p_pieces_b);
$$;

revoke all on function private.same_price_unit(text, int, text, int) from public, anon, authenticated;

-- ---------- 3. the trigger function ----------
-- ingredients_price_history (0037; after insert, and after update of usual_price): one row when an ingredient is added
-- with a price or its price really changes, with the unit it is per, marked unit_changed when the unit changed with it.
-- ingredients_unit_history (below; after update of unit, pieces_per_unit): one row when the unit alone changes while a
-- price is set (old_price null, unit_changed). An UPDATE that names the price and the unit fires both; only one writes.
-- The actor is the signed-in user (null for the server's secret key or a migration); the name is the staff display
-- name only, '' when there is none: never an email (managers read this table).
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
  v_price_moved boolean := false;
  v_unit_moved boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.usual_price is null then
      return null;
    end if;
  else
    v_price_moved := new.usual_price is distinct from old.usual_price;
    -- What the price is per changed, while there was a price to compare with.
    v_unit_moved := old.usual_price is not null
      and not private.same_price_unit(old.unit, old.pieces_per_unit, new.unit, new.pieces_per_unit);
    if tg_name = 'ingredients_unit_history' then
      if v_price_moved or not v_unit_moved or new.usual_price is null then
        return null;
      end if;
    elsif not v_price_moved then
      return null;
    end if;
  end if;

  if v_uid is not null then
    select u.id, coalesce(btrim(s.name), '')
      into v_actor, v_name
    from auth.users u
    left join public.staff s on s.user_id = u.id
    where u.id = v_uid;
  end if;

  insert into public.ingredient_price_changes (
    ingredient_id, old_price, new_price, changed_by, changed_by_name,
    unit, pieces_per_unit, unit_changed, old_unit, old_pieces_per_unit
  )
  values (
    new.id,
    -- A change of the unit alone keeps the price: old_price null (it would equal new_price), unit_changed says why.
    case when tg_op = 'UPDATE' and v_price_moved then old.usual_price end,
    new.usual_price,
    v_actor,
    left(coalesce(v_name, ''), 320),
    new.unit,
    new.pieces_per_unit,
    v_unit_moved,
    case when v_unit_moved then old.unit end,
    case when v_unit_moved then old.pieces_per_unit end
  );
  return null;
end;
$$;

revoke all on function private.log_ingredient_price() from public, anon, authenticated;

-- ---------- 4. the unit trigger ----------
create trigger ingredients_unit_history
  after update of unit, pieces_per_unit on public.ingredients
  for each row execute function private.log_ingredient_price();

-- ---------- 5. record_cost_days_at: fill every day without a record ----------
-- The catch-up as of p_now (the public function passes now(); the local tests pass other moments). Every finished
-- Tashkent day without a record after greatest(the record's first day − 1, the last closed day), oldest first, up to
-- yesterday (never the running day): a day missed by a night that did not run, or left out while its month was closed
-- and reopened since. At most 62 a call (more: whether days are left): yesterday first when it is missing (on time by
-- the usual rule), then the oldest gaps, so a long backlog never delays the night's own day; recorded lists the days in
-- that order. A day is late when recorded at or after 03:00 of
-- its next day, so a hole filled later is late. Days up to the last closed day are never written; skipped_closed names
-- the first and the last of them without a record (on or after the record's first day), or null.
-- The advisory lock makes a second caller wait, then find the days stored.
create or replace function private.record_cost_days_at(p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_last date := (p_now at time zone 'Asia/Tashkent')::date - 1;
  v_start date;
  v_locked date;
  v_floor date;
  v_day date;
  v_skipped jsonb;
  v_late boolean;
  v_done jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('taomiq.cost_days'));

  select s.first_day into v_start from private.cost_record_start s;
  v_start := coalesce(v_start, (select min(c.day) from public.cost_days c), v_last + 1);
  v_locked := private.finance_locked_through();
  -- greatest() skips a null: no closed month, the floor is the day before the record began.
  v_floor := greatest(v_start - 1, v_locked);

  if v_locked is not null and v_start <= least(v_locked, v_last) then
    select case when count(*) > 0 then jsonb_build_object('from', min(g.d)::date, 'to', max(g.d)::date) end
      into v_skipped
    from generate_series(v_start, least(v_locked, v_last), interval '1 day') as g(d)
    where not exists (select 1 from public.cost_days c where c.day = g.d::date);
  end if;

  for v_day in
    select g.d::date
    from generate_series(v_floor + 1, v_last, interval '1 day') as g(d)
    where not exists (select 1 from public.cost_days c where c.day = g.d::date)
    -- Yesterday, the night's own day, first (so a long backlog never pushes it out), then the oldest gaps.
    order by g.d::date = v_last desc, g.d
    limit 62
  loop
    v_late := p_now >= (((v_day + 1)::timestamp + interval '3 hours') at time zone 'Asia/Tashkent');
    if private.record_cost_day(v_day, v_late) then
      v_done := v_done || jsonb_build_object('day', v_day, 'late', v_late);
    end if;
  end loop;

  return jsonb_build_object(
    'recorded', v_done,
    'through', (select max(c.day) from public.cost_days c),
    'more', exists (
      select 1
      from generate_series(v_floor + 1, v_last, interval '1 day') as g(d)
      where not exists (select 1 from public.cost_days c where c.day = g.d::date)
    ),
    'skipped_closed', v_skipped
  );
end;
$$;

revoke all on function private.record_cost_days_at(timestamptz) from public, anon, authenticated;

-- ---------- 6. ingredient_price_moves ----------
-- The usual-price changes of p_from .. p_to (Tashkent days, at most 366), one row per ingredient that changed (opening
-- rows of 0037 are not changes), largest rise first. Owners and managers.
--   { from, to,
--     moves: [{ ingredient_id, name_ru, name_uz, name_uzc, category_id, unit (the ingredient's unit now), archived,
--               changes          how many changes in the period
--               price_before     the price when the period began (the price before its first change; null: none)
--               unit_before, pieces_per_unit_before   (0039) what price_before is per
--               price_after      the price after its last change in the period (null: cleared)
--               unit_after, pieces_per_unit_after     (0039) what price_after is per
--               unit_changed     (0039) both prices are known and per different units: they cannot be compared
--               change           price_after − price_before (null when either is null or the unit changed)
--               change_pct       change × 100 / price_before, one decimal (null when change is)
--               last_changed_at, last_changed_by_name
--               on_menu          a line of a tech card of a dish on an active level's 30-day menu uses the ingredient
--                                (0039: whether or not its quantity converts to the purchase unit)
--               ration_effect    the owner only (null for a manager): what the change adds to one ration-day on
--                                average over the active levels' menu days, at today's recipes and menu, whole UZS;
--                                null when the change is unknown, a menu line cannot be converted to the purchase
--                                unit, or price_after is not per the ingredient's unit now
--               effect_unknown_reason  (0039) why there is no effect for an ingredient on the menu, the first that
--                                holds: no_price (no price before or after), unit_changed (in the period, or since)
--                                or unconvertible; null
--                                when the effect is known (for a manager: could be worked out) or it is not on the
--                                menu }] }
-- Errors: not_allowed 42501 · bad_period 22023.
create or replace function public.ingredient_price_moves(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  if not private.can_handle_stock() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'bad_period' using errcode = '22023';
  end if;
  v_owner := private.is_owner();

  with ch as materialized (
    -- Each change with the price before it and what each price is per. A row without a unit (never written by the
    -- trigger) is taken as per the ingredient's unit now.
    select
      c.id,
      c.ingredient_id,
      c.changed_at,
      c.changed_by_name,
      c.new_price,
      case when c.unit_changed and c.old_price is null then c.new_price else c.old_price end as before_price,
      case when c.unit is null then i.unit else coalesce(c.old_unit, c.unit) end as before_unit,
      case
        when c.unit is null then i.pieces_per_unit
        when c.old_unit is not null then c.old_pieces_per_unit
        else c.pieces_per_unit
      end as before_pieces,
      coalesce(c.unit, i.unit) as after_unit,
      case when c.unit is null then i.pieces_per_unit else c.pieces_per_unit end as after_pieces
    from public.ingredient_price_changes c
    join public.ingredients i on i.id = c.ingredient_id
    where not c.opening
      and c.changed_at >= (p_from::timestamp at time zone 'Asia/Tashkent')
      and c.changed_at < ((p_to + 1)::timestamp at time zone 'Asia/Tashkent')
  ),
  per as materialized (
    select
      ch.ingredient_id,
      count(*)::int as changes,
      (array_agg(ch.before_price order by ch.changed_at, ch.id))[1] as price_before,
      (array_agg(ch.before_unit order by ch.changed_at, ch.id))[1] as unit_before,
      (array_agg(ch.before_pieces order by ch.changed_at, ch.id))[1] as pieces_before,
      (array_agg(ch.new_price order by ch.changed_at desc, ch.id desc))[1] as price_after,
      (array_agg(ch.after_unit order by ch.changed_at desc, ch.id desc))[1] as unit_after,
      (array_agg(ch.after_pieces order by ch.changed_at desc, ch.id desc))[1] as pieces_after,
      max(ch.changed_at) as last_at,
      (array_agg(ch.changed_by_name order by ch.changed_at desc, ch.id desc))[1] as last_by
    from ch
    group by ch.ingredient_id
  ),
  levels as materialized (
    select v.id
    from public.program_variants v
    join public.programs p on p.id = v.program_id
    where v.active and p.active
  ),
  menu_days as (
    select count(*)::numeric as n
    from (
      select distinct mi.variant_id, mi.cycle_day
      from public.menu_items mi
      where mi.variant_id in (select levels.id from levels)
    ) z
  ),
  -- Every menu line of each changed ingredient: on the menu whatever its unit; the quantity only when every line
  -- converts to the purchase unit.
  uq as (
    select
      l.ingredient_id,
      sum(mi.weight_g * q.qty / c.batch_output_g) as qty,
      bool_or(q.qty is null) as unconvertible
    from public.menu_items mi
    join public.tech_cards c on c.dish_id = mi.dish_id
    join public.tech_card_lines l on l.dish_id = mi.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) q
    where mi.variant_id in (select levels.id from levels)
      and l.ingredient_id in (select per.ingredient_id from per)
    group by l.ingredient_id
  ),
  mv0 as (
    select
      per.*,
      per.price_before is not null and per.price_after is not null
        and not private.same_price_unit(per.unit_before, per.pieces_before, per.unit_after, per.pieces_after)
        as unit_changed,
      not private.same_price_unit(per.unit_after, per.pieces_after, i.unit, i.pieces_per_unit) as unit_since,
      uq.ingredient_id is not null as on_menu,
      case when not coalesce(uq.unconvertible, true) then uq.qty end as qty,
      coalesce(uq.unconvertible, false) as unconvertible,
      (select n from menu_days) as days_n
    from per
    join public.ingredients i on i.id = per.ingredient_id
    left join uq on uq.ingredient_id = per.ingredient_id
  ),
  mv as (
    select
      mv0.*,
      case when not mv0.unit_changed then mv0.price_after - mv0.price_before end as change
    from mv0
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'moves', coalesce(jsonb_agg(jsonb_build_object(
      'ingredient_id', i.id,
      'name_ru', i.name_ru,
      'name_uz', i.name_uz,
      'name_uzc', i.name_uzc,
      'category_id', i.category_id,
      'unit', i.unit,
      'archived', i.archived_at is not null,
      'changes', mv.changes,
      'price_before', mv.price_before,
      'unit_before', mv.unit_before,
      'pieces_per_unit_before', mv.pieces_before,
      'price_after', mv.price_after,
      'unit_after', mv.unit_after,
      'pieces_per_unit_after', mv.pieces_after,
      'unit_changed', mv.unit_changed,
      'change', mv.change,
      'change_pct', case when mv.change is not null then round(mv.change::numeric * 100 / mv.price_before, 1) end,
      'last_changed_at', mv.last_at,
      'last_changed_by_name', mv.last_by,
      'on_menu', mv.on_menu,
      'ration_effect', case when v_owner and mv.change is not null and not mv.unit_since and mv.qty is not null
        and mv.days_n > 0 then private.uzs(mv.change * mv.qty / mv.days_n) end,
      'effect_unknown_reason', case
        when not mv.on_menu then null
        -- A missing price first: with no price before or after there is nothing to compare, whatever the units.
        when mv.price_before is null or mv.price_after is null then 'no_price'
        when mv.unit_changed or mv.unit_since then 'unit_changed'
        when mv.change is null then 'no_price'
        when mv.unconvertible then 'unconvertible'
      end
    ) order by
      (case when mv.change is not null then mv.change::numeric * 100 / mv.price_before end) desc nulls last,
      mv.change desc nulls last,
      mv.last_at desc,
      i.id), '[]'::jsonb)
  )
  into v_result
  from mv
  join public.ingredients i on i.id = mv.ingredient_id;

  return v_result;
end;
$$;

revoke all on function public.ingredient_price_moves(date, date) from public, anon;
grant execute on function public.ingredient_price_moves(date, date) to authenticated;

-- ---------- 7. backfill: the unit of the rows written before this migration ----------
-- The one UPDATE: the two new snapshot columns, only where they are still null. The append-only guard is off for this
-- statement only (the table's owner, inside the migration) and on again at once, all three in one block, so they are
-- atomic however the file is run (a failure undoes the block and the guard stays on).
do $$
begin
  alter table public.ingredient_price_changes disable trigger ingredient_price_changes_guard;

  update public.ingredient_price_changes c
  set unit = i.unit,
      pieces_per_unit = i.pieces_per_unit
  from public.ingredients i
  where i.id = c.ingredient_id
    and c.unit is null
    and c.pieces_per_unit is null;

  alter table public.ingredient_price_changes enable trigger ingredient_price_changes_guard;
end;
$$;
