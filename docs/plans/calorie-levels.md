# Calorie levels: add, edit kcal, archive, delete unused; managers by an owner switch

Requested by Jasurbek on 14 December 2026: "can you tell me how can my managers add new calorie levels or remove
existing ones edit the calorie levels?" Then "yes build this" to the offered design: add a level (kcal, price per day,
meals), edit a level's kcal, archive instead of delete (hard delete only when nothing refers to the level), and keep
the page owner-only with an **owner switch that lets managers work on calorie levels only, not prices or revenue**.

## Today (production, 14 December 2026)

- Six levels: LIGHT 1200 (4 meals, hidden) / 1500 (hidden), BALANCE 1800 / 2200, PROTEIN 2000 / 2500. Live orders:
  BALANCE 1800 (1), PROTEIN 2500 (2). Every level has a full 30-day menu (120 / 150 rows). `cost_day_levels` empty.
- `program_variants`: `kcal 500–6000`, `meals_per_day 1–8`, `price_per_day >= 0`, `sort`, `active` ("On the site"),
  `unique (program_id, kcal)`. Writes: owner only (policy "staff write variants", 0003). Public read: `active or
  is_staff`.
- References: `orders.variant_id` (FK, `on delete restrict`; orders snapshot `program_name`, `kcal`, prices),
  `menu_items.variant_id` (FK, `on delete cascade`), `cost_day_levels.variant_id` (no FK, cost history).
- Ordering (`private.order_plan_price`, 0041; and 0045 promotions' `order_quote`) already requires `v.active`.
- Programs page and `saveProgram` edit price, meals and "On the site" of existing levels only. Nav item `programs` is
  `roles: OWNER`.

## Rules

- **Archived** = `program_variants.archived_at is not null`. An archived level is never on the site
  (`archived_at is not null` ⇒ `not active`, check constraint), cannot be ordered (follows from `active`), and is left
  out of the menu board, 30-day view, ration print list, kitchen sheet level list, ration costs, the Overview's menu
  readiness and the admin "new order" / "change level" choosers. Its menu rows, orders and cost history stay. Restore
  brings it back hidden (`active = false`); the owner turns it on.
- **Archive is refused while the level has a live order** (status new / confirmed / paid / active): the kitchen still
  cooks it. The message names the count and says to finish or move those orders first.
- **Delete** (hard) only when the level has no orders at all and no `cost_day_levels` rows. Its menu rows go with it
  (they are the level's own data). Enforced in the database, not only the UI.
- **Edit kcal or meals**: allowed only while the level has no live order (a paying customer keeps what they bought; past orders
  keep their snapshot). Must stay unique in the program, including archived levels ("a level of 1800 kcal exists in the
  archive: restore it instead"). After a kcal change the level's 30-day grams are re-fitted to the new target with
  `fitDay` (same dish per meal, as the menu board's "Fit grams": the level's own recipe copies keep the
  kitchen's portions, and the answer says so); a changed meal count re-fits too (`servedSlots`).
- **Meals per day: 3 to 5** (`servedSlots` has no one- or two-meal day).
- **Orders check their level** (trigger on `orders`, before insert and before a change of `variant_id` / `kcal`):
  the level is locked for share and must be on the site, not archived, with the order's kcal; this closes the race
  between an order in flight and an archive, kcal edit or delete.
- **Restore** drops the level's menu rows whose dish was archived meanwhile and says how many places to fill;
  `check_dish_archive` ignores archived levels' menus.
- **Add**: kcal, meals and (owner only) price per day. A new level starts **hidden** (`active = false`). Its 30-day menu
  is filled at once from the program's level with the nearest kcal (same dish per day and meal, slots by
  `servedSlots(meals)`, grams by `fitDay`; a level's recipe copy, migration 0050, becomes its main dish), so the board
  shows it complete; if the program has no other level, it starts
  empty. Sort: by kcal within the program (re-number `sort` of the program's levels by kcal after add / kcal edit).
- **On the site needs a price**: `active` ⇒ `price_per_day > 0` (constraint; production has no row breaking it).
- **Managers**: settings key `levels_managers` (boolean, default false), switched by the owner on Settings. When on, a
  manager sees Programs with **only the calorie levels** of each program: kcal, meals, menu link, add, edit kcal /
  meals, archive, restore, delete unused. No prices, no costs or margins, no "On the site", no program texts or photo,
  no durations, no promotions. A level a manager adds is hidden with price 0 until the owner prices it and turns it on.
  Admins never.

## Architecture

- **Migration `0046_calorie_levels.sql`** (additive; independent of 0045 promotions, which is not yet applied: either
  order works):
  - `alter table program_variants add column archived_at timestamptz` + check
    `program_variants_archived_hidden check (archived_at is null or not active)` + check
    `program_variants_active_priced check (not active or price_per_day > 0)`.
  - Settings row `levels_managers = false` (insert on conflict do nothing) and its value check in the settings
    catalogue trigger (boolean only), following 0017's pattern.
  - `private.can_edit_levels()`: owner, or manager while `levels_managers` is true. Security definer, `search_path = ''`,
    same shape as `private.is_owner()`.
  - Writes go through **security definer RPCs** (the table policy stays owner-only for direct writes, so the owner's
    `saveProgram` path keeps working); each checks `private.can_edit_levels()` and, for price / active, `is_owner()`:
    - `public.add_program_level(p_program_id uuid, p_kcal int, p_meals int, p_price int default null) returns uuid`
      (non-owner: `p_price` must be null; stored 0). Raises `duplicate_kcal` / `duplicate_kcal_archived`,
      `invalid_level`.
    - `public.update_program_level(p_id uuid, p_kcal int, p_meals int) returns void` — raises `live_orders` when kcal
      changes on a level with live orders, `duplicate_kcal*`, `archived`.
    - `public.archive_program_level(p_id uuid)` (raises `live_orders` with the count in the detail),
      `public.restore_program_level(p_id uuid)` (sets `archived_at = null, active = false`),
      `public.delete_program_level(p_id uuid)` (raises `has_orders` / `has_cost_history`).
    - Lock the level row (`for update`) before the live-order check; re-number sort inside the same function.
    - `revoke all … from public; grant execute … to authenticated`.
  - A `before delete` trigger on `program_variants` refusing when orders or `cost_day_levels` rows exist (covers the
    owner's direct table access too).
  - Audit trigger for `program_variants` (0019 §3i, as last redefined): also log `kcal`, `meals_per_day` and
    `archived_at` changes, and an `archived` / `restored` reading in the summary, so the Telegram change notice (0042)
    reports "LIGHT 1500 → 1600 kcal", "archived", "restored". Copy the latest body and change only that.
  - Functions that list levels and should skip archived ones (ration costs 0038/0039, the cost-day snapshot, menu
    readiness, anything with `from public.program_variants` that does not already filter `v.active`): add
    `and v.archived_at is null` where the list is "the levels we sell or plan"; leave order-driven reads (kitchen by
    orders, reports by order) alone. List each one touched in the migration header.
- **Server**: `src/lib/admin/levels.ts` (`"use server"`): `addLevel`, `updateLevel`, `archiveLevel`, `restoreLevel`,
  `deleteLevel`. Each `requireLevelsAccess()` (new in `auth.ts`: owner, or manager with the switch on, read with the
  session client), validates input (kcal 500–6000 integer, meals 1–5, price integer ≥ 0 owner only), calls the RPC,
  maps errors to copy, then on add / kcal or meals change fills or re-fits `menu_items` with the pure helper below
  (upsert of that level's rows; a failure there says "level saved, menu not filled: open the menu board"), then
  `updateTag(CATALOG_TAG)`, `notifySiteChange`, `scheduleTelegramDrain()`.
- **Pure logic** in `src/lib/admin/level-menu.ts` (unit-tested): `menuForNewLevel(sourceRows, dishes, kcal, meals)` and
  `refitLevel(rows, dishes, kcal, meals)` → rows, built on `servedSlots` and `fitDay` from `menu-board.ts`.
- **Reads**: `listPrograms(supabase, { archived?: boolean })` — default leaves archived levels out (every current
  caller stays right); Programs passes `archived: true` and shows them in a collapsed "Archive" list per program.
  The site's `getPrograms` already filters `active`. Admin order screens: the current level of an existing order is
  shown even if archived, but not offered.
- **UI** (`programs/Forms.tsx` and a new `programs/Levels.tsx`):
  - Per level row: kcal shown as now, plus an "Edit" that opens kcal and meals inline, and a "…" menu with Archive
    (confirm dialog; disabled with a reason while live orders exist) or Delete (only when unused; confirm says it
    cannot be undone).
  - "Add calorie level" button at the foot of the levels list: a small form (kcal, meals, price for the owner) that
    says the level starts hidden and its menu is filled from "BALANCE 1800" (the nearest level).
  - "Archive (n)" disclosure under the levels: each archived level with Restore and, when unused, Delete.
  - Level actions are their own small forms/actions, not part of the program's big Save, so a manager's view and the
  owner's view share them.
  - Manager view: the page renders only the levels block per program (no cost line, no price inputs, no switch).
  - Settings: a switch "Managers can manage calorie levels" with a hint ("add, change kcal and meals, archive; never
    prices") in the catalogue panel. Nav: `programs` visible to managers when the switch is on (layout already reads
    the staff row; read the setting there once).
- Telegram: `render.ts` change notice handles kcal / meals / archived / restored lines; the menu card (`menuDay.ts`)
  skips archived levels (it reads `active` already; confirm).

## Design rules

- Admin kit only (`adm-*`, `Panel`, `Notice`, `Badge`, existing confirm dialog), brand tokens; tabular numbers; 44 px
  touch targets; nothing scrolls sideways at 393 × 660; check 1440 and 2494 px.
- States: saving (busy button), saved, refused with the reason in words, archive disabled with its reason visible.
- All copy in `src/i18n/admin/{ru,uz,en}.ts` (whatever admin locale files exist), Telegram notices in Russian as
  today.

## Slices

1. **Database + owner UI.** Migration 0046; `levels.ts`, `level-menu.ts` (+ unit tests), `listPrograms` option, the
   Programs levels UI for the owner (add, edit kcal/meals, archive, restore, delete), filtering archived levels out
   of menu board / cycle / print / kitchen / order screens / costs / overview, audit + Telegram notice lines, copy in
   all admin locales, e2e mock support and a Playwright check of add → archive → restore on the Programs page.
2. **Manager access.** `levels_managers` switch on Settings, `requireLevelsAccess`, nav visibility, the levels-only
   view of Programs for managers (no prices / costs), e2e check that a manager without the switch is sent away and
   with it sees no price.

3. **Meals per level on the menu board** (Jasurbek, 14 December 2026: "for each calorie level managers should be able
   to pick meals too"). Reading taken: on the day board a level may take its own dish in a meal instead of the
   program's (a per-level "Different dish" choice in the cell; the cell shows each level's dish, as the existing
   "mixed" state), and a level's served meals can be ticked (which of the five slots it gets), not only derived from
   `meals_per_day`. No schema change: `menu_items` already holds one row per level, day and slot. Owners, managers
   and admins, as the board today.

   **As built:** a level's unticked meal is stored explicitly in `public.menu_skips (variant_id, cycle_day, slot)`
   (public read, staff write, cascades with the level). A level's day needs `servedSlots(meals_per_day)` minus its
   skips, plus any slot it has a dish in; a missing dish in a needed slot is "to fill". The same rule is used by the
   board, day grid, 30-day view, `ration_costs`, `private.cost_compute`, the Telegram menu card and the site
   (`private.menu_day_full`). A meal-count change keeps the skips the new count still serves. Managers cannot edit,
   archive or delete a level that is on the site (`level_on_site`).

## Risks and open questions

- Promotions (another thread) edits the Programs page (a Promotions tab), `render.ts`, the audit set-up and order
  pricing in the same checkout. This work stages only its own paths, pulls and rebases before shipping, and keeps 0046
  independent of 0045.
- Kcal edit refused under live orders may feel strict; the alternative (archive and add a new level) is the safe path
  and the message says so.
- A new level's menu is a fitted copy; the chef should still look at it on the board before turning it on.
