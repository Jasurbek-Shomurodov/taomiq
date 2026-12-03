# Nutrition from tech cards

Requested by Jasurbek on 29 November 2026 (voice message): "add tech card similar to that, give it to TaomIQ; we
will add a lot of meals, then package them one by one (one for breakfast, one for lunch…), and the overall
calories, protein and the rest are calculated from that."

## What already exists (shipped 24–25 November 2026)

Most of the request is live in the back office and is **not rebuilt** here:

| Asked for | Where it is today |
|---|---|
| Tech card per meal: ingredients, quantities, batch output, method, notes, cost | `/tech-cards` (migration `0023_tech_cards.sql`, zarkebab port slice 7). Owner and manager edit, cooks read without money |
| Add a lot of meals | `/dishes` |
| Package meals one per slot (breakfast, snack, lunch, snack, dinner) for each calorie level and day | `/menu`, the 30-day menu editor (`menu_items`) |
| Day total of kcal, protein, fat, carbs against the level's target | `/menu` day editor (`DayEditor.tsx`), from each dish's numbers per 100 g × the slot's grams |
| Ration cost and margin | Finance → Month, `RationCostPanel` |

## The gap this plan closes

A dish's kcal / protein / fat / carbs per 100 g are **typed by hand** in the dish form. The tech card knows the
ingredients and grams but ingredients carry no nutrition, so nothing is calculated from the recipe. With many
dishes that is slow and error-prone, and the numbers customers see can drift from the real recipe.

**Goal:** enter nutrition once per ingredient; every dish's numbers per 100 g follow from its tech card; the
ration totals in the menu editor (and on the site) follow from the dishes, as they already do.

## User flow

1. **Ingredients** (owner, manager): each ingredient gets kcal, protein, fat, carbs per 100 g (per 100 ml for
   liquids bought by the litre). Ingredients counted in pieces or packs also get the weight of one piece in grams
   (an egg ≈ 55 g). The list shows which ingredients still have no nutrition, with a filter.
2. **Tech card** (owner, manager edit; cooks read): beside the cost, the editor shows the calculated kcal / P / F / C
   per 100 g of the cooked dish and per typical portion, live while typing. A line whose ingredient has no nutrition
   is marked; the total is then "unknown", never zero.
3. **Dish**: a switch "Calculate from the tech card". On: the four fields are read-only and always equal the card's
   result. Off: typed by hand as today. Existing dishes stay on "by hand" until someone switches them, so no number
   on the public site changes by itself. A new dish defaults to on.
4. **Menu**: nothing to learn. Day totals already use the dish numbers; a dish whose numbers come from the card
   carries a small mark, and a dish on "from the card" whose card is incomplete is listed in the day's notice.

## Calculation rule (one place, SQL, mirrored in a pure TS helper for the live preview)

- Line grams: `g` → as is; `ml` → as is (values per 100 ml); `pcs` → pieces × `piece_weight_g`.
- Dish per 100 g = Σ (line grams × ingredient value per 100) ÷ `batch_output_g`. `batch_output_g` is the cooked
  weight, so water loss during cooking is already accounted for.
- Unknown (null, never zero) when: no card, no lines, an ingredient without nutrition, a piece line without a piece
  weight. While unknown, a dish on "from the card" keeps its last numbers and the screens say so.
- Rounding: one decimal, as `dishes.*_100` already stores.
- Nutrition is not money: every staff role may read it.

## Data model: migration `0033_ingredient_nutrition.sql` (additive)

- `public.ingredients` gains
  - `kcal_100 numeric(6,1)` (0–900), `protein_100`, `fat_100`, `carbs_100 numeric(5,1)` (0–100), all nullable;
    check: the four are all null or all set, and protein + fat + carbs ≤ 100;
  - `piece_weight_g numeric(8,1)` nullable (0.1–100000).
  - Column grants for insert and update extended to the five new columns (same roles and policies as today:
    owner and manager).
- `public.dishes` gains `nutrition_from_card boolean not null default false` (existing rows: false, nothing changes).
- `private.tech_card_nutrition()`: per dish, state (`none` / `empty` / `nutrition` / `piece` / `ok`), the four
  values per 100 g, the number of lines without data.
- Keeping dishes equal to the card, in the database so no client can drift:
  - `before insert or update` on `dishes`: when `nutrition_from_card` is true and the card's state is `ok`, the four
    columns are set to the calculated values (whatever the client sent).
  - After a change of `tech_cards.batch_output_g`, of `tech_card_lines`, or of an ingredient's five new columns:
    the dishes concerned that are on "from the card" are touched so the trigger above recalculates them.
- New functions (security definer, role check first, `set search_path = ''`, as in 0023):
  - `dish_nutrition()` all staff: per dish, state, calculated values, and whether they differ from what the dish
    stores.
  - `tech_card_nutrition_preview(p_batch_output_g, p_portion_g, p_lines)` all staff: the rule over a recipe being
    edited, per-line problem (`nutrition` / `piece`).
- No existing function, policy or row is altered; `tech_card_save` and `tech_card_recipes` stay as they are
  (`tech_card_recipes` is extended only if the print view needs nutrition: decide in slice 2, by a new function
  rather than a replace).
- RLS: no new table. `ingredients` and `dishes` keep their policies.

## Design rules

- Admin kit components and tokens only (`Panel`, `Notice`, `Badge`, `StatTile`), tabular numbers, mobile-first.
- States: loading (`loading.tsx` exists per route), empty ("no nutrition yet" with the action), error (toast, form
  kept), unknown shown as "—" with a reason, never 0.
- All copy in `uz`, `ru` and `uzc` dictionaries (`src/i18n/admin`).
- Demo mode and the e2e mock (`scripts/e2e-mock-supabase.mjs`) get the new columns and functions.

## Slices

1. **Ingredient nutrition.** Migration 0033 (all of the data model above). Ingredient form: four fields per 100 g
   and piece weight (shown only for pcs / pack); list: "no nutrition" badge, filter and a count tile. Nothing else
   changes yet. Cold review (migration).
2. **Calculated dish nutrition.** Tech card editor and read-only recipe view show per 100 g and per portion with
   line problems; `/tech-cards` list gains a "nutrition ready / missing" state; dish form gets the switch with
   read-only fields and a "differs from the card" hint when on "by hand"; print view shows nutrition. Cold review
   (touches numbers customers see).
3. **Menu follow-through.** `/menu`: mark dishes whose numbers come from the card; notice for dishes on "from the
   card" with an incomplete card; 30-day strip per level showing each day's kcal against the target so a level
   that is off is visible without opening every day.

Each slice leaves `main` working; slice 1 is useful alone (data entry can start).

## Risks and open questions

- **Data entry.** Someone has to enter values for every ingredient once. Later option, not in this plan: prefill
  suggestions from a reference table.
- **Raw vs cooked.** Values are for the product as bought (raw); the cooked weight in the card handles water loss.
  Frying oil that is not fully absorbed is slightly overcounted; acceptable and the usual tech-card practice.
- **Public numbers change** when a dish is switched to "from the card". That is deliberate and per dish.
- **Approval needed** from Jasurbek before migration 0033 is applied to production (project rule), although it is
  additive.
