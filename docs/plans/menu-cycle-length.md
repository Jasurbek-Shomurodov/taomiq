# Editable menu cycle length (instead of a fixed 30 days)

Requested by Jasurbek on 14 December 2026 (screenshot of the day grid): "can you make this editable, for example we
want to have 10 different meal days so we should have 10". Data-model change asked for by him. Builds on
docs/plans/eight-meals.md (ship that first).

## Rules

- Setting `cycle_days` in `public.settings` (integer 1–60, default 30), checked in the database like the other
  settings. Written by the owner only (settings policy), from a "Days in the menu cycle" control on Kitchen → Menu
  (shown to the owner; others see the number). Saving asks to confirm and says what happens below.
- **Shortening** (30 → 10): days 11–30 are not deleted. Their `menu_items` / `menu_skips` rows stay and are simply out
  of the cycle: not on the board, not on the site, not cooked, not costed. The control says "days 11–30 are kept and
  come back if you lengthen the cycle". **Lengthening** shows the kept days again, or empty days.
- **Today keeps its day**: on save, `cycle_anchor` moves so the date today keeps its current cycle day when that day is
  inside the new length; otherwise today becomes day 1. Tomorrow onwards follow the new length. (Without this, every
  date would jump to a different menu day.) Both settings change in one database call.
- Cycle-day checks widen from 1–30 to 1–60 on `menu_items` and `menu_skips` (replace the check constraints with wider
  ones; no rows change).

## Everything that assumes 30

- SQL: `private.cycle_day(date, anchor)` reads the length (`private.cycle_days()`); every function using a day's menu
  (kitchen, cost_compute, ration_costs averages over the cycle, Telegram menu card/costs, menu readiness, site day
  functions, menu_day_full callers) uses days 1..cycle_days only. New RPC `public.set_menu_cycle(p_days int)` (owner,
  security definer, sets both settings, validates 1–60) — audit and the Telegram change notice name it.
- TS: replace the `CYCLE_DAYS` constant with the setting read once per request (admin) / cached with the catalogue
  (site, `CATALOG_TAG`): `cycleDayOn`, admin day grid, board prev/next wrap, 30-day view (rows = cycle length), repeat
  rule ("within 10 days" becomes min(10, floor(length / 2)) and must stay sensible for short cycles; with length ≤ 3
  repeats are not flagged), Overview menu readiness, Programs cost line ("N of L days"), site menu / program / goal
  pages ("Day n of L"), MenuSkeleton, llms.txt if it says 30, demo data and the e2e mock.
- Copy (uz, ru, en, admin and site): "30-day menu" / "30 дней" / "All 30 days" become length-neutral ("Menu cycle" /
  "Цикл меню" / "Menyu sikli", tab "Все дни" / "Barcha kunlar" / "All days") or take the number ("10 days").
- Orders and deliveries: a delivery date maps to a cycle day by the same function; nothing stored changes.

## Checks

Local SQL tests (cycle_day for 10 and 60, anchor move keeps today's day, shortening hides days from costs and kitchen,
lengthening restores them, owner-only RPC), plain TS tests for cycleDayOn and the repeat rule, e2e: owner changes the
length to 10 on the menu page, grid shows 10 days, site menu shows "Day n of 10", manager sees no control.
Screenshots of the menu page at 1440 and 393×660.
