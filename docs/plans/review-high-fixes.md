# Fixes for the high findings of the architecture review (30 Dec 2026)

Source: the review report (https://claude.ai/artifact/KGQYU7qgw4yGTKghv17qeL). The owner said on 30 Dec: skip the
database backup for now, continue with all others. This plan covers the other eight high findings.

Owner decisions this plan works from (the coordinator's recommended picks, which the owner did not object to):

- Late payment: the manager picks the new start date.
- Calories shown for level copies: calculated from the tech cards, **once the cards are checked** (so slice 8 builds
  the check screen and the switch, and switches nothing by itself).
- Trimming loss: per ingredient in the catalogue; the chef fills the values.
- Checks on push: add GitHub CI (this replaces the "don't add CI" line of the speed rule).

## Rules for every slice

- Read `AGENTS.md`, `DESIGN.md` (for any screen change) and the Next.js docs in `node_modules/next/dist/docs/` first.
- All copy in uz, ru and en (site dictionaries and the admin dictionary). Dates through `src/lib/dates.ts`, money
  through `formatSum` / `MoneyInput`.
- Migrations are additive only: new columns with defaults, new or replaced functions and triggers. No `UPDATE` /
  `DELETE` of existing rows, no drops, no type changes. If a slice seems to need one, stop and report it.
- Next migration number is 0055; take the next free number at build time (`ls supabase/migrations | tail -1`).
- New SQL functions: `security definer`, `set search_path = ''`, a role check through the `private.*` helpers,
  `revoke all ... from public` and explicit grants, like the neighbouring migrations.
- Other threads edit this checkout: touch only the slice's files, stage by path, never `git add -A`.
- Add or extend the tests that cover the changed code (unit tests beside the lib, the e2e mock in
  `scripts/e2e-mock-supabase.mjs` when an RPC changes shape).

## Slices

Each slice ships on its own and leaves `main` working.

### 1. Menu board picks use each level's own recipe

Problem: `chooseDish` (`src/lib/admin/menu-board.ts:429`) and the pickers in
`src/app/admin/(panel)/menu/DayBoard.tsx:608-640` write the main dish id to every level. Levels that have their own
copy (`dishes.base_dish_id = main`, `dishes.level_variant_id = level`, migration 0050) must get the copy.

- When a main dish is chosen for a program or a level, each level gets its own active, unarchived copy of that dish
  when one exists, and the main dish when none exists. The board already models per-level dishes (`mixed`,
  `sameMainDish`, `cellDish`): reuse that, so a cell whose levels hold copies of one main dish still reads as one dish.
- A level that receives a copy gets the copy's own portion (its default weight, the kitchen PDF's, rounded; as commit
  ed6f2fd), and only a level that falls back to the main dish gets its grams from `sharePortion`. A level that already holds that copy keeps its grams.
- The same resolution applies to every write path that places a dish: `chooseDish`, `chooseLevelDish`, QuickDish,
  "all programs", copy day / copy week if they exist, and the server save (the server must not trust the client:
  validate or resolve on save so a main dish is never stored for a level that has a copy of it).
- No schema change expected.

Done when: picking plov for a day stores each level's plov copy; unit tests cover a dish with copies for some levels
and none for others; the existing board tests pass.

### 2. Dish off and on keeps its level copies in step

Problem: `private.sync_dish_copies` (0050:77) sets `active = c.active and new.active`, and
`archived_at = coalesce(new.archived_at, c.archived_at)`, so switching a main dish back on, or restoring it from the
archive, leaves every copy off or archived.

- Migration: replace `private.sync_dish_copies` (and the trigger's column list if needed) so that when the main dish's
  `active` goes false → true its copies become active again, and when `archived_at` goes non-null → null the copies
  that were archived with it are restored. A copy that staff switched off by itself while the main dish was on should
  stay off if that can be told apart without new stored state; if it cannot, restoring all copies is the accepted
  behaviour (say which in the migration header).
- The migration changes no rows. Check the live data note in the report: all 603 dishes are active today, so there is
  nothing to repair.
- Test in `scripts/test-migrations.sh` style (the repo's migration tests) or a SQL test beside the others.

### 3. A new calorie level can be filled, and a changed level is re-fitted

Problem: `addLevel` (`src/lib/admin/levels.ts:159`) copies the nearest level's menu rows, which are that level's
copies; `private.check_menu_dish` rejects them (`dish_wrong_level`), the whole fill fails and the menu stays empty.
Changing only a level's calories keeps the old grams and reports success.

- Filling a new level: each source row's dish is mapped to its main dish (`base_dish_id ?? id`); the new level has no
  copies, so it gets the main dish with grams from `sharePortion` for its calories and meals (what `menuForNewLevel`
  does for main dishes already).
- Changing a level's calories or meals: rows on main dishes are re-fitted; a row that holds the level's own copy keeps
  the kitchen's portion (as "Fit grams", commit ed6f2fd), and the answer says so instead of a plain "saved". Meals a
  larger count adds come from the nearest level as this level's own copy, else the main dish.
- The level screen says, in all three languages, that the new level uses the main recipes scaled by weight until the
  kitchen gives it its own recipes.
- No screen to create copies is in scope.

### 4. The kitchen sheet names the level

Problem: `src/lib/admin/kitchen.ts` and the sheet's `DishRows` print a dish name and a weight; two levels with the
same dish and weight but different recipes (31 pairs today) look identical.

- A row built from a level copy shows its level: program name and kcal (for example "Balans 1200"). Rows of the same
  main dish, same weight and the same recipe (same dish id) still merge; rows with different dish ids never merge even
  when name and weight match.
- Applies to the on-screen sheet, the print sheet and any Telegram kitchen text that lists dishes per weight.
- Read `docs/plans/kitchen-day-sheet.md` first.

### 5. Late payment: the manager picks the new start date

Problem: the day counter runs from `orders.start_date` whether or not the order is paid. An order marked paid after
its start date has lost days and nothing can repair it (`setOrderStatus`, `src/lib/admin/actions.ts:381`;
`kitchen_orders_v2`).

- Rule, enforced in SQL: an order cannot move to `paid` while its `start_date` is before today (Tashkent date): it has
  already lost days. The move fails with a named error (`start_date_passed`) unless a valid new start date is given
  with it. An order that starts today or later is marked paid as before, whatever the hour.
- A new RPC (`staff_mark_order_paid`, migration 0056) takes the payment method and the new start date in one
  transaction: today up to 60 days ahead, a weekday for a weekdays-only order, not a paused day. It updates
  `start_date`, writes the order history (old and new date) and moves the status. Owners and managers only
  (`private.can_handle_orders`).
- Screen: when a manager marks such an order paid, the payment dialog shows a required start date field (`DateInput`)
  with a short explanation. The first day a new site order could start (cutoff hour, weekends and pauses skipped) is
  preselected; today and tomorrow are accepted too. Other orders are unchanged.
- Also add a confirmation step to "completed" (`OrderControls.tsx:137`): one tap must not finish an order.
- This slice touches money and orders: a cold review happens before the push.

### 6. Failures are reported

Problem: `submitOrder` catches a failure, logs to the console and shows the customer "failed"
(`src/lib/order/actions.ts:296, 353`); the two scheduled jobs (`telegram-daily`, `costs-daily`) can fail silently;
admin errors are left out of error tracking on purpose (`src/instrumentation.ts:12`).

- One helper, `reportFailure(scope, error, extra?)` in `src/lib/ops/`, used at every caught failure that a person
  should hear about: order saving (both places), the two scheduled routes, the Telegram outbox drain giving up, and
  the admin's `onRequestError` (admin errors report the route and the error name and message only).
- It does two things, both best-effort and never throwing: sends the error to PostHog error tracking when analytics is
  on, and queues one short Russian message to the staff Telegram group through the outbox ("Сбой: сохранение заказа…",
  with the scope, the time through `formatDateTime`, and no customer data). At most one message per scope per hour
  (a small table or a `settings` key, additive).
- Never include a phone, a name, an address or an order's contents in either channel.

### 7. Trimming loss per ingredient

Problem: cards hold net grams; the shopping list and cost treat net as purchased weight.

- Migration: `ingredients.loss_pct numeric not null default 0 check (loss_pct >= 0 and loss_pct < 95)`: the share of
  the purchased weight lost in trimming. Gross = net / (1 - loss_pct / 100).
- The ingredient form gets a "Trimming loss, %" field (owners and whoever edits ingredients today), with a one-line
  hint and an example.
- Readers: the shopping list / ingredient needs and the cost functions (`cost_days` snapshot, tech card cost, program
  cards) use gross weight for quantity to buy and for cost. Nutrition keeps using net grams.
- With every value at 0 nothing changes, so it ships safely; the chef fills the values afterwards.
- Past `cost_days` rows are not recalculated.

### 8. Calories of level copies from their cards

Problem: all 500 copies have `nutrition_from_card = false` with values typed from the PDF; 156 differ from their own
card by more than 5%.

- An owner screen (under the dishes / tech cards area) lists dishes whose stored nutrition differs from the
  card-derived value, with both numbers and the difference, worst first, and a per-dish and an "all shown" switch to
  "take nutrition from the card" (which sets `nutrition_from_card = true`; the existing triggers then write the card's
  values).
- Nothing is switched by a migration: the owner or chef does it after checking the cards.

### 9. Checks on every push

- `.github/workflows/ci.yml`: on push to `main`, run `npm ci`, `npm run build`, `npx tsc --noEmit`, `npm run lint`,
  the unit tests, `npm run test:e2e` (demo mode, no secrets) and `scripts/test-migrations.sh` against a Postgres
  service container. No secrets in the workflow. It reports; it does not block the Vercel deploy.

## Order

1 → 2 → 3 → 4 (level recipes, one area), then 5, 6, 7, 8, 9. Slices 1 and 3 both touch the menu libraries and go one
after the other; 2, 4, 5, 6 and 7 touch separate files.

## Open

- Slice 7 and 8 need the chef: loss values per ingredient, and a look at the cards before calories switch over.
- 64 of 151 ingredients have no price; cost stays incomplete until they are filled (not in this plan).
