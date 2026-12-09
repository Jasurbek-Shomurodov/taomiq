-- Dish composition for the ration print: which ingredients a dish is made of, largest first, for the day sheet and
-- the container labels of the back office (/menu/print). Plan: docs/plans/ingredient-catalogue-program-cards.md,
-- slice 4.
--
-- Why a new function: tech_card_recipes (0023) gives every staff member a card's lines, but not what a label needs.
-- Packaging (containers, lids: seeded by 0034 with a piece weight and zero nutrition, so they go on cards for the
-- cost) must not be printed as composition, and a line in pieces is ordered by its weight, which needs the piece
-- weight. Cooks cannot read the ingredients or their categories (owners and managers only, 0022), so both are worked
-- out here and only names leave.
--
-- Additive. No column, policy, grant or function is changed or dropped:
--   1. public.ingredient_categories gains is_food (boolean, not null, default true): false for a category of things
--      that are not eaten (packaging, supplies), whose ingredients are never named as a dish's composition. The insert
--      and update column grants of 0022 are extended to it; the policies stay (owners and managers read, the owner
--      adds and renames).
--      THE ONE UPDATE OF EXISTING ROWS: the packaging category seeded by 0022 («Упаковка», matched by its Russian
--      name) gets is_food = false. Only the new column is written; a category renamed since keeps true and the owner
--      can switch it in the categories panel.
--   2. New function public.dish_compositions(p_dish_ids) (security definer, every staff member: not_allowed, 42501;
--      at most 300 ids: bad_request, 22023). Per dish asked for:
--        { dish_id, state, items: [{ ingredient_id, name_ru, name_uz, name_uzc }], unordered }
--      state 'none' (no tech card), 'empty' (a card without a line of food) or 'ok'. items: the card's lines whose
--      ingredient's category is food, one per ingredient (a card holds an ingredient once), heaviest first by the
--      rule of 0033 (private.line_grams: g and ml as written, pieces × the weight of one piece), then the card's
--      order. A line in pieces without a piece weight cannot be weighed: it comes last and is counted in unordered.
--      Archived ingredients still count (a card may hold one). Names only: no quantity, grams, price or staff data.
--      A dish id that is not a dish is left out.
--
-- Apply before the code that uses it is deployed: every ingredient screen selects is_food with the categories, and the
-- ration print (/menu/print) calls dish_compositions.
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0008, 0013, 0015, 0018, 0019, 0022, 0023, 0033 and 0034: the role check is the first statement of the function.

-- ---------- 1. ingredient_categories.is_food ----------
alter table public.ingredient_categories
  add column is_food boolean not null default true;

-- The same roles and policies as 0022 (the owner adds and renames); select is already granted on the whole table.
grant insert (is_food) on table public.ingredient_categories to authenticated;
grant update (is_food) on table public.ingredient_categories to authenticated;

-- The packaging category of 0022, by its seeded Russian name. Fills the new column only.
update public.ingredient_categories
set is_food = false
where name_ru = 'Упаковка';

-- ---------- 2. dish_compositions ----------
create or replace function public.dish_compositions(p_dish_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not private.is_staff() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_dish_ids is null or cardinality(p_dish_ids) > 300 then
    raise exception 'bad_request' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'dish_id', d.id,
    'state', case when c.dish_id is null then 'none' when f.items is null then 'empty' else 'ok' end,
    'items', coalesce(f.items, '[]'::jsonb),
    'unordered', coalesce(f.unordered, 0)
  ) order by d.id), '[]'::jsonb)
  into v_result
  from public.dishes d
  left join public.tech_cards c on c.dish_id = d.id
  left join lateral (
    select
      jsonb_agg(jsonb_build_object(
        'ingredient_id', x.ingredient_id,
        'name_ru', x.name_ru,
        'name_uz', x.name_uz,
        'name_uzc', x.name_uzc
      ) order by x.grams desc nulls last, x.sort, x.line_id) as items,
      (count(*) filter (where x.grams is null))::int as unordered
    from (
      select
        l.id as line_id,
        l.ingredient_id,
        i.name_ru,
        i.name_uz,
        i.name_uzc,
        l.sort,
        private.line_grams(l.quantity, l.unit, i.piece_weight_g) as grams
      from public.tech_card_lines l
      join public.ingredients i on i.id = l.ingredient_id
      join public.ingredient_categories k on k.id = i.category_id
      where l.dish_id = c.dish_id
        and k.is_food
    ) x
  ) f on true
  where d.id = any (p_dish_ids);

  return v_result;
end;
$$;

revoke all on function public.dish_compositions(uuid[]) from public, anon;
grant execute on function public.dish_compositions(uuid[]) to authenticated;
