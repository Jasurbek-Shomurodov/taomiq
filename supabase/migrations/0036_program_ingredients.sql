-- Program ingredients for the public site: what each calorie level is cooked from, as the tag cards of the program page
-- («Из чего готовим», /programs/[slug]). Plan: docs/plans/ingredient-catalogue-program-cards.md, slice 5.
--
-- The list is derived, never typed twice: a level → its 30-day menu → the dishes → their tech cards → the ingredients.
-- So the site cannot name a product the kitchen does not use, and a level whose dishes have no tech cards yet has no
-- list (the section is simply absent).
--
-- Additive. No table, column, policy or grant is changed or dropped, and no row is written:
--   1. New function public.program_ingredients() (security definer, stable, callable by anon and authenticated: the
--      public site reads it without signing in). One row per active level of an active program that has a list:
--        variant_id, items
--      items is a jsonb array, the most used ingredient first, each item exactly:
--        { ingredient_id, name_ru, name_uz, name_uzc,
--          icon (the ingredient's own, else its category's),
--          category_id, category_name_ru, category_name_uz, category_name_uzc, category_sort,
--          rank (1, 2, 3 … within the level: the ingredient used most over the level's whole 30-day menu first) }
--      One row per level, not per ingredient, so the API's cap on rows (1000) can never cut a level's list short.
--      What is counted: the menu places (menu_items) of the level whose dish is active and not archived; the lines of
--      those dishes' tech cards; ingredients that are not archived, are switched on for the site (show_on_site, 0034)
--      and whose category is food (is_food, 0035: never packaging). The weight that orders them is, per menu place,
--      the line's grams (private.line_grams of 0033: g and ml as written, pieces × the weight of one piece) × the
--      portion weight on the menu ÷ the card's batch output, summed over the 30 days. An ingredient counted in pieces
--      without a piece weight cannot be weighed: it ranks last (then by Russian name, then id, so the order is stable).
--      Only the order leaves the function, never the weight.
--   NEVER returned: a price, a quantity, grams, a unit, a dish, a supplier, a purchase or anything about the staff.
--   ingredients, ingredient_categories, tech_cards and tech_card_lines stay closed to anonymous visitors (0022, 0023):
--   this function is the only public way in, and it reads them as their owner.
--
-- No code depends on it at deploy time: the site reads it through src/lib/data/catalog.ts (getProgramIngredients),
-- which shows nothing when the function is missing or fails. Apply it before or after the code.
--
-- The Supabase advisor flags security definer functions callable by anon and authenticated (a warning); that is
-- intended here: it returns only what the public site shows, and reads nothing about who calls it.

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
  ),
  used as (
    -- Per level and ingredient, the grams over the 30 days (null when no line can be weighed).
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
      coalesce(i.icon, k.icon) as icon,
      k.id as category_id,
      k.name_ru as category_name_ru,
      k.name_uz as category_name_uz,
      k.name_uzc as category_name_uzc,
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
      'icon', r.icon,
      'category_id', r.category_id,
      'category_name_ru', r.category_name_ru,
      'category_name_uz', r.category_name_uz,
      'category_name_uzc', r.category_name_uzc,
      'category_sort', r.category_sort,
      'rank', r.rank
    ) order by r.rank)
  from ranked r
  group by r.variant_id
  order by r.variant_id;
$$;

revoke all on function public.program_ingredients() from public;
grant execute on function public.program_ingredients() to anon, authenticated;
