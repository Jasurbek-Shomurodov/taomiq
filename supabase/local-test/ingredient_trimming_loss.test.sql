-- Checks of the trimming loss (0058_ingredient_trimming_loss.sql) on the throwaway local Postgres of
-- scripts/test-migrations.sh.
--   A. With every loss at 0, each function 0058 replaced gives exactly (text for text) what its body from before the
--      migration gives: the old bodies are kept below in schema b, over the same data with awkward numbers.
--   B. With a loss, the shopping list, the tech card's cost and its preview, the ration cost, the menu card's cost, the
--      day's record and the effect of a price change use the gross weight; nutrition, the composition and the recipe do not.
--   C. A day stored before the loss was set does not move; the next day stored uses it.
--   D. Who may set it and what it accepts.
-- One transaction, rolled back at the end: nothing stays. A failed check raises and stops the script (ON_ERROR_STOP).
-- Users, dishes and ingredients are made up. Only the last line prints.
\o /dev/null
begin;

create schema t;
create schema b;
grant usage on schema t, b to anon, authenticated, service_role;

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

-- A Tashkent wall-clock moment as timestamptz: t.at(day, '00:10').
create function t.at(p_day date, p_time text)
returns timestamptz
language sql
as $$
  select (p_day::timestamp + p_time::time) at time zone 'Asia/Tashkent';
$$;

-- ---------- the bodies from before 0058 ----------
-- Verbatim (0023, 0046, 0023, 0049, 0023), but for the schema: b.cost_compute and b.ration_needs read b.tech_card_rows.
create or replace function b.tech_card_rows()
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
      private.line_cost(l.quantity, l.unit, i.unit, i.pieces_per_unit, i.usual_price) as cost
  ) x on true
  group by c.dish_id, c.batch_output_g, c.updated_at;
$$;

create or replace function b.cost_compute(p_from date, p_to date)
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
    select * from b.tech_card_rows()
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

create or replace function b.ration_needs(p_from date, p_to date, p_statuses text[], p_cancelled boolean default false)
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
    select * from b.tech_card_rows()
  ),
  dd as materialized (
    select dm.dish_id, dm.portions, dm.grams, coalesce(s.state, 'none') as state
    from demand dm
    left join states s on s.dish_id = dm.dish_id
  ),
  needs as (
    select l.ingredient_id, sum(dd.grams * x.qty / c.batch_output_g) as quantity
    from dd
    join public.tech_cards c on c.dish_id = dd.dish_id
    join public.tech_card_lines l on l.dish_id = dd.dish_id
    join public.ingredients i on i.id = l.ingredient_id
    cross join lateral (select private.to_purchase_qty(l.quantity, l.unit, i.unit, i.pieces_per_unit) as qty) x
    where dd.state in ('ok', 'price')
    group by l.ingredient_id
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

create or replace function b.ingredient_price_moves(p_from date, p_to date)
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

create or replace function b.tech_card_cost_preview(p_batch_output_g int, p_portion_g int, p_lines jsonb)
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
      v_cost := private.line_cost(v_qty, v_item.value ->> 'unit', v_ing.unit, v_ing.pieces_per_unit, v_ing.usual_price);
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

-- A ration_needs result as text, its needs in a fixed order (the function gives them in none).
create function t.needs_text(p_needs jsonb)
returns text
language sql
as $$
  select ((p_needs - 'needs') || jsonb_build_object('needs', (
    select coalesce(jsonb_agg(n order by n ->> 'ingredient_id'), '[]'::jsonb) from jsonb_array_elements(p_needs -> 'needs') n
  )))::text;
$$;

-- The preview's lines: every fixture line, and one of each problem.
create function t.preview_lines()
returns jsonb
language sql
security definer
as $$
  select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'quantity', l.quantity, 'unit', l.unit) order by l.dish_id, l.sort)
    || '[{"ingredient_id":"00000000-0000-0000-0000-00000000e001","quantity":-1,"unit":"g"},
         {"ingredient_id":"00000000-0000-0000-0000-00000000e001","quantity":1,"unit":"pcs"},
         {"ingredient_id":"nobody","quantity":1,"unit":"g"}]'::jsonb
  from public.tech_card_lines l
  where l.dish_id::text like '00000000-0000-0000-0000-00000000d00%';
$$;

-- Every replaced function against its old body, for the days p_from .. p_to. Called as the owner.
create function t.same_as_before(p_from date, p_to date, p_when text)
returns void
language plpgsql
security definer
as $$
declare
  v_new text;
  v_old text;
  v_priced jsonb := (select jsonb_agg(e) from jsonb_array_elements(t.preview_lines()) with ordinality x(e, n) where n <= 6);
begin
  select string_agg(r::text, '|' order by r.dish_id) into v_new from private.tech_card_rows() r;
  select string_agg(r::text, '|' order by r.dish_id) into v_old from b.tech_card_rows() r;
  perform t.check(v_new is not null and v_new = v_old, p_when || ': tech_card_rows');

  select string_agg(r::text, '|' order by r.o_day) into v_new from private.cost_compute(p_from, p_to) r;
  select string_agg(r::text, '|' order by r.o_day) into v_old from b.cost_compute(p_from, p_to) r;
  perform t.check(v_new is not null and v_new = v_old, p_when || ': cost_compute');

  v_new := t.needs_text(private.ration_needs(p_from, p_to, array['paid', 'active']));
  v_old := t.needs_text(b.ration_needs(p_from, p_to, array['paid', 'active']));
  perform t.check(v_new like '%"quantity"%' and v_new = v_old, p_when || ': ration_needs');

  perform t.check(
    public.ingredient_price_moves(p_from, p_to)::text = b.ingredient_price_moves(p_from, p_to)::text,
    p_when || ': ingredient_price_moves'
  );

  -- Once with every kind of problem, once with priced lines only, so the totals are compared too.
  perform t.check(
    public.tech_card_cost_preview(733, 217, t.preview_lines())::text = b.tech_card_cost_preview(733, 217, t.preview_lines())::text,
    p_when || ': tech_card_cost_preview, with problems'
  );
  v_new := public.tech_card_cost_preview(733, 217, v_priced)::text;
  perform t.check(
    (v_new::jsonb ->> 'complete')::boolean and v_new = b.tech_card_cost_preview(733, 217, v_priced)::text,
    p_when || ': tech_card_cost_preview, complete'
  );
end;
$$;

grant execute on all functions in schema t to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'kitchen@example.test');
insert into public.staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000c2', 'Kitchen', 'admin');

-- Today, A = T-2 (stored before the loss is set), B = T-1 (stored after). The record begins on A.
select
  (now() at time zone 'Asia/Tashkent')::date as today,
  (now() at time zone 'Asia/Tashkent')::date - 2 as da,
  (now() at time zone 'Asia/Tashkent')::date - 1 as db \gset
update private.cost_record_start set first_day = :'da'::date;

-- ---------- the kitchen ----------
select c.id as cat from public.ingredient_categories c where c.sort = 10 \gset
alter table public.ingredients disable trigger ingredients_price_history;
insert into public.ingredients (id, name_ru, name_uz, category_id, unit, usual_price, pieces_per_unit, kcal_100, protein_100, fat_100, carbs_100) values
  ('00000000-0000-0000-0000-00000000e001', 'T рис', 'T guruch', :'cat', 'kg', 10000, null, 350, 7, 1, 78),
  ('00000000-0000-0000-0000-00000000e002', 'T картофель', 'T kartoshka', :'cat', 'kg', 5000, null, 77, 2, 0.4, 16),
  ('00000000-0000-0000-0000-00000000e003', 'T курица', 'T tovuq', :'cat', 'kg', 43210, null, null, null, null, null),
  ('00000000-0000-0000-0000-00000000e004', 'T яйцо', 'T tuxum', :'cat', 'pcs', 1499, null, null, null, null, null),
  ('00000000-0000-0000-0000-00000000e005', 'T яйцо в лотке', 'T tuxum lotokda', :'cat', 'pack', 41000, 30, null, null, null, null),
  ('00000000-0000-0000-0000-00000000e006', 'T масло', 'T yogʻ', :'cat', 'l', 17999, null, null, null, null, null),
  ('00000000-0000-0000-0000-00000000e007', 'T соль', 'T tuz', :'cat', 'kg', null, null, null, null, null, null);
alter table public.ingredients enable trigger ingredients_price_history;
select t.check(
  (select bool_and(i.loss_pct = 0) from public.ingredients i),
  'every ingredient, seeded or new, starts with no loss'
);

-- D1: 1000 g a batch, rice 300 g + potatoes 800 g net = 7 000 a batch. D2: every unit and awkward numbers. D3: salt
-- without a price (state 'price': counted, never costed).
insert into public.dishes (id, name_ru, name_uz, default_weight_g, kcal_100, protein_100, fat_100, carbs_100) values
  ('00000000-0000-0000-0000-00000000d001', 'T жаркое', 'T qovurdoq', 300, 1, 1, 1, 1),
  ('00000000-0000-0000-0000-00000000d002', 'T омлет', 'T omlet', 217, 150, 10, 5, 20),
  ('00000000-0000-0000-0000-00000000d003', 'T салат', 'T salat', 100, 40, 1, 2, 4);
insert into public.tech_cards (dish_id, batch_output_g) values
  ('00000000-0000-0000-0000-00000000d001', 1000),
  ('00000000-0000-0000-0000-00000000d002', 733),
  ('00000000-0000-0000-0000-00000000d003', 500);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e001', 300, 'g', 1),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e002', 800, 'g', 2),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e003', 333.333, 'g', 1),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e004', 2.5, 'pcs', 2),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e005', 7, 'pcs', 3),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000e006', 17.7, 'ml', 4),
  ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-00000000e007', 50, 'g', 1);
update public.dishes set nutrition_from_card = true where id = '00000000-0000-0000-0000-00000000d001';

-- The same menu every day. V1: D1 300 g + D2 217 g. V2: D1 400 g + D3 100 g (no cost: the salt). Dinner is skipped, so
-- two dishes are a full day.
insert into public.programs (id, slug, name) values ('00000000-0000-0000-0000-00000000aa01', 't-fit', 'T FIT');
insert into public.program_variants (id, program_id, kcal, meals_per_day, price_per_day) values
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000aa01', 1500, 2, 200000),
  ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-00000000aa01', 2000, 2, 250000);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select x.v::uuid, d, x.slot::public.meal_slot, x.dish::uuid, x.g
from generate_series(1, private.cycle_days()) d,
  (values
    ('00000000-0000-0000-0000-00000000bb01', 'breakfast', '00000000-0000-0000-0000-00000000d001', 300),
    ('00000000-0000-0000-0000-00000000bb01', 'lunch', '00000000-0000-0000-0000-00000000d002', 217),
    ('00000000-0000-0000-0000-00000000bb02', 'breakfast', '00000000-0000-0000-0000-00000000d001', 400),
    ('00000000-0000-0000-0000-00000000bb02', 'lunch', '00000000-0000-0000-0000-00000000d003', 100)
  ) x(v, slot, dish, g);
insert into public.menu_skips (variant_id, cycle_day, slot)
select v, d, 'dinner'
from unnest(array['00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000bb02']::uuid[]) v,
  generate_series(1, private.cycle_days()) d;

-- Two V1 rations and one V2 ration on each day: 1 000 g of D1 a day, so 800 g of potatoes net.
insert into public.orders (status, variant_id, program_name, kcal, days, start_date, price_per_day, total, customer_name,
  phone, address, delivery_window) values
  ('active', '00000000-0000-0000-0000-00000000bb01', 'T FIT', 1500, 10, :'da', 200000, 2000000, 'Test A', '+998900000001', 'Street 1', '07:00–09:00'),
  ('paid', '00000000-0000-0000-0000-00000000bb01', 'T FIT', 1500, 10, :'da', 200000, 2000000, 'Test B', '+998900000002', 'Street 2', '07:00–09:00'),
  ('active', '00000000-0000-0000-0000-00000000bb02', 'T FIT', 2000, 10, :'da', 250000, 2500000, 'Test C', '+998900000003', 'Street 3', '07:00–09:00');

-- One line of a shopping list; the V1 day of ration_costs.
create function t.line(p_list jsonb, p_id text)
returns jsonb
language sql
as $$
  select l from jsonb_array_elements(p_list -> 'lines') l where l ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000' || p_id;
$$;
create function t.v1_cost(p_costs jsonb)
returns bigint
language sql
as $$
  select (l -> 'days' -> 0 ->> 'cost')::bigint from jsonb_array_elements(p_costs -> 'levels') l
  where l ->> 'variant_id' = '00000000-0000-0000-0000-00000000bb01';
$$;
grant execute on all functions in schema t to authenticated;

-- ======================================================================================================================
-- A. every loss at 0: the same as before the migration
-- ======================================================================================================================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t.same_as_before(:'da', :'today'::date + 6, 'no loss');
select public.shopping_list_costed(:'today', 1) as shop0 \gset
select public.ration_costs(1) as rc0 \gset
select public.tech_card_recipes(array['00000000-0000-0000-0000-00000000d001']::uuid[]) as recipe0 \gset
select public.dish_compositions(array['00000000-0000-0000-0000-00000000d001']::uuid[]) as comp0 \gset
reset role;
select t.check(
  (t.line(:'shop0', 'e002') ->> 'quantity')::numeric = 0.8 and (t.line(:'shop0', 'e002') ->> 'amount')::int = 4000,
  'no loss: 800 g of potatoes to buy'
);
select t.check(private.gross_qty(0.123456789, 0)::text = '0.123456789' and private.gross_qty(null, 0) is null, 'a loss of 0 gives the number back');
select string_agg(n::text, '|' order by n.dish_id) as nutri0 from private.tech_card_nutrition() n \gset
select d.kcal_100 as kcal0 from public.dishes d where d.id = '00000000-0000-0000-0000-00000000d001' \gset
select t.check(:kcal0 = 166.6, 'the dish on "from the card": (300 × 3.5 + 800 × 0.77) / 10');

-- Day A is stored with no loss.
select private.record_cost_days_at(t.at(:'db', '00:10'));
create temp table stored_a as
select
  (select to_jsonb(c) from public.cost_days c where c.day = :'da') as day_row,
  (select jsonb_agg(to_jsonb(l) order by l.variant_id) from public.cost_day_levels l where l.day = :'da') as levels,
  (select jsonb_agg(to_jsonb(i) order by i.ingredient_id) from public.cost_day_ingredients i where i.day = :'da') as ingredients;
select t.check((select day_row is not null and jsonb_array_length(ingredients) = 7 from stored_a), 'day A is stored');

-- ======================================================================================================================
-- D. who may set it, and what it accepts
-- ======================================================================================================================
select t.expect_error(
  format('update public.ingredients set loss_pct = %s where id = %L', v, '00000000-0000-0000-0000-00000000e002'),
  'ingredients_loss_pct_range'
)
from unnest(array['-0.1', '95', '100', '''NaN''']) v;
select t.expect_error($$update public.ingredients set loss_pct = null where id = '00000000-0000-0000-0000-00000000e002'$$, 'null value');
-- The kitchen's update reaches no row (the policies of 0022).
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
update public.ingredients set loss_pct = 50 where id = '00000000-0000-0000-0000-00000000e002';
reset role;
select t.check((select loss_pct = 0 from public.ingredients where id = '00000000-0000-0000-0000-00000000e002'), 'the kitchen cannot set a loss');
set role anon;
select t.expect_error('select loss_pct from public.ingredients', 'permission denied');
reset role;
select t.check(not has_function_privilege('anon', 'private.gross_qty(numeric, numeric)', 'execute'), 'gross_qty is private');
-- The manager's does: potatoes lose a fifth. 800 g net is exactly 1 kg bought.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
update public.ingredients set loss_pct = 20 where id = '00000000-0000-0000-0000-00000000e002';
reset role;
select t.check((select loss_pct = 20 from public.ingredients where id = '00000000-0000-0000-0000-00000000e002'), 'the manager sets a loss');

-- ======================================================================================================================
-- B. potatoes lose 20 %
-- ======================================================================================================================
select t.check(private.gross_qty(0.7, 30) = 1 and private.gross_qty(5, 94.9) > 98, 'gross = net / (1 - loss / 100), exact where it can be');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.shopping_list_costed(:'today', 1) as shop1 \gset
select public.shopping_list(:'today', 1) as shop_plain \gset
select public.ration_costs(1) as rc1 \gset
select public.tech_card_cost_preview(1000, 300, '[
  {"ingredient_id":"00000000-0000-0000-0000-00000000e001","quantity":300,"unit":"g"},
  {"ingredient_id":"00000000-0000-0000-0000-00000000e002","quantity":800,"unit":"g"}]') as preview1 \gset
select to_jsonb(c) as cost1 from public.dish_costs() c where c.dish_id = '00000000-0000-0000-0000-00000000d001' \gset
select public.tech_card_recipes(array['00000000-0000-0000-0000-00000000d001']::uuid[]) as recipe1 \gset
select public.dish_compositions(array['00000000-0000-0000-0000-00000000d001']::uuid[]) as comp1 \gset
reset role;
select t.check(
  (t.line(:'shop1', 'e002') ->> 'quantity')::numeric = 1 and (t.line(:'shop1', 'e002') ->> 'amount')::int = 5000,
  'the shopping list: 1 kg of potatoes, not 1.001'
);
select t.check((t.line(:'shop_plain', 'e002') ->> 'quantity')::numeric = 1, 'the kitchen''s shopping list says the same');
select t.check(
  (select bool_and(t.line(:'shop1', e) = t.line(:'shop0', e)) from unnest(array['e001', 'e003', 'e004', 'e005', 'e006', 'e007']) e),
  'the other ingredients did not move'
);
select t.check(
  (:'cost1'::jsonb ->> 'batch_cost')::int = 8000 and (:'cost1'::jsonb ->> 'cost_portion')::int = 2400,
  'the tech card''s cost: 3 000 + 5 000'
);
select t.check(
  :'preview1'::jsonb -> 'lines' -> 1 ->> 'cost' = '5000' and :'preview1'::jsonb ->> 'batch_cost' = '8000'
    and :'preview1'::jsonb ->> 'cost_portion' = '2400',
  'the editor''s preview says what the saved card will'
);
select t.check(t.v1_cost(:'rc1') = t.v1_cost(:'rc0') + 300, 'a V1 ration: 300 g of D1, one UZS a gram dearer');
select t.check(
  (select c.cost = t.v1_cost(:'rc1') from public.telegram_menu_costs(1) c where c.variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'the menu card''s cost is the same'
);
-- What stays net.
select t.check((select string_agg(n::text, '|' order by n.dish_id) from private.tech_card_nutrition() n) = :'nutri0', 'nutrition keeps the net grams');
select t.check((select d.kcal_100 = :kcal0 from public.dishes d where d.id = '00000000-0000-0000-0000-00000000d001'), 'and so does the dish on "from the card"');
select t.check(:'recipe1'::jsonb = :'recipe0'::jsonb, 'the recipe''s grams are the cook''s: net');
select t.check(:'comp1'::jsonb = :'comp0'::jsonb, 'the composition did not move');

-- ======================================================================================================================
-- C. the stored day did not move; the next one uses the loss
-- ======================================================================================================================
select private.record_cost_days_at(t.at(:'today', '00:10'));
select t.check(
  (select s.day_row = (select to_jsonb(c) from public.cost_days c where c.day = :'da')
     and s.levels = (select jsonb_agg(to_jsonb(l) order by l.variant_id) from public.cost_day_levels l where l.day = :'da')
     and s.ingredients = (select jsonb_agg(to_jsonb(i) order by i.ingredient_id) from public.cost_day_ingredients i where i.day = :'da')
   from stored_a s),
  'day A is as it was stored'
);
select t.check(
  (select i.quantity = 1 and i.unit_price = 5000 and i.amount = 5000 from public.cost_day_ingredients i
   where i.day = :'db' and i.ingredient_id = '00000000-0000-0000-0000-00000000e002'),
  'day B: 1 kg of potatoes used'
);
select t.check(
  (select bl.ration_cost = al.ration_cost + 300 and bl.ration_cost = t.v1_cost(:'rc1')
   from public.cost_day_levels al
   join public.cost_day_levels bl on bl.variant_id = al.variant_id and bl.day = :'db'
   where al.day = :'da' and al.variant_id = '00000000-0000-0000-0000-00000000bb01'),
  'day B: the ration cost holds the loss'
);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select public.ingredient_usage(:'da', :'today') as usage \gset
reset role;
select t.check(
  (select (r ->> 'used')::numeric = 0.8 + 1 + 1 from jsonb_array_elements(:'usage'::jsonb -> 'rows') r
   where r ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000e002'),
  'Usage: A as stored, B stored with the loss, today live with it'
);

-- ---------- the effect of a price change ----------
update public.ingredients set usual_price = 6000 where id = '00000000-0000-0000-0000-00000000e002';
create function t.effect(p_moves jsonb)
returns bigint
language sql
as $$
  select (m ->> 'ration_effect')::bigint from jsonb_array_elements(p_moves -> 'moves') m
  where m ->> 'ingredient_id' = '00000000-0000-0000-0000-00000000e002';
$$;
set role authenticated;
select public.ingredient_price_moves(:'today', :'today') as moves1 \gset
select b.ingredient_price_moves(:'today', :'today') as moves_old \gset
reset role;
-- Per ration, over the two levels: (300 + 400) / 2 g of D1 = 280 g of potatoes net, 350 g bought.
select t.check(t.effect(:'moves_old') = 280 and t.effect(:'moves1') = 350, '+1 000 a kilo is +350 a ration');

-- ---------- back to 0: again the same as before the migration, now with a price change in the period ----------
update public.ingredients set loss_pct = 0 where id = '00000000-0000-0000-0000-00000000e002';
set role authenticated;
select t.same_as_before(:'da', :'today'::date + 6, 'the loss taken back');
reset role;

rollback;
\o
\echo ingredient trimming loss: all checks passed
