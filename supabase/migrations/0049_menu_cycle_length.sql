-- An editable menu cycle length instead of a fixed 30 days (docs/plans/menu-cycle-length.md).
--
-- Additive: no table, column, row, constraint, policy or grant is dropped; no DELETE, UPDATE or TRUNCATE of existing
-- rows; no settings row is inserted (a missing cycle_days reads as 30, so nothing changes until the owner saves a
-- length). The length is 1..30 here, within the cycle_day checks of 0001 / 0038 / 0046 (1..30), which stay as they
-- are. 0052_menu_cycle_sixty.sql widens those checks and raises the cap to 60 (§2, §3 and §5 again); it waits on its
-- own yes, as it drops and re-adds the three checks.
--   1. (none: the cycle-day checks stay 1..30 until 0052)
--   2. Settings key cycle_days (a JSON number, a whole number of days 1..30) with its own value check, trigger
--      settings_check_cycle_days (0041 / 0046's pattern: one key, bad_setting 23514). Public read like every
--      non-finance, non-telegram key (0001, 0015, 0026). Written by the owner only: the settings policy (0003) for a
--      direct write, set_menu_cycle (5) otherwise. The audit trigger of 0019 records it like every key, and the Telegram
--      change notice of 0042 passes it on (src/lib/telegram/render.ts names it). No row is inserted.
--   3. New private.cycle_days(): the stored length, or 30 when it is missing or not a whole number 1..30 (the site's
--      fallback, DEFAULT_CYCLE_DAYS in src/lib/data/types.ts).
--   4. New private.cycle_day(date, date, int): the cycle day of a date for an anchor and a length (immutable).
--      private.cycle_day(date, date) (0023 §4, never redefined since; same signature, result and grants; IMMUTABLE →
--      STABLE, as it now reads the setting): the cycle day by the stored length. Every caller follows without a change of
--      its own: private.ration_needs (0023), private.cost_compute (0046 §10), private.record_cost_day (0038),
--      public.telegram_queue_menu (0042). A cycle day is now 1..cycle_days, so they read only the days in the cycle.
--   5. New public.set_menu_cycle(p_days int) returns jsonb, security definer, executable by authenticated only, the
--      owner only (not_allowed, 42501): sets cycle_days to p_days (invalid_cycle, 22023, outside 1..30) and moves
--      cycle_anchor so the date today (Tashkent) keeps its cycle day when that day is within the new length, else
--      today becomes day 1; tomorrow on follows the new length. Both rows in one call, under one advisory lock. A
--      length equal to the stored one changes nothing. Answers { days, anchor, today_day, previous_days,
--      previous_today_day }. Shortening deletes nothing: the menu_items / menu_skips rows of the days past the new
--      length stay, out of the cycle, and come back when the cycle is lengthened again.
--   6. Functions that read a day's menu without going through a date, redefined to read only days 1..cycle_days
--      (CREATE OR REPLACE from their latest definition, same signatures, outputs, security and grants; only the
--      cycle logic changes):
--        public.ration_costs(int)                 latest: 0046 §8   the cycle's length instead of 30 days; a day past
--                                                 it is bad_request; menu rows past it are left out
--        public.telegram_menu_costs(int)          latest: 0046 §11  a cycle day 1..cycle_days (was 1..30)
--        public.ingredient_price_moves(date, date) latest: 0039     the average over menu days and the menu lines count
--                                                 the days in the cycle only
--        public.program_ingredients()             latest: 0043 §6   the grams over the days in the cycle only
-- Left as they are: private.menu_day_full (0046), private.check_dish_archive (0046: a dish on a kept day still cannot be
-- archived, so a lengthened cycle never serves an archived dish), private.restore_program_level (0046), the order and
-- cost-history readers (they follow private.cycle_day, 4).
--
-- The Supabase advisor flags security definer functions executable by authenticated; that is intended for
-- set_menu_cycle, which checks the caller itself.

-- ---------- 2. cycle_days: its value check ----------

create or replace function private.check_cycle_days_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key <> 'cycle_days' then
    return new;
  end if;
  -- Checked as text: a whole number written without a fraction or exponent (10, never 10.0 or 1e1).
  if jsonb_typeof(new.value) <> 'number'
     or (new.value #>> '{}') !~ '^[0-9]{1,2}$'
     or (new.value #>> '{}')::int not between 1 and 30 then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  return new;
end;
$$;

revoke all on function private.check_cycle_days_setting() from public;

create trigger settings_check_cycle_days
  before insert or update on public.settings
  for each row execute function private.check_cycle_days_setting();

-- ---------- 3. private.cycle_days ----------
-- The menu cycle's length: the stored cycle_days, else 30 (DEFAULT_CYCLE_DAYS, src/lib/data/types.ts).
create or replace function private.cycle_days()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select (s.value #>> '{}')::int
      from public.settings s
      where s.key = 'cycle_days'
        and jsonb_typeof(s.value) = 'number'
        and (s.value #>> '{}') ~ '^[0-9]{1,2}$'
        and (s.value #>> '{}')::int between 1 and 30
    ),
    30
  );
$$;

revoke all on function private.cycle_days() from public, anon, authenticated;

-- ---------- 4. private.cycle_day ----------

-- Which day of a cycle of p_days days a date is (cycleDayFor in src/lib/data/types.ts).
create or replace function private.cycle_day(p_date date, p_anchor date, p_days int)
returns int
language sql
immutable
set search_path = ''
as $$
  select (((p_date - p_anchor) % p_days) + p_days) % p_days + 1;
$$;

revoke all on function private.cycle_day(date, date, int) from public;

-- The 0023 function (same signature and result), by the stored length instead of 30. STABLE: it reads the setting.
create or replace function private.cycle_day(p_date date, p_anchor date)
returns int
language sql
stable
set search_path = ''
as $$
  select private.cycle_day(p_date, p_anchor, private.cycle_days());
$$;

revoke all on function private.cycle_day(date, date) from public;

-- ---------- 5. public.set_menu_cycle ----------
-- The owner's "Days in the menu cycle" on Kitchen → Menu (src/lib/admin/menu-cycle-actions.ts). Today keeps its cycle
-- day when it is within the new length, else today is day 1: the anchor moves to today - (that day - 1). The menu rows
-- of days past the new length stay (out of the cycle until it is lengthened again).
create or replace function public.set_menu_cycle(p_days int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_old int;
  v_anchor date;
  v_day int;
  v_new_day int;
  v_new_anchor date;
begin
  if not private.is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 30 then
    raise exception 'invalid_cycle' using errcode = '22023';
  end if;

  -- One change at a time: two saves at once would each move the anchor from the same old length.
  perform pg_advisory_xact_lock(hashtext('public.set_menu_cycle'));

  v_old := private.cycle_days();
  v_anchor := private.cycle_anchor();
  v_day := private.cycle_day(v_today, v_anchor, v_old);
  if p_days = v_old then
    return jsonb_build_object(
      'days', v_old, 'anchor', v_anchor, 'today_day', v_day, 'previous_days', v_old, 'previous_today_day', v_day
    );
  end if;

  v_new_day := case when v_day <= p_days then v_day else 1 end;
  v_new_anchor := v_today - (v_new_day - 1);

  insert into public.settings (key, value) values ('cycle_days', to_jsonb(p_days))
  on conflict (key) do update set value = excluded.value;
  if v_new_anchor is distinct from v_anchor then
    insert into public.settings (key, value) values ('cycle_anchor', to_jsonb(to_char(v_new_anchor, 'YYYY-MM-DD')))
    on conflict (key) do update set value = excluded.value;
  end if;

  return jsonb_build_object(
    'days', p_days,
    'anchor', v_new_anchor,
    'today_day', v_new_day,
    'previous_days', v_old,
    'previous_today_day', v_day
  );
end;
$$;

revoke all on function public.set_menu_cycle(int) from public, anon;
grant execute on function public.set_menu_cycle(int) to authenticated;

-- ---------- 6a. public.ration_costs (latest: 0046 §8) ----------
-- The 0046 body; the cycle's length (private.cycle_days) instead of 30 days, a day past it is bad_request, and menu rows
-- of days past it (kept from a longer cycle) are left out.
create or replace function public.ration_costs(p_cycle_day int default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- 0049: the cycle's length, not 30.
  v_len int := private.cycle_days();
  v_days int := case when p_cycle_day is null then v_len else 1 end;
  v_result jsonb;
begin
  if not private.is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_cycle_day is not null and (p_cycle_day < 1 or p_cycle_day > v_len) then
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
    -- 0049: a day past the cycle's length (kept from a longer cycle) is not served.
    where (p_cycle_day is null or mi.cycle_day = p_cycle_day) and mi.cycle_day <= v_len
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

-- ---------- 6b. public.telegram_menu_costs (latest: 0046 §11) ----------
-- The 0046 body; a cycle day 1..cycle_days (was 1..30).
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
  where p_cycle_day between 1 and private.cycle_days();
$$;

revoke all on function public.telegram_menu_costs(int) from public, anon, authenticated;
grant execute on function public.telegram_menu_costs(int) to service_role;

-- ---------- 6c. public.ingredient_price_moves (latest: 0039) ----------
-- The 0039 body; the menu days of the average and the menu lines of an ingredient count the days in the cycle only.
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
  -- 0049: the days in the cycle.
  v_len int := private.cycle_days();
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
        and mi.cycle_day <= v_len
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
      and mi.cycle_day <= v_len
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

-- ---------- 6d. public.program_ingredients (latest: 0043 §6) ----------
-- The 0043 body; the grams are over the days in the cycle only (a kept day past it is not served).
create or replace function public.program_ingredients()
returns table (
  variant_id uuid,
  items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with served as (
    -- Every menu place of an active level of an active program, with a dish the public may see.
    select m.variant_id, m.dish_id, m.weight_g
    from public.menu_items m
    join public.program_variants v on v.id = m.variant_id and v.active
    join public.programs p on p.id = v.program_id and p.active
    join public.dishes d on d.id = m.dish_id and d.active and d.archived_at is null
    -- 0049: the days in the cycle only.
    where m.cycle_day <= private.cycle_days()
  ),
  used as (
    -- Per level and ingredient, the grams over the cycle's days (null when no line can be weighed).
    select
      s.variant_id,
      l.ingredient_id,
      sum(private.line_grams(l.quantity, l.unit, i.piece_weight_g) * s.weight_g / c.batch_output_g) as grams
    from served s
    join public.tech_cards c on c.dish_id = s.dish_id
    join public.tech_card_lines l on l.dish_id = c.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    join public.ingredient_categories k on k.id = i.category_id
    where i.archived_at is null
      and i.show_on_site
      and k.is_food
    group by s.variant_id, l.ingredient_id
  ),
  ranked as (
    select
      u.variant_id,
      i.id as ingredient_id,
      i.name_ru,
      i.name_uz,
      i.name_uzc,
      i.name_en,
      coalesce(i.icon, k.icon) as icon,
      k.id as category_id,
      k.name_ru as category_name_ru,
      k.name_uz as category_name_uz,
      k.name_uzc as category_name_uzc,
      k.name_en as category_name_en,
      k.sort as category_sort,
      (row_number() over (partition by u.variant_id order by u.grams desc nulls last, i.name_ru, i.id))::int as rank
    from used u
    join public.ingredients i on i.id = u.ingredient_id
    join public.ingredient_categories k on k.id = i.category_id
  )
  select
    r.variant_id,
    jsonb_agg(jsonb_build_object(
      'ingredient_id', r.ingredient_id,
      'name_ru', r.name_ru,
      'name_uz', r.name_uz,
      'name_uzc', r.name_uzc,
      'name_en', r.name_en,
      'icon', r.icon,
      'category_id', r.category_id,
      'category_name_ru', r.category_name_ru,
      'category_name_uz', r.category_name_uz,
      'category_name_uzc', r.category_name_uzc,
      'category_name_en', r.category_name_en,
      'category_sort', r.category_sort,
      'rank', r.rank
    ) order by r.rank)
  from ranked r
  group by r.variant_id
  order by r.variant_id;
$$;

revoke all on function public.program_ingredients() from public;
grant execute on function public.program_ingredients() to anon, authenticated;
