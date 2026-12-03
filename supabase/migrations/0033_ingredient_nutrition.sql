-- Nutrition from tech cards: every ingredient carries kcal, protein, fat and carbs per 100 g (per 100 ml for what is
-- bought by the litre) and, when it is counted in pieces, the weight of one piece. A dish's numbers per 100 g then
-- follow from its tech card (0023): Σ (line grams × the ingredient's value per 100) ÷ the batch's cooked weight. A dish
-- switched to "from the card" is kept equal to its card by the database, so no client can drift.
-- Plan: docs/plans/nutrition-from-tech-cards.md, slice 1 (the whole data model of the plan).
--
-- Additive only. No existing row is changed or removed; no existing policy, grant or function is altered:
--   1. public.ingredients gains kcal_100, protein_100, fat_100, carbs_100 and piece_weight_g, all nullable (every
--      existing row: null, so the new checks hold), with checks: kcal 0–900; the four all null or all set; piece
--      weight 0.1–100 000 g; and, for everything but what is bought by the litre, the other three 0–100 each and at
--      most 100 together (100 g of a product holds at most 100 g of them). An ingredient bought by the litre carries
--      its values per 100 ml, and 100 ml of a dense liquid weighs more than 100 g (honey: about 116 g of carbs per
--      100 ml), so there the three are 0–150 each and their sum is not limited. The checks read the row as a whole: a
--      unit changed from the litre to another is refused while the values do not fit it. The insert and update column
--      grants of 0022 are extended to the five columns; the policies stay (owners and managers).
--   2. public.dishes gains nutrition_from_card (false for every existing row: nothing changes by itself).
--   3. The rule, once (private.line_grams, private.tech_card_nutrition): a line's grams are its quantity for g and ml
--      and pieces × the ingredient's piece weight for pcs; a card's value per 100 g = Σ (grams × the ingredient's
--      value per 100) ÷ batch output, to one decimal as dishes.*_100 stores it. Unknown (null, never zero) for a dish
--      without a card, a card without lines, an ingredient without nutrition, a piece line without a piece weight, or
--      a result no food can have (the batch output is too small for the ingredients).
--   4. New triggers that keep a dish on "from the card" equal to its card:
--        dishes_nutrition_lock        before insert or update on dishes, per statement: takes the lock of 5 for
--                                     staff and for the server's own roles (never for anon or a customer)
--        dishes_nutrition_from_card   before insert or update on dishes, per row: when nutrition_from_card is true
--                                     and the card's state is 'ok', the four columns are the calculated values,
--                                     whatever the client sent
--        tech_cards_nutrition         after a change of tech_cards.batch_output_g
--        tech_card_lines_nutrition_*  after an insert, update or delete of tech_card_lines (per statement)
--        ingredients_nutrition        after a change of an ingredient's five new columns
--      The last three recalculate the dishes concerned that are on "from the card" (private.refresh_card_nutrition)
--      and write only those whose numbers really change (with updated_at, which the sitemap reads). A dish whose card
--      is not 'ok' keeps its last numbers.
--   5. One transaction-level advisory lock ('taomiq.card_nutrition') orders these writes: a recipe change, an
--      ingredient's nutrition change and a dish write that run at the same moment would otherwise each calculate
--      without seeing the other's uncommitted change, and the dish would keep a stale number. Whoever comes second
--      waits for the first to commit and then calculates from what is committed. The order of locks, path by path:
--        a dish insert or update   the lock (dishes_nutrition_lock, per statement), then the dish row
--        tech_card_save (0023)     the tech_cards row, then the lock (the triggers of 4), then the dish row
--        an ingredient's nutrition the ingredient row, then the lock, then the dish rows
--        a dish delete             the dish row, then by cascade its tech_cards row and lines; never the lock: it is
--                                  not taken up front (nothing is calculated for a delete) and the cascade's line
--                                  trigger finds no dish left to recalculate and returns before the lock
--      So the lock always comes after a tech_cards or ingredient row and before a dish row, and nothing that holds a
--      dish row asks for it. Only those who can change a dish take it in dishes_nutrition_lock: staff, and roles that
--      are not the API's anon and authenticated (the service role, postgres). public.dishes keeps Supabase's default
--      table grants and a statement trigger fires before row level security discards the rows, so without that rule
--      requests with the public key that change nothing could queue staff saves behind them.
--      One inversion is left and is not about this lock: a dish delete locks the dish row and then its tech_cards
--      row, while a tech_card_save of that same dish holds the tech_cards row and, when the dish is on "from the card"
--      and its numbers change, then asks for the dish row. If the two interleave exactly so, Postgres ends one of
--      them with a deadlock error after deadlock_timeout and the other goes through; nothing is left half-written.
--      The back office never deletes a dish (it archives, 0023), and tech_card_save is not replaced here.
--   6. New functions (security definer; each checks the role first: not_allowed, 42501):
--        dish_nutrition()                 all staff: per dish, the card's nutrition state, the calculated values and
--                                         whether they differ from what the dish stores
--        tech_card_nutrition_preview(...) all staff: the same rule for a recipe being edited
--      Nutrition is not money: every staff role may read it (cooks included).
--
-- tech_card_save, tech_card_recipes and every other function of 0022 and 0023 stay as they are.
--
-- Apply before the code that reads the new columns is deployed (the ingredient screens select them).
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0008, 0013, 0015, 0018, 0019, 0022 and 0023: the role check is the first statement of each public function.

-- ---------- 1. ingredients: nutrition per 100 and the weight of one piece ----------
-- The values are for the product as it is bought (raw): per 100 g, or per 100 ml for an ingredient bought by the
-- litre. piece_weight_g is the weight of one piece in grams (an egg ≈ 55 g), for recipe lines written in pieces.
alter table public.ingredients
  add column kcal_100 numeric(6, 1),
  add column protein_100 numeric(5, 1),
  add column fat_100 numeric(5, 1),
  add column carbs_100 numeric(5, 1),
  add column piece_weight_g numeric(8, 1);

alter table public.ingredients
  -- Nothing edible has more than 900 kcal per 100 g, or per 100 ml (oil, the densest in energy, is lighter than water).
  add constraint ingredients_kcal_100_range check (kcal_100 is null or kcal_100 between 0 and 900),
  -- Per 100 g: at most 100. Per 100 ml (unit l): at most 150, since 100 ml of a dense liquid weighs more than 100 g.
  -- Each reads the unit, so the row is checked as a whole when the unit is changed.
  add constraint ingredients_protein_100_range check (
    protein_100 is null or protein_100 between 0 and (case when unit = 'l' then 150 else 100 end)
  ),
  add constraint ingredients_fat_100_range check (
    fat_100 is null or fat_100 between 0 and (case when unit = 'l' then 150 else 100 end)
  ),
  add constraint ingredients_carbs_100_range check (
    carbs_100 is null or carbs_100 between 0 and (case when unit = 'l' then 150 else 100 end)
  ),
  -- All four or none: a half-filled ingredient would make a dish's numbers half-known.
  add constraint ingredients_nutrition_all_or_none check (num_nulls(kcal_100, protein_100, fat_100, carbs_100) in (0, 4)),
  -- Together at most 100 g in 100 g. Not for unit l: the values are per 100 ml there (see above).
  add constraint ingredients_nutrition_sum check (unit = 'l' or protein_100 + fat_100 + carbs_100 <= 100),
  add constraint ingredients_piece_weight_range check (piece_weight_g is null or piece_weight_g between 0.1 and 100000);

-- The same roles and policies as 0022 (owners and managers); select is already granted on the whole table.
grant insert (kcal_100, protein_100, fat_100, carbs_100, piece_weight_g) on table public.ingredients to authenticated;
grant update (kcal_100, protein_100, fat_100, carbs_100, piece_weight_g) on table public.ingredients to authenticated;

-- ---------- 2. dishes: numbers by hand or from the card ----------
-- false: kcal_100, protein_100, fat_100 and carbs_100 are typed in the dish form, as before. true: they follow the
-- dish's tech card (the triggers of 4). Written with the dish's own grants and policy (staff).
alter table public.dishes add column nutrition_from_card boolean not null default false;

-- ---------- 3. the nutrition rule ----------
-- A recipe line in grams (millilitres for an ingredient bought by the litre, whose values are per 100 ml): g and ml
-- as written, pieces × the weight of one piece. Null when a piece line has no piece weight.
create or replace function private.line_grams(p_qty numeric, p_line_unit text, p_piece_weight_g numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_qty is null then null
    when p_line_unit in ('g', 'ml') then p_qty
    when p_line_unit = 'pcs' then p_qty * p_piece_weight_g
    else null
  end;
$$;

revoke all on function private.line_grams(numeric, text, numeric) from public;

-- Every dish (or only p_dish_id) with its card's nutrition:
--   state  'none' (no card) · 'empty' (no lines) · 'nutrition' (an ingredient has no nutrition) · 'piece' (a line in
--          pieces whose ingredient has no piece weight) · 'range' (the result is no possible food: above 900 kcal or
--          more than 100 g of protein, fat and carbs together per 100 g; the batch output is too small for the
--          ingredients) · 'ok'
--   kcal_100, protein_100, fat_100, carbs_100  per 100 g of the cooked dish, one decimal, only when the state is 'ok'
--   missing_nutrition  lines whose ingredient has no nutrition
--   missing_piece      lines in pieces whose ingredient has nutrition but no piece weight
-- An 'ok' result always fits dishes.kcal_100 (0–900) and the other three (0–100).
create or replace function private.tech_card_nutrition(p_dish_id uuid default null)
returns table (
  dish_id uuid,
  state text,
  lines int,
  batch_output_g int,
  kcal_100 numeric,
  protein_100 numeric,
  fat_100 numeric,
  carbs_100 numeric,
  missing_nutrition int,
  missing_piece int
)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select
      d.id,
      c.dish_id is not null as has_card,
      c.batch_output_g,
      count(l.id)::int as lines,
      count(l.id) filter (where i.kcal_100 is null)::int as missing_nutrition,
      count(l.id) filter (where i.kcal_100 is not null and x.grams is null)::int as missing_piece,
      round(sum(x.grams * i.kcal_100) / c.batch_output_g, 1) as kcal,
      round(sum(x.grams * i.protein_100) / c.batch_output_g, 1) as protein,
      round(sum(x.grams * i.fat_100) / c.batch_output_g, 1) as fat,
      round(sum(x.grams * i.carbs_100) / c.batch_output_g, 1) as carbs
    from public.dishes d
    left join public.tech_cards c on c.dish_id = d.id
    left join public.tech_card_lines l on l.dish_id = c.dish_id
    left join public.ingredients i on i.id = l.ingredient_id
    left join lateral (select private.line_grams(l.quantity, l.unit, i.piece_weight_g) as grams) x on true
    where p_dish_id is null or d.id = p_dish_id
    group by d.id, c.dish_id, c.batch_output_g
  ),
  s as (
    select
      t.*,
      case
        when not t.has_card then 'none'
        when t.lines = 0 then 'empty'
        when t.missing_nutrition > 0 then 'nutrition'
        when t.missing_piece > 0 then 'piece'
        when t.kcal > 900 or t.protein + t.fat + t.carbs > 100 then 'range'
        else 'ok'
      end as state
    from t
  )
  select
    s.id,
    s.state,
    s.lines,
    s.batch_output_g,
    case when s.state = 'ok' then s.kcal end,
    case when s.state = 'ok' then s.protein end,
    case when s.state = 'ok' then s.fat end,
    case when s.state = 'ok' then s.carbs end,
    s.missing_nutrition,
    s.missing_piece
  from s;
$$;

revoke all on function private.tech_card_nutrition(uuid) from public, anon, authenticated;

-- ---------- 4a. the lock that orders nutrition writes ----------
-- See 5 in the header. Held to the end of the transaction; taking it again in the same transaction is free.
-- Not security definer on purpose: current_user is the role that runs the statement. The API's two roles take the lock
-- only as staff (the only ones row level security lets change a dish); anon and customers, whose statements change no
-- row, never take it and so can never hold up a staff save. Any other role (the service role, postgres, the owner of
-- private.refresh_card_nutrition while it updates dishes) can change rows and takes it.
create or replace function private.lock_card_nutrition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if not private.is_staff() then
      return null;
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('taomiq.card_nutrition'));
  return null;
end;
$$;

revoke all on function private.lock_card_nutrition() from public;

-- Before any dish row is locked by the statement, so the lock comes before the dish row (a recalculation holds it
-- while it updates dish rows; a dish write that took its row first and asked for the lock second could deadlock with
-- it). Not on delete: a delete calculates nothing, and taking the lock before the cascade reaches the dish's
-- tech_cards row would be the reverse of tech_card_save's order (the tech_cards row, then the lock).
create trigger dishes_nutrition_lock
  before insert or update on public.dishes
  for each statement execute function private.lock_card_nutrition();

-- ---------- 4b. dishes: a dish on "from the card" stores what its card gives ----------
-- While the card is not 'ok' (or there is none, as for a dish being added) the row is written as sent, so the dish
-- keeps its last numbers until the card can be calculated.
create or replace function private.dish_nutrition_from_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state text;
  v_kcal numeric;
  v_protein numeric;
  v_fat numeric;
  v_carbs numeric;
begin
  if new.nutrition_from_card then
    select n.state, n.kcal_100, n.protein_100, n.fat_100, n.carbs_100
      into v_state, v_kcal, v_protein, v_fat, v_carbs
    from private.tech_card_nutrition(new.id) n;
    if v_state = 'ok' then
      new.kcal_100 := v_kcal;
      new.protein_100 := v_protein;
      new.fat_100 := v_fat;
      new.carbs_100 := v_carbs;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.dish_nutrition_from_card() from public;

create trigger dishes_nutrition_from_card
  before insert or update on public.dishes
  for each row execute function private.dish_nutrition_from_card();

-- ---------- 4c. recalculating the dishes a change concerns ----------
-- The dishes on "from the card" among p_dish_ids, and those whose card has a line of p_ingredient_id, get their
-- card's numbers when the card is 'ok' and the numbers differ from what the dish stores; nothing else is written.
-- The update fires dishes_nutrition_from_card, which calculates the same values again under the same lock.
create or replace function private.refresh_card_nutrition(p_dish_ids uuid[], p_ingredient_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(cardinality(p_dish_ids), 0) = 0 and p_ingredient_id is null then
    return;
  end if;
  -- Lines removed by the cascade of a dish delete: the dish is gone (deleted by this very transaction), there is
  -- nothing to recalculate, and the lock is not taken, so a transaction that holds a dish row never asks for it. A
  -- line can only belong to a dish that exists, so outside that cascade this never skips anything.
  if p_ingredient_id is null and not exists (select 1 from public.dishes t where t.id = any (p_dish_ids)) then
    return;
  end if;

  -- Before calculating anything: the statement below then sees every committed change (header, 5).
  perform pg_advisory_xact_lock(hashtext('taomiq.card_nutrition'));

  update public.dishes d
  set kcal_100 = n.kcal_100,
      protein_100 = n.protein_100,
      fat_100 = n.fat_100,
      carbs_100 = n.carbs_100,
      updated_at = now()
  from (
    select t.id
    from public.dishes t
    where t.nutrition_from_card
      and (
        t.id = any (coalesce(p_dish_ids, '{}'::uuid[]))
        or (p_ingredient_id is not null and exists (
          select 1 from public.tech_card_lines l where l.dish_id = t.id and l.ingredient_id = p_ingredient_id
        ))
      )
  ) c
  cross join lateral private.tech_card_nutrition(c.id) n
  where d.id = c.id
    and n.state = 'ok'
    and (d.kcal_100, d.protein_100, d.fat_100, d.carbs_100)
      is distinct from (n.kcal_100, n.protein_100, n.fat_100, n.carbs_100);
end;
$$;

revoke all on function private.refresh_card_nutrition(uuid[], uuid) from public, anon, authenticated;

-- A card's cooked weight changed.
create or replace function private.tech_card_nutrition_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refresh_card_nutrition(array[new.dish_id]);
  return null;
end;
$$;

revoke all on function private.tech_card_nutrition_changed() from public;

create trigger tech_cards_nutrition
  after update of batch_output_g on public.tech_cards
  for each row
  when (new.batch_output_g is distinct from old.batch_output_g)
  execute function private.tech_card_nutrition_changed();

-- A card's lines changed. Per statement, from the rows the statement touched: tech_card_save replaces a card's lines
-- with one delete and one insert, so the dish is calculated once per statement and never from half of its lines.
create or replace function private.tech_card_lines_nutrition_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.refresh_card_nutrition(array(select distinct n.dish_id from new_lines n));
  elsif tg_op = 'DELETE' then
    perform private.refresh_card_nutrition(array(select distinct o.dish_id from old_lines o));
  else
    perform private.refresh_card_nutrition(array(
      select o.dish_id from old_lines o
      union
      select n.dish_id from new_lines n
    ));
  end if;
  return null;
end;
$$;

revoke all on function private.tech_card_lines_nutrition_changed() from public;

create trigger tech_card_lines_nutrition_insert
  after insert on public.tech_card_lines
  referencing new table as new_lines
  for each statement execute function private.tech_card_lines_nutrition_changed();

create trigger tech_card_lines_nutrition_update
  after update on public.tech_card_lines
  referencing old table as old_lines new table as new_lines
  for each statement execute function private.tech_card_lines_nutrition_changed();

create trigger tech_card_lines_nutrition_delete
  after delete on public.tech_card_lines
  referencing old table as old_lines
  for each statement execute function private.tech_card_lines_nutrition_changed();

-- An ingredient's nutrition or piece weight changed: every card with a line of it.
create or replace function private.ingredient_nutrition_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refresh_card_nutrition(null, new.id);
  return null;
end;
$$;

revoke all on function private.ingredient_nutrition_changed() from public;

create trigger ingredients_nutrition
  after update of kcal_100, protein_100, fat_100, carbs_100, piece_weight_g on public.ingredients
  for each row
  when (
    new.kcal_100 is distinct from old.kcal_100
    or new.protein_100 is distinct from old.protein_100
    or new.fat_100 is distinct from old.fat_100
    or new.carbs_100 is distinct from old.carbs_100
    or new.piece_weight_g is distinct from old.piece_weight_g
  )
  execute function private.ingredient_nutrition_changed();

-- ---------- 6a. dish_nutrition ----------
-- Every dish (archived ones included) with what its card gives: the state and counts of private.tech_card_nutrition,
-- the calculated values per 100 g (null unless the state is 'ok'), from_card (the dish's nutrition_from_card) and
-- differs: whether the calculated values are not the ones the dish stores (null while they are unknown). No money.
create or replace function public.dish_nutrition()
returns table (
  dish_id uuid,
  state text,
  lines int,
  batch_output_g int,
  kcal_100 numeric,
  protein_100 numeric,
  fat_100 numeric,
  carbs_100 numeric,
  missing_nutrition int,
  missing_piece int,
  from_card boolean,
  differs boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  return query
    select
      n.dish_id,
      n.state,
      n.lines,
      n.batch_output_g,
      n.kcal_100,
      n.protein_100,
      n.fat_100,
      n.carbs_100,
      n.missing_nutrition,
      n.missing_piece,
      d.nutrition_from_card,
      case when n.state = 'ok' then
        (d.kcal_100, d.protein_100, d.fat_100, d.carbs_100)
          is distinct from (n.kcal_100, n.protein_100, n.fat_100, n.carbs_100)
      end
    from private.tech_card_nutrition() n
    join public.dishes d on d.id = n.dish_id;
end;
$$;

revoke all on function public.dish_nutrition() from public, anon;
grant execute on function public.dish_nutrition() to authenticated;

-- ---------- 6b. tech_card_nutrition_preview ----------
-- The nutrition rule over a recipe that is being edited (not saved): p_lines [{ ingredient_id, quantity, unit }] in
-- order, as tech_card_cost_preview (0023) takes them.
--   { lines: [{ grams, kcal, protein, fat, carbs (what the line adds to the whole batch, one decimal; null with a
--               problem), problem (null | 'ingredient' | 'quantity' | 'unit' | 'nutrition' | 'piece') }],
--     kcal_100, protein_100, fat_100, carbs_100           per 100 g of the cooked dish, one decimal
--     kcal_portion, protein_portion, fat_portion, carbs_portion   per p_portion_g, one decimal, from the values per
--                                                          100 g as a dish stores them
--     state, complete (state = 'ok') }
--   state  'empty' (no lines) · 'invalid' (a line with an 'ingredient', 'quantity' or 'unit' problem) · 'nutrition' ·
--          'piece' · 'batch' (a batch output outside 1..1 000 000 g) · 'range' (as private.tech_card_nutrition) · 'ok'
-- A quantity is checked as tech_card_save checks it (above 0, at most 1 000 000, three decimals; NaN and infinity
-- refused): anything else is a 'quantity' problem, never an error. A unit other than g, ml or pcs is a 'unit'
-- problem; whether it fits the ingredient's purchase unit is tech_card_cost_preview's and tech_card_save's to say.
-- The values are null unless the state is 'ok'; a portion outside 1..100 000 g leaves the portion values null.
create or replace function public.tech_card_nutrition_preview(p_batch_output_g int, p_portion_g int, p_lines jsonb)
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
  v_unit text;
  v_grams numeric;
  v_problem text;
  v_out jsonb := '[]'::jsonb;
  v_kcal numeric := 0;
  v_protein numeric := 0;
  v_fat numeric := 0;
  v_carbs numeric := 0;
  v_invalid int := 0;
  v_no_nutrition int := 0;
  v_no_piece int := 0;
  v_state text;
  v_batch int := case when p_batch_output_g between 1 and 1000000 then p_batch_output_g end;
  v_portion int := case when p_portion_g between 1 and 100000 then p_portion_g end;
begin
  if not private.is_staff() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 100 then
    raise exception 'bad_request' using errcode = '22023';
  end if;

  for v_item in select l.value from jsonb_array_elements(p_lines) with ordinality as l(value, ord) order by l.ord loop
    v_problem := null;
    v_grams := null;
    v_ing := null;
    v_ing_id := null;
    v_qty := null;
    v_unit := null;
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
      v_unit := v_item.value ->> 'unit';
    end if;
    if v_ing_id is not null then
      select * into v_ing from public.ingredients i where i.id = v_ing_id;
    end if;

    if v_ing.id is null then
      v_problem := 'ingredient';
    -- 'NaN' and 'Infinity' sort above every number, so the upper bound refuses them too.
    elsif v_qty is null or v_qty <= 0 or v_qty > 1000000 or v_qty <> round(v_qty, 3) then
      v_problem := 'quantity';
    elsif v_unit is null or v_unit not in ('g', 'ml', 'pcs') then
      v_problem := 'unit';
    elsif v_ing.kcal_100 is null then
      v_problem := 'nutrition';
    else
      v_grams := private.line_grams(v_qty, v_unit, v_ing.piece_weight_g);
      if v_grams is null then
        v_problem := 'piece';
      end if;
    end if;

    if v_problem in ('ingredient', 'quantity', 'unit') then
      v_invalid := v_invalid + 1;
    elsif v_problem = 'nutrition' then
      v_no_nutrition := v_no_nutrition + 1;
    elsif v_problem = 'piece' then
      v_no_piece := v_no_piece + 1;
    else
      v_kcal := v_kcal + v_grams * v_ing.kcal_100;
      v_protein := v_protein + v_grams * v_ing.protein_100;
      v_fat := v_fat + v_grams * v_ing.fat_100;
      v_carbs := v_carbs + v_grams * v_ing.carbs_100;
    end if;

    v_out := v_out || jsonb_build_object(
      'grams', round(v_grams, 3),
      'kcal', round(v_grams * v_ing.kcal_100 / 100, 1),
      'protein', round(v_grams * v_ing.protein_100 / 100, 1),
      'fat', round(v_grams * v_ing.fat_100 / 100, 1),
      'carbs', round(v_grams * v_ing.carbs_100 / 100, 1),
      'problem', v_problem
    );
  end loop;

  -- Per 100 g of the cooked dish, as private.tech_card_nutrition rounds it.
  if v_batch is not null then
    v_kcal := round(v_kcal / v_batch, 1);
    v_protein := round(v_protein / v_batch, 1);
    v_fat := round(v_fat / v_batch, 1);
    v_carbs := round(v_carbs / v_batch, 1);
  end if;

  v_state := case
    when jsonb_array_length(v_out) = 0 then 'empty'
    when v_invalid > 0 then 'invalid'
    when v_no_nutrition > 0 then 'nutrition'
    when v_no_piece > 0 then 'piece'
    when v_batch is null then 'batch'
    when v_kcal > 900 or v_protein + v_fat + v_carbs > 100 then 'range'
    else 'ok'
  end;

  return jsonb_build_object(
    'lines', v_out,
    'kcal_100', case when v_state = 'ok' then v_kcal end,
    'protein_100', case when v_state = 'ok' then v_protein end,
    'fat_100', case when v_state = 'ok' then v_fat end,
    'carbs_100', case when v_state = 'ok' then v_carbs end,
    'kcal_portion', case when v_state = 'ok' and v_portion is not null then round(v_kcal * v_portion / 100, 1) end,
    'protein_portion', case when v_state = 'ok' and v_portion is not null then round(v_protein * v_portion / 100, 1) end,
    'fat_portion', case when v_state = 'ok' and v_portion is not null then round(v_fat * v_portion / 100, 1) end,
    'carbs_portion', case when v_state = 'ok' and v_portion is not null then round(v_carbs * v_portion / 100, 1) end,
    'state', v_state,
    'complete', v_state = 'ok'
  );
end;
$$;

revoke all on function public.tech_card_nutrition_preview(int, int, jsonb) from public, anon;
grant execute on function public.tech_card_nutrition_preview(int, int, jsonb) to authenticated;
