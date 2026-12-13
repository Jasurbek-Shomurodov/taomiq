# Plan · Ingredient catalogue with icons, and ingredient cards on the program page

Requested by Jasurbek on 9 December 2026:

1. In the back office, a catalogue of ingredients grouped into categories (poultry, dairy and so on) with icons,
   already filled with the common products, where he types the average prices himself.
2. On taomiq.uz, when a visitor picks a program and level (for example "Light 1500"), show the ingredients it is
   cooked from as attractive tag cards that appear while scrolling. It works as marketing.

## What already exists

| Asked for | Where it is today |
|---|---|
| Ingredient catalogue with categories, three languages, unit, usual (average) price | `/ingredients`, migration `0022`. Ten categories are seeded; **production holds 0 ingredients** (checked 9 Dec) |
| Recipe per dish that lists ingredients and grams | `/tech-cards`, migration `0023`. Production: 0 cards, 1 dish, 0 menu places |
| Which dishes a level serves | `menu_items` (30-day menu per calorie level) |
| Nutrition per ingredient | Built but **not on `main`**: branch `chore/push-pending-changes-2026-12-03`, one commit, migration `0033_ingredient_nutrition.sql`, never applied. It merges into today's `main` without conflicts |

So the catalogue is there but empty, has no icons, and prices are typed one ingredient at a time. Nothing links
ingredients to the public site: `ingredients` is readable by owners and managers only (it holds prices).

## Decisions (defaults chosen; say so if one should change)

1. **Program ingredients are derived, never typed twice**: level → its 30-day menu → the dishes → their tech cards →
   the ingredients. One source, so the site cannot claim a product the kitchen does not use. Until a level has
   dishes with tech cards the section is simply absent (no invented list: brand rule, [01](../01-brand-foundation.md)).
2. **Prices never leave the back office.** The site reads through one function that returns names and icons only:
   no price, no grams, no supplier. Anonymous visitors still cannot read the `ingredients` table.
3. **Not every ingredient is marketing.** Each ingredient has a "show on the site" switch. Salt, water, frying oil
   and packaging are seeded off; chicken fillet, quinoa, avocado are on.
4. **Icons are brand line icons, not emoji**: a fixed set of about 30 from the icon library both sites already use
   (`lucide-react`). A category has an icon; an ingredient may have its own and otherwise takes its category's.
5. **The ten existing categories stay** (meat and poultry, fish, dairy and eggs, vegetables and greens, fruit and
   berries, grains and legumes, oils and sauces, spices, packaging, other). Two are added: **nuts, seeds and dried
   fruit** and **bread and bakery**. The owner can still add and rename categories.
6. **The nutrition branch lands first** (as migration `0033`), so the seeded ingredients arrive with kcal, protein,
   fat and carbohydrate per 100 g and a piece weight where they are counted in pieces. That removes the "someone
   must type nutrition for every ingredient" risk of [nutrition-from-tech-cards.md](nutrition-from-tech-cards.md).
7. **Average price stays the existing `usual_price`** (whole UZS per purchase unit). Seeded ingredients have it
   empty. A price sheet makes typing a hundred prices one sitting.
8. 13 Dec 2026: on the public site the line icons give way to generic food pictures (Fluent Emoji 3D, MIT, public/ingredients), by the owner's request; the admin keeps the icons.

## User flow

### Back office (owner, manager)

- `/ingredients` is grouped by category: a heading with the category's icon, name and count, then its ingredients,
  each with its icon, name, unit, price (or "no price" badge) and a small "on the site" mark. Search, the category
  filter and In use / Archive work as today. A count tile says how many have no price yet, with a one-tap filter.
- **Price sheet** (button "Enter prices"): the same grouped list with one number field per ingredient
  ("сум / кг"). Tab moves down the column; changed rows are highlighted; one Save writes all changes; leaving with
  unsaved changes asks first. Phones: one row per ingredient, the field on the right, numeric keyboard.
- Ingredient form: icon picker (grid of the set, "as the category" first) and the "show on the site" switch, beside
  the nutrition fields from the 0033 branch.
- Categories panel (owner): icon picker in the rename form.

### Public site

- `/programs/[slug]`: a new section **«Из чего готовим» / «Nimadan tayyorlaymiz»** between the program intro and
  the durations. Level chips (1200 · 1500 · 1800) sit at the top of the section; the first level is selected, and
  `?kcal=1500` preselects one, so "Light 1500" can be linked. Under the chips: "42 продукта в рационе на 30 дней"
  (a real count), then the tag cards grouped by category.
- A tag card: a round tinted icon, the ingredient name, nothing else. Cards rise and fade in one after another as
  the group scrolls into view (the existing `.reveal` scroll timeline with a short stagger per card), so the
  section fills in while scrolling. Choosing another level swaps the cards with the standard fade.
- `/order` and `/menu`: once a level is chosen, a compact single-row strip of the level's first twelve cards
  (horizontal scroll on phones) with a link "all ingredients" to the program section.
- Order in which cards show: categories by their sort; inside a category, the ingredient used most over the
  30 days comes first. Only the order is exposed, never the quantities.

## Architecture

| Piece | Where |
|---|---|
| Icon set: key → lucide component, labels in three languages | new `src/lib/ingredient-icons.ts` (shared by admin and site) |
| Admin list grouping, tiles, price sheet | `src/app/admin/(panel)/ingredients/` (`IngredientsBrowser.tsx`, new `PriceSheet.tsx`, route `/ingredients/prices`) |
| Price sheet save | `src/lib/admin/ingredient-actions.ts`: `savePrices(changes[])`, calls `ingredient_prices_save` |
| Icon picker, site switch | `IngredientForm.tsx`, `CategoriesPanel.tsx`, new `IconPicker.tsx` in the admin kit |
| Public read | `src/lib/data/catalog.ts`: `getProgramIngredients(programId)` with `"use cache"` + `cacheTag(CATALOG_TAG)` |
| Cache refresh | `updateTag(CATALOG_TAG)` added to the ingredient, category and tech-card saves (they now change the site) |
| Section and strip | new `src/components/ProgramIngredients.tsx` (server, renders every level's list), `IngredientLevelTabs.tsx` (small client part: which level is shown), `IngredientStrip.tsx` |
| Copy | `src/i18n/ru.ts`, `uz.ts`, `uzc.ts` (public), `src/i18n/admin/*` (admin) |
| Demo mode and e2e mock | `src/lib/data/demo.ts`, `scripts/e2e-mock-supabase.mjs`: sample ingredients, the two new functions |
| Tests | `e2e`: the section shows cards for a level, switches level, no horizontal overflow at 390; admin price sheet saves; `supabase/local-test/ingredient_catalogue.test.sql` |

State: the chosen level lives in the address (`?kcal=`) on the program page; `/order` and `/menu` already hold the
chosen level. No new client store.

## Data model

### Migration `0033_ingredient_nutrition.sql` (from the branch, unchanged)

As described in [nutrition-from-tech-cards.md](nutrition-from-tech-cards.md): nutrition columns and piece weight on
`ingredients`, `nutrition_from_card` on `dishes`, the calculation functions. Additive.

### Migration `0034_ingredient_catalogue.sql`

- `ingredient_categories.icon text not null default 'package'`, check: one of the icon keys.
  The ten seeded rows get their icons (an `UPDATE` that only fills the new column). Column grants for insert and
  update extended to `icon` (owner policies as today).
- Two new categories (nuts, seeds and dried fruit; bread and bakery), inserted only if the name is not taken.
- `ingredients.icon text` nullable, same check (null = the category's icon).
- `ingredients.show_on_site boolean not null default true`.
  Column grants for insert and update extended to both (owner and manager policies as today).
- **Seed: about 130 ingredients**, inserted only where no active ingredient has that name: names in ru, uz and uzc,
  category, purchase unit, pieces per unit where it applies, icon where it differs from the category's,
  `show_on_site`, kcal / protein / fat / carbohydrate per 100 g of the raw product and piece weight (standard food
  tables), `usual_price` null, `created_by` null. Coverage: poultry (chicken fillet, thigh, turkey, quail), beef,
  lamb, fish and seafood (salmon, trout, pike perch, hake, shrimp, tuna), eggs and dairy (milk, kefir, yoghurt,
  tvorog, suzma, cheeses, cream, butter), vegetables and greens (about 30, including local ones: turp, pumpkin,
  dill, coriander, raykhon), fruit and berries (about 20), grains, flour, pasta and legumes (rice, brown rice,
  buckwheat, bulgur, quinoa, oats, lentils, chickpeas, mung bean, beans), nuts, seeds and dried fruit, oils and
  sauces, spices, bread, packaging (containers, lids, labels, bags: off the site), other (water, honey, cocoa).
- `ingredient_prices_save(p_prices jsonb)`: security definer, owners and managers only (`not_allowed`, 42501),
  sets `usual_price` for up to 500 ingredients in one transaction, validates each (positive whole number within
  the column's check, or null to clear), returns the count changed. Writes one audit line.
- `program_ingredients()` (moved to `0036`, slice 5; also excludes non-food categories): security definer, `set search_path = ''`, `stable`, callable by `anon` and
  `authenticated`. Returns **one row per active level of an active program** that has a list: `(variant_id uuid,
  items jsonb)`, so the API's 1000-row cap can never cut a level short. `items` is an array in rank order; each item
  is exactly: ingredient id, the three names, icon (the ingredient's or its category's), the category's id, three
  names and sort, and `rank` (order by total grams over the 30 days, quantities not returned). Counts only active,
  non-archived dishes on the menu, lines of their tech cards, ingredients that are not archived and have
  `show_on_site`. No price, no grams, no staff data.
- No new table, so no new RLS policy; `ingredients` and `ingredient_categories` stay closed to `anon`. No existing
  policy or function is altered, nothing is dropped.

### Migration `0035_dish_compositions.sql` (slice 4)

- `ingredient_categories.is_food boolean not null default true`; the seeded «Упаковка» row set false (that `UPDATE`
  only fills the new column). Column grants for insert and update extended to `is_food` (owner policies as today).
- `dish_compositions(p_dish_ids uuid[])`: security definer, `set search_path = ''`, `stable`, `is_staff()` first,
  at most 300 ids. Per dish `{ dish_id, state: none | empty | ok, items: [{ ingredient_id, name_ru, name_uz,
  name_uzc }], unordered }`, ordered by `private.line_grams` descending (nulls last), then the card's order. No
  quantities, grams or prices. Local test: `supabase/local-test/dish_compositions.test.sql`.

## Design rules

- Brand tokens only, both themes ([color-palette-theming.md](color-palette-theming.md)). Tag card: `--card` surface,
  hairline `--border`, 12 px radius, name in the sans at `text-sm` / medium. Icon circle: the success tint for
  vegetables, greens, fruit; the warm accent tint for proteins; the neutral panel for the rest. Icon strokes use the
  matching ink. The accent is never the card's background. Contrast checked with `scripts/check-contrast.mjs`.
- Motion follows [motion-mobile-ux.md](motion-mobile-ux.md): hidden states only inside keyframes under
  `@supports (animation-timeline: view())` and `prefers-reduced-motion: no-preference`; otherwise the cards are
  simply there. Only `transform` and `opacity`. Below the fold, so no effect on LCP.
- Phones first (390): cards wrap in a fluid grid, two per row minimum, no horizontal overflow; the strip on
  `/order` scrolls sideways with snap. Touch targets in the admin price sheet are at least 44 px.
- States. Site: no data → section absent; one level without data → its chip is absent. Admin: loading
  (`loading.tsx`), empty category collapsed with its count, save error keeps the typed prices and shows a toast.
- Copy in `uz`, `ru` and `uzc`, in the brand voice, no promises ("only natural") that the data cannot prove.
- Numbers are real: the product count is the count of cards rendered.

## Slices

1. **Land ingredient nutrition.** Bring the branch's commit onto `main` as it is (migration `0033`), run its local
   test. Cold review (migration). Ship: apply `0033`, push.
2. **Catalogue with icons, seed and price sheet.** Migration `0034` without `program_ingredients()`; icon set;
   grouped list with icons, tiles and the "no price" filter; icon picker and site switch in the forms; price sheet
   with `ingredient_prices_save`; demo and e2e mock; admin copy. Cold review (migration, money). Useful alone:
   Jasurbek can enter prices the same day.
3. **Calculated dish nutrition** (added 9 Dec; this is slice 2 of
   [nutrition-from-tech-cards.md](nutrition-from-tech-cards.md), built here). Kcal, protein, fat and carbohydrate
   of a dish are calculated from the ingredients of its tech card (functions of `0033`, no new migration expected):
   the tech card editor and recipe view show the result per 100 g and per portion, live, with lines that lack data
   marked; the dish form gets the switch "Calculate from the tech card" (new dishes on, existing dishes stay "by
   hand" until switched); the tech card print shows nutrition. Cold review (numbers customers see).
4. **Ration print** (added 9 Dec: "print for that diet how many calories, proteins and so on, calculated from the
   ingredients added to the meal"). Back office, `/menu/print?variant=…&day=…` (also `days=7` for a week), opened
   from a Print button in the menu editor. Two layouts on A4, chosen on the page:
   - **Day sheet**: program and level, cycle day, then one row per meal (breakfast … dinner) with the dish, portion
     grams, kcal, protein, fat, carbohydrate, composition (ingredient names from the tech card, largest first) and
     allergens; the day's totals against the level's target.
   - **Labels**: one sticker per meal in a grid (dish, weight, kcal · Б · Ж · У, composition, allergens, program and
     level, the TAOMIQ mark), cut-ready, for the containers.
   Every number comes from the dish, which after slice 3 comes from the tech card; a dish still typed by hand is
   marked "by hand", and a dish whose card is incomplete prints "—" with the reason, never zero. No prices on
   either layout, so every staff role may print. Uses the admin print styles (`PrintButton`, `admin.css`). Copy in
   three languages; the print follows the panel language with a switch for the label language (labels are for
   customers). Composition could not be read with `tech_card_recipes` (it cannot tell packaging from food, and a line
   in pieces needs the piece weight, which only owners and managers can read), so this slice adds migration
   **`0035_dish_compositions.sql`** (cold-reviewed): `ingredient_categories.is_food` (default true; the seeded
   «Упаковка» row set false, the owner switches it in the categories panel) and `public.dish_compositions(p_dish_ids)`
   (every staff member, at most 300 ids, names only: the food lines of each card heaviest first, a piece line without
   a piece weight last and counted as `unordered`). On the day sheet a dish whose numbers are not `verified` is marked
   and an approximate order is noted; labels carry neither. Shelf life and storage are not printed (no data yet).
5. **Ingredient cards on the program page.** Migration `0036_program_ingredients.sql` (or the next free number; the
   public function only; like `dish_compositions` it must leave out ingredients of non-food categories,
   `ingredient_categories.is_food = false`, as well as those without `show_on_site`); `getProgramIngredients`, cache refresh on ingredient, category and tech-card saves;
   `ProgramIngredients` section with level chips, scroll reveal, both themes, three locales; demo data; e2e. Cold
   review (a function open to anonymous visitors over a table with prices).
6. **Strip on the order and menu pages.** `IngredientStrip` for the chosen level with the link to the full
   section; e2e for overflow at 390.

Each slice leaves `main` working. After slice 5 the section appears on the site by itself as tech cards are filled
in.

## Risks and open questions

- **The site section stays empty until there are dishes, a menu and tech cards** (production has none yet). The
  seeded catalogue makes writing tech cards quick, but it is still data entry. If the cards should show before
  that, the alternative is a hand-picked list of ingredients per program; not planned, because it can drift from
  what is really cooked.
- **Seeded nutrition values** are reference numbers for raw products. They feed customer-visible numbers only when
  a dish is switched to "from the tech card", and every value stays editable.
- **Seed names may collide** with something typed in between; the insert skips existing names, nothing is
  overwritten.
- **Approval needed** from Jasurbek before `0033`, `0034`, `0035` and `0036` are applied to production (project rule).
  All three are additive; `0034` also fills the new `icon` column on the ten existing category rows.
