-- Trimming loss per ingredient (docs/plans/review-high-fixes.md, slice 7).
--
-- A tech card's line holds net grams: what goes into the pot after peeling, boning and cleaning. Until now the shopping
-- list, the food cost and the "used" of the Usage tab took that net weight for the weight bought. An ingredient now
-- carries the share of its purchased weight that trimming takes away, and those figures use the gross weight:
-- gross = net / (1 - loss_pct / 100).
--
-- Additive: one column with a default, one new function, five functions replaced with the same signature, outputs,
-- security and grants. No row is updated or deleted, nothing is dropped. Every ingredient starts at 0, and with 0
-- private.gross_qty gives back the very number it was given, so every figure stays what it was
-- (supabase/local-test/ingredient_trimming_loss.test.sql compares them with the bodies from before this migration).
--
--   1. public.ingredients.loss_pct, written by whoever edits ingredients today (the table's policies of 0022).
--   2. private.gross_qty(net, loss_pct): the rule, once.
--   3-7. The five functions that turn a card's lines into a quantity to buy or a cost.
--
-- What stays net, on purpose: nutrition (private.line_grams, tech_card_nutrition and its preview: what is eaten),
-- dish_compositions and program_ingredients (only the order of the names, by what is on the plate; they give no
-- quantity and no cost), and tech_card_recipes (what the cook weighs).
--
-- Stored days (cost_days and its two tables, 0038) are not recalculated: a loss set today counts from the next day that
-- is recorded, as a price does. Only redo_cost_day, when the owner asks for it, records the latest day anew.

-- ---------- 1. the column ----------
alter table public.ingredients
  add column loss_pct numeric not null default 0,
  add constraint ingredients_loss_pct_range check (loss_pct >= 0 and loss_pct < 95);

comment on column public.ingredients.loss_pct is
  'Percent of the purchased weight lost in trimming. Gross = net / (1 - loss_pct / 100): private.gross_qty.';

grant insert (loss_pct) on table public.ingredients to authenticated;
grant update (loss_pct) on table public.ingredients to authenticated;

-- ---------- 2. private.gross_qty ----------
-- The quantity to buy for a net one, in the same unit. A loss of 0 returns the quantity itself, untouched. Multiplied
-- before it is divided, so an exact answer stays exact (0.7 kg at 30 % is 1 kg, not 1.0000000001, which the shopping
-- list would round up).
create or replace function private.gross_qty(p_net numeric, p_loss_pct numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_loss_pct = 0 then p_net else p_net * 100 / (100 - p_loss_pct) end;
$$;

revoke all on function private.gross_qty(numeric, numeric) from public;

-- ---------- 3. private.tech_card_rows (0023) ----------
-- The 0023 body, never redefined since; a line's cost is the cost of its gross quantity. dish_costs, ration_costs,
-- telegram_menu_costs and cost_compute (the stored ration costs) all read a batch's cost from here.
create or replace function private.tech_card_rows()
returns table (
  dish_id uuid,
  state text,
  lines int,
  batch_output_g int,
  batch_cost numeric,
  missing_prices int,
  bad_units int,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.dish_id,
    case
      when count(l.id) = 0 then 'empty'
      when count(l.id) filter (where x.qty is null) > 0 then 'unit'
      when count(l.id) filter (where i.usual_price is null) > 0 then 'price'
      else 'ok'
    end,
    count(l.id)::int,
    c.batch_output_g,
    case
      when count(l.id) > 0 and count(l.id) filter (where x.cost is null) = 0 then sum(x.cost)
    end,
    count(l.id) filter (where x.qty is not null and i.usual_price is null)::int,
    count(l.id) filter (where x.qty is null)::int,
    c.updated_at
  from public.tech_cards c
  left join public.tech_card_lines l on l.dish_id = c.dish_id
  left join public.ingredients i on i.id = l.ingredient_id
  left join lateral (
    select
      private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty,
      -- 0058: what is bought for the line, not what stays after trimming.
      private.line_cost(private.gross_qty(l.quantity, i.loss_pct), l.unit, i.unit, i.pieces_per_unit, i.usual_price) as cost
  ) x on true
  group by c.dish_id, c.batch_output_g, c.updated_at;
$$;

revoke all on function private.tech_card_rows() from public, anon, authenticated;

-- ---------- 4. private.cost_compute (0038 §3a) ----------
-- The 0046 body; o_needs (what a day used, stored by record_cost_day and read live by ingredient_usage) is gross, so it
-- compares with what was bought. o_levels follows from tech_card_rows; o_dishes keeps the cooked grams.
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
    -- 0058: the purchased weight; the loss is one value per ingredient, so it is applied once, to the day's sum.
    select dd.d, l.ingredient_id,
      round(private.gross_qty(sum(dd.grams * q.qty / dd.batch_output_g), i.loss_pct), 6) as quantity
    from dd
    join public.tech_card_lines l on l.dish_id = dd.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) q
    where dd.state in ('ok', 'price')
    group by dd.d, l.ingredient_id, i.loss_pct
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

-- ---------- 5. private.ration_needs (0023) ----------
-- The 0023 body, never redefined since; needs are gross: the shopping lists (shopping_list_body) read them.
create or replace function private.ration_needs(p_from date, p_to date, p_statuses text[], p_cancelled boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_anchor date := private.cycle_anchor();
  v_result jsonb;
begin
  with rc as materialized (
    select r.variant_id, r.day, r.rations, private.cycle_day(r.day, v_anchor) as cycle_day
    from private.ration_counts(p_from, p_to, p_statuses, p_cancelled) r
  ),
  menu as materialized (
    select rc.rations, mi.dish_id, mi.weight_g
    from rc
    join public.menu_items mi on mi.variant_id = rc.variant_id and mi.cycle_day = rc.cycle_day
  ),
  demand as (
    select m.dish_id, sum(m.rations)::bigint as portions, sum(m.rations::bigint * m.weight_g)::bigint as grams
    from menu m
    group by m.dish_id
  ),
  states as materialized (
    select * from private.tech_card_rows()
  ),
  dd as materialized (
    select dm.dish_id, dm.portions, dm.grams, coalesce(s.state, 'none') as state
    from demand dm
    left join states s on s.dish_id = dm.dish_id
  ),
  needs as (
    -- 0058: the purchased weight; the loss is one value per ingredient, so it is applied once, to the sum.
    select l.ingredient_id, private.gross_qty(sum(dd.grams * x.qty / c.batch_output_g), i.loss_pct) as quantity
    from dd
    join public.tech_cards c on c.dish_id = dd.dish_id
    join public.tech_card_lines l on l.dish_id = dd.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) x
    where dd.state in ('ok', 'price')
    group by l.ingredient_id, i.loss_pct
  )
  select jsonb_build_object(
    'rations', (select coalesce(sum(rc.rations), 0)::int from rc),
    'no_menu_rations', (
      select coalesce(sum(rc.rations), 0)::int
      from rc
      where not exists (
        select 1 from public.menu_items mi where mi.variant_id = rc.variant_id and mi.cycle_day = rc.cycle_day
      )
    ),
    'dishes', (select count(*)::int from dd),
    'counted_dishes', (select count(*)::int from dd where dd.state in ('ok', 'price')),
    'needs', (
      select coalesce(jsonb_agg(jsonb_build_object('ingredient_id', n.ingredient_id, 'quantity', n.quantity)), '[]'::jsonb)
      from needs n
    ),
    'uncounted', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'dish_id', dd.dish_id,
        'name_ru', d.name_ru,
        'name_uz', d.name_uz,
        'name_uzc', d.name_uzc,
        'state', dd.state,
        'portions', dd.portions,
        'grams', dd.grams
      ) order by dd.grams desc, dd.dish_id), '[]'::jsonb)
      from dd
      left join public.dishes d on d.id = dd.dish_id
      where dd.state not in ('ok', 'price')
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function private.ration_needs(date, date, text[], boolean) from public, anon, authenticated;

-- ---------- 6. public.ingredient_price_moves (0038) ----------
-- The 0049 body; the effect of a price change on a ration counts the gross quantity, as the ration's cost does.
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
      -- 0058: the purchased weight, as the ration's cost counts it.
      private.gross_qty(sum(mi.weight_g * q.qty / c.batch_output_g), i.loss_pct) as qty,
      bool_or(q.qty is null) as unconvertible
    from public.menu_items mi
    join public.tech_cards c on c.dish_id = mi.dish_id
    join public.tech_card_lines l on l.dish_id = mi.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) q
    where mi.variant_id in (select levels.id from levels)
      and mi.cycle_day <= v_len
      and l.ingredient_id in (select per.ingredient_id from per)
    group by l.ingredient_id, i.loss_pct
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

-- ---------- 7. public.tech_card_cost_preview (0023) ----------
-- The 0023 body, never redefined since; the editor's line costs are what tech_card_rows will say once saved.
create or replace function public.tech_card_cost_preview(p_batch_output_g int, p_portion_g int, p_lines jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_ing public.ingredients;
  v_ing_id uuid;
  v_qty numeric;
  v_cost numeric;
  v_problem text;
  v_out jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_complete boolean := true;
  v_batch int := case when p_batch_output_g between 1 and 1000000 then p_batch_output_g end;
  v_portion int := case when p_portion_g between 1 and 100000 then p_portion_g end;
begin
  if not private.can_handle_stock() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 100 then
    raise exception 'bad_request' using errcode = '22023';
  end if;

  for v_item in select l.value from jsonb_array_elements(p_lines) with ordinality as l(value, ord) order by l.ord loop
    v_problem := null;
    v_cost := null;
    v_ing := null;
    v_ing_id := null;
    v_qty := null;
    if jsonb_typeof(v_item.value) = 'object' then
      begin
        v_ing_id := (v_item.value ->> 'ingredient_id')::uuid;
      exception
        when invalid_text_representation then
          v_ing_id := null;
      end;
      begin
        v_qty := (v_item.value ->> 'quantity')::numeric;
      exception
        when invalid_text_representation or numeric_value_out_of_range then
          v_qty := null;
      end;
    end if;
    if v_ing_id is not null then
      select * into v_ing from public.ingredients i where i.id = v_ing_id;
    end if;

    if v_ing.id is null then
      v_problem := 'ingredient';
    -- 'NaN' and 'Infinity' sort above every number, so the upper bound refuses them too.
    elsif v_qty is null or v_qty <= 0 or v_qty > 1000000 or v_qty <> round(v_qty, 3) then
      v_problem := 'quantity';
    elsif private.to_purchase_qty(v_qty, v_item.value ->> 'unit', v_ing.unit, v_ing.pieces_per_unit) is null then
      v_problem := 'unit';
    elsif v_ing.usual_price is null then
      v_problem := 'price';
    else
      -- 0058: what is bought for the line, not what stays after trimming.
      v_cost := private.line_cost(
        private.gross_qty(v_qty, v_ing.loss_pct), v_item.value ->> 'unit', v_ing.unit, v_ing.pieces_per_unit, v_ing.usual_price
      );
      if private.uzs(v_cost) is null then
        -- Beyond any real cost (a million pieces at the largest price): a quantity to check, not a figure.
        v_problem := 'quantity';
        v_cost := null;
      else
        v_total := v_total + v_cost;
      end if;
    end if;

    if v_cost is null then
      v_complete := false;
    end if;
    v_out := v_out || jsonb_build_object('cost', private.uzs(v_cost), 'problem', v_problem);
  end loop;

  if jsonb_array_length(v_out) = 0 or v_batch is null or private.uzs(v_total) is null then
    v_complete := false;
  end if;

  return jsonb_build_object(
    'lines', v_out,
    'batch_cost', case when v_complete then private.uzs(v_total) end,
    'cost_100', case when v_complete then private.uzs(private.cost_of_grams(v_total, v_batch, 100)) end,
    'cost_portion', case when v_complete and v_portion is not null
      then private.uzs(private.cost_of_grams(v_total, v_batch, v_portion)) end,
    'complete', v_complete
  );
end;
$$;

revoke all on function public.tech_card_cost_preview(int, int, jsonb) from public, anon;
grant execute on function public.tech_card_cost_preview(int, int, jsonb) to authenticated;
