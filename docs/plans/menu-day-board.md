# Menu day board: choose meals per program, grams per calorie level

Requested by Jasurbek on 13 December 2026: "I want to enter meals and for programs we can choose meals per program
with different calories. So we should be able to select meals. Design the admin panel in this manner."

## Goal

Staff enter dishes once (`/dishes`, already there). On the menu screen they open a day and, **for each program, choose
the dish of each meal**; the grams are worked out **for each calorie level** of that program. One screen, one save for
the whole day.

### What is wrong today

- `/menu` edits one calorie level at a time: six rations × 30 days, five dropdowns each. A day's menu is set six
  times, or copied from another level with a crude scale rounded to 10 g.
- Each dropdown lists all 101 dishes by name, with nothing to choose by: no search, no numbers, no sign that the dish
  was served three days ago.
- Grams are typed by hand. The rule the menu was built with (`docs/plans/dietitian-menu.md`: a share of the day's
  calories per meal, limits per meal, 5 g steps) lives nowhere in the app.

### What the data says (production, 13 December 2026)

- 3 programs × 2 calorie levels: LIGHT 1200 (4 meals) / 1500, BALANCE 1800 / 2200, PROTEIN 2000 / 2500.
- 870 menu rows. **In every program, both calorie levels have the same dish in all 150 day-and-meal places**; only the
  grams differ. So "one dish per program per meal, grams per level" is already how the menu is built, and the table
  `menu_items` (one row per level, day and meal) holds it without any change.
- 101 dishes, 100 of them on the menu, none with a meal type (the slot decides it), none with a photo.

## User flow

1. **Kitchen → Menu** opens on a day (`/menu?day=5`; day 1 by default). The 30 days are a grid as today; a day is
   complete when every calorie level has all its meals.
2. The **day board**: rows are the five meals, columns are the programs. A cell shows the program's dish for that meal
   and, under it, one line per calorie level: grams (editable) and the portion's kcal.
3. Tapping a cell opens the **dish picker**: search by name in any of the three languages, each dish with kcal and
   protein / fat / carbs per 100 g and the cycle days it is already served on; a dish served within 10 days of this
   day is marked. Ticks above the list say which other programs get the same dish (ticked for breakfast, lunch and
   dinner, which all programs share; not ticked for the two snacks, where programs differ).
4. On choosing, the grams of every level are filled from the meal's share of that level's calories. **"Fit grams"** on
   a program recalculates the whole day for its levels so each lands on its calorie target.
5. Under each program: per level the day's kcal against the target, protein / fat / carbs, how many meals are filled,
   and the link to the ration print.
6. **Save day** in the top bar writes all levels at once. Leaving with unsaved changes asks first, as today.

## Architecture

- **Route**: `src/app/admin/(panel)/menu/page.tsx` stays the page; it reads programs, dishes and the whole menu
  (`menu_items`, 870 rows of five small columns) once, and passes the board the day's rows and, per dish, the cycle days
  it is served on. `?variant=` is ignored (old links still open the day).
- **Client**: `menu/DayBoard.tsx` (state of the day: per program and meal the dish, per level the grams),
  `menu/DishPicker.tsx` (dialog). `menu/MenuWorkspace.tsx` keeps the unsaved-changes guard and the day grid and loses
  the calorie-level strip. `menu/DayEditor.tsx` is removed.
- **Pure logic**: `src/lib/admin/menu-board.ts`
  - `servedSlots(mealsPerDay)`: 5 or more → all five; 4 → without the second snack; 3 → without both snacks; a level
    that already has a row in a slot is served there whatever the count says.
  - `sharePortion(slot, slots, targetKcal, kcal100)`: grams of one meal from its calorie share.
  - `fitDay(targetKcal, meals)`: grams for a whole day. Start from the shares, round to 5 g inside the limits, then
    move single meals by 5 g while that brings the total closer to the target.
  - Shares of the day's calories: breakfast 25, snack 10, lunch 30, second snack 12, dinner 23; with four meals
    27 / 13 / 35 / 25; any other set of meals: the five-meal shares scaled to 100. Limits: breakfast 150–450 g,
    snacks 120–450 g, lunch and dinner 200–650 g. A dish with 0 kcal keeps its default portion.
  - `buildBoard(programs, menuOfDay)` / `boardRows(board)`: database rows ⇄ board state. If a program's levels hold
    different dishes in one meal (possible in old data, not present now) the cell is "mixed": it shows each level's
    dish with a caution, and choosing a dish replaces them all.
- **Server action**: `saveMenuBoardDay(day, levels, start, rows)` in `src/lib/admin/menu-actions.ts` (`requireStaff`,
  as today). `levels` are the board's calorie levels; `start` and `rows` are the day's `{ variant_id, slot, dish_id,
  weight_g }` of those levels as the board was loaded and as edited. It checks the day, that every level exists,
  slots, whole grams 1…2000, one row per level and slot, then writes only the (level, slot) pairs that differ between
  `start` and `rows`. If any such pair is no longer in the database as in `start`, someone else changed it: the whole
  save is refused with a "reload" message and nothing is written. Writes are one upsert of the changed rows and one
  delete by id of the rows taken off. Then `updateTag(CATALOG_TAG)`, `notifySiteChange` for each level that changed
  and `scheduleTelegramDrain()`, and a `wrote` flag makes the board refresh its baseline, also after an error.
  `saveMenuDay` and `copyMenuFromVariant` are removed with their copy.
- Nothing else reads differently: the site, the kitchen sheet, the ration print, ration costs and the Telegram menu
  card keep reading `menu_items`.

## Data model

- **Slice 1, 3: none.**
- **Slice 2** (migration `0043_dish_meal_type.sql`, additive): `dishes.meal_type text null check (meal_type in
  ('breakfast', 'snack', 'main'))`, filled once from where each dish stands on the menu today (the kind of slot it is
  used in most: breakfast → breakfast, the two snacks → snack, lunch and dinner → main; a dish not on the menu stays
  empty). No policy changes: `dishes` already has staff-write and public-read policies, and the column holds nothing
  private. The site does not read it.

## Design rules

- Admin kit only (`adm-*` classes, `Panel`, `Badge`, `Notice`, `SearchField`, `MacroLine`, `TopBarActions`), brand
  tokens from `admin.css`; no new colours. A program's own tag colour marks its column, as on Programs.
- **Wide screens** (from `lg`): the programs sit side by side and the meal rows line up across them; the page uses
  the shared 90 rem width. **Phones**: the programs stack as cards, each with its five meals and totals; nothing
  scrolls sideways. Checked at 393 × 660, 1024, 1440 and 2494 px.
- Nothing is cut: dish names wrap. Controls are 44 px under a finger. Numbers are tabular.
- States: an empty meal is a dashed "Choose a dish" button; a level that does not get a meal shows "—" and an empty
  grams field; totals are positive within ±5 % of the target and caution outside; load failure and "no dishes yet" as
  today; the picker says so when nothing matches.
- Copy in every admin locale file that exists when the slice is built (`src/i18n/admin/*.ts`, the `menu` section):
  ru and uz always; uzc while it is there (another thread is replacing it with English, then `en`). Dish names in the
  reader's language with the second language under it in the picker.
- Keyboard: the picker is a dialog with focus kept inside, Escape closes, focus returns to the cell.

## Slices

1. **Day board.** The screen above on the existing tables: page, `DayBoard`, `DishPicker`, `menu-board.ts`,
   `saveMenuBoardDay`, copy in three languages, removal of the per-level editor and the copy panel. Tests: the gram
   fit as plain tests (target hit within the step, limits kept, four-meal day), and a Playwright spec for the board
   (open a day, choose a dish through the picker, grams filled, fit, save; phone layout without sideways scroll).
   The Overview's "menu readiness" links keep working.
2. **Meal type on dishes.** Migration 0043; the dish form gets "Meal type" (breakfast / salad or snack / main dish);
   the dishes list can be filtered by it; the picker lists dishes of the meal's type first and the rest under
   "Other dishes".
3. **A program's 30 days.** `/menu/cycle?program=…`: one program, 30 rows × five meals with dish names, repeats
   inside 10 days marked, each day a link into the board; opened from the board ("All 30 days") and from Programs.

Possible later, not planned: food cost and margin per ration on the board (owner only, from `ration_costs`).

## Risks and open questions

- **One dish per program per meal.** The board no longer offers different dishes for two calorie levels of one
  program on the same day (the grams still differ, and a level can skip a meal). Today's menu never does that.
  Recommended; confirm with the owner.
- **Meal type** (slice 2) changes the data model: one new column on `dishes`, filled from today's menu. Asked before
  building slice 2.
- Sharing rule in the picker (breakfast, lunch and dinner for all programs, snacks per program) is only the default
  of the ticks; it follows `docs/plans/dietitian-menu.md`.
- Another thread is changing admin layout files (`MenuWorkspace.tsx`, `e2e/admin-iphone.spec.ts`,
  `e2e/admin-layout.spec.ts`, `scripts/e2e-mock-supabase.mjs`) in the same checkout. This work ships after it, and
  commits only its own files.
- Two statements per save (upsert, then delete) are not one transaction: a failed delete leaves a removed meal in
  place and the error is shown; saving again fixes it.
