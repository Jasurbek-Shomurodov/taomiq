# Plan · Cost history: price changes apply from now on, and food cost in Finance

Requested by Jasurbek on 9 December 2026, after the ingredient catalogue
([ingredient-catalogue-program-cards.md](ingredient-catalogue-program-cards.md)) shipped:

1. "Do we have good coverage on this in the financial analysis pages too?"
2. "When a tech ingredient changes it should affect from that point onwards, not the previously calculated prices
   or reports or finance."

## Where it stands today

| Figure | Where | Stored or live |
|---|---|---|
| Money spent on ingredients | Purchases → ledger expense, month close (0013, 0015, 0022) | **Stored.** A receipt keeps its own amounts; a closed month is frozen |
| Dish cost (batch, per 100 g, per portion) | Tech cards (`dish_costs`, 0023) | **Live**: today's usual price × today's recipe |
| Ration cost and margin per level | Finance → Month, `RationCostPanel` (`ration_costs`) | **Live**: today's prices, recipes and 30-day menu |
| Bought against used | Purchases → Usage (`ingredient_usage`) | Bought is stored; **used is live**: today's recipes and menu applied to past days |
| Shopping list with amounts | Kitchen → Shopping | Live, and rightly so (it looks ahead) |

So real money never moves, but every estimate is recalculated from the present: change a price, a recipe or a menu
place and the estimate for last week changes with it. Nothing records what an ingredient cost before. Finance has
no food cost of a month, no share of revenue, no margin over time and no view of price changes.

## Decisions

1. **Two kinds of figures, said on every screen.** *Now* figures (dish cost, ration cost panel, shopping list) stay
   live: they answer "what does it cost at today's prices". *Past* figures are read from a daily record and never
   recalculated.
2. **A day is costed once.** At the end of each Tashkent day the system stores what that day's delivered rations
   needed and cost, using that day's usual prices, tech cards and menu. A later change to any of the three does not
   touch stored days. A change made during a day counts for that day (it is costed at its end).
3. **Every price change is kept** with its date, old and new price and who changed it.
4. **Food cost is analysis, not a second expense.** Purchases are already the ingredients expense in the ledger and
   the month result. The stored food cost is shown beside it (theoretical use against what was really bought) and is
   never added to expenses, the result or a closed month's figures.
5. **History starts the day this ships.** Earlier days cannot be reconstructed honestly, so they show "no record",
   never a guess. Production has no orders with tech cards before this date anyway.
6. **A missed day is filled late, and marked.** If the nightly run did not happen, the next run (or the owner opening
   Finance) fills the gap with the data as it is then, and those days carry a "recorded late" mark.

## User flow

- **Ingredient** (owner, manager): the form shows the price history (date, old → new, who). The price sheet shows
  when each price last changed. Saving a price anywhere records the change.
- **Finance → Month** (owner): new panel **Food cost of the month**: rations delivered, theoretical food cost (sum
  of the stored days), its share of the month's revenue, cost and margin per level (rations × the level's price per
  day against stored cost), and beside it what was really bought that month (the ledger's ingredients expense) with
  the difference. Days without a record or with incomplete costing are counted and named, never filled with zeros.
  The existing ration cost panel stays and is titled as today's prices.
- **Finance → Year**: food cost and its share of revenue per month as a trend, next to the existing figures.
- **Finance → Month, price changes**: the month's price changes, largest rise first, with the effect on a ration
  where it can be worked out.
- **Purchases → Usage**: "used" for past days comes from the stored days; today (not yet stored) is live and marked.

## Data model

### Migration `0037_ingredient_price_history.sql` (additive)

- `public.ingredient_price_changes`: `id`, `ingredient_id` → ingredients, `old_price bigint null`,
  `new_price bigint null`, `changed_at timestamptz default now()`, `changed_by uuid null` → auth.users (set null).
  Check: old and new differ. Index `(ingredient_id, changed_at desc)` and `(changed_at desc)`.
- Trigger on `ingredients` after insert (when a price is given) and after update of `usual_price` (when it really
  changed): writes one row. Works for the form, the price sheet (`ingredient_prices_save`) and any later writer.
- RLS on: owners and managers read (`private.can_handle_stock()`); no client writes, no update, no delete.
- Backfill: none (the 144 seeded rows have no price). An ingredient that already has a price gets one opening row
  (`old_price null`) so its history has a start.
- As built (slice 1): two more columns, `opening boolean` (the backfilled row, not a change; it implies `old_price
  null`) and `changed_by_name text` (the staff display name at the time, so a removed account's changes still say
  who; '' when there is none, never an email, because managers read this table; the screens show "—"). Append-only is enforced by triggers too (no update but the account's set-null, no delete,
  no truncate), and `service_role` has no write grant. `public.ingredient_price_last_changed()` (owners, managers)
  gives the price sheet each ingredient's latest real change.

### Migration `0038_cost_days.sql` (additive)

- `public.cost_days` (one row per stored day): `day date primary key`, `cycle_day int`, `rations int`,
  `rations_costed int`, `food_cost bigint null` (null when nothing could be costed), `recorded_at`, `late boolean`.
- `public.cost_day_levels` (per day and calorie level): `day`, `variant_id`, snapshot of `program_name`, `kcal`,
  `price_per_day`; `rations int`; `ration_cost bigint null` (cost of one ration that day; null when the menu is not
  full or a dish has no cost, by the rule of `ration_costs`); `missing int`. PK `(day, variant_id)`.
- `public.cost_day_ingredients` (per day and ingredient): `day`, `ingredient_id`, snapshot of the three names,
  `category_id` and `unit`; `quantity numeric(14,3)` in the purchase unit; `unit_price bigint null` (that day's usual
  price); `amount bigint null`. PK `(day, ingredient_id)`.
- All three: RLS on, the owner reads everything; managers read `cost_day_ingredients` quantities through the usage
  function only (they never see a finance figure they do not see today). No client writes.
- `private.record_cost_day(p_day date, p_late boolean)`: computes the day from the same private rules the live
  functions use (`private.ration_counts`, `private.tech_card_rows`, `private.line_cost`, the menu and cycle anchor),
  writes the three tables in one transaction; does nothing when the day is already stored. Which rations count: the
  rule of `ingredient_usage` (delivered: paid, active, completed, and cancelled-after-payment days before the
  cancellation).
- `public.record_cost_days()`: security definer; callable by the owner and by the server's secret key (the nightly
  job); stores every day from the day after the last stored one (or the ship date) up to **yesterday**, and today
  too when called after 23:30 Tashkent (as built: yesterday only, never the running day; late after 03:00 of the next day); days before the calling day are marked late when they are more than one day
  old. Returns the days written. Idempotent and safe to call twice at once (advisory lock).
- Read functions, owner only: `finance_food_cost(p_from, p_to)` (totals, per level, per day, days without a record,
  purchases of the period from the ledger for the comparison), `finance_food_cost_year(p_year)`,
  `ingredient_price_moves(p_from, p_to)` (owners and managers: changes of the period with % and, for the owner, the
  effect on a ration at today's recipes).
- `public.ingredient_usage` is replaced (same arguments, same result shape plus `used_live_from`): `used` for stored
  days is read from `cost_day_ingredients`; only days not yet stored are calculated live.
- Nothing in the ledger, the month close or `finance_month_closes` is changed.

**As built (slice 2)**, beyond the list above (the migration's header documents every function's JSON):

- `cost_days` also keeps `no_menu_rations`, a `dishes` snapshot (each dish delivered that day with its card's state,
  portions and grams, so the Usage tab's "uncounted dishes" for a stored day are that day's) and `redone_at`. A day
  without rations is stored too (food cost 0), so "no record" always means "not recorded". `food_cost` is null exactly
  when the day had rations and none could be costed (a check constraint), and it is Σ rations × the stored, rounded
  ration cost of the costed levels.
- `cost_day_levels` also keeps `meals_per_day` and `menu_items`; `variant_id` has no foreign key (the record outlives
  a removed level).
- One private function, `private.cost_compute(from, to)`, holds the rule of a day; the record and the live part of
  `ingredient_usage` both call it, so a day stored tonight equals what the live figures say tonight (the local test
  proves it). `private.cost_record_start` holds the first day (the day the migration runs).
- Timing: the schedule runs at **00:10** Tashkent and stores **yesterday**, a finished day; the catch-up never stores
  the running day, so a schedule firing early or late changes nothing but the late mark. A day recorded at or after
  **03:00** of the next day is late (a morning catch-up from Finance is late). Changes made between midnight and the
  run count for the day being recorded.
- At most 62 days are stored per call (`more: true` says the rest come on the next call).
- Closed months: the catch-up never writes a day up to `private.finance_locked_through()`. Those days stay
  unrecorded, the run reports them (`skipped_closed`), Finance lists them as unrecorded with reason `month_closed`,
  Usage calculates them live and says why, and later days are stored as usual.
- Quantities are stored to the millionth (`numeric(18,6)`) and the live calculation rounds each day to the same
  scale, so stored and live "used" agree exactly over any period; outputs show the thousandth. A stored amount is the
  stored quantity × that day's price.
- Unknown is null, never 0, at every level of `finance_food_cost` and `finance_food_cost_year` (period, month, level,
  year totals): food cost is null when there were rations and none could be costed, or nothing is recorded. When only
  some rations were costed, the partial sum is kept, `partial: true` is set, and the share of revenue and "purchases
  minus food cost" are null, so the screen can say the figure covers N of M rations.
- `ingredient_usage` names its sources explicitly: `record_start`, `stored_days`, `live_days`, `live_ranges`
  (`[{from, to, reason}]`, reason `before_history`, `month_closed` or `not_recorded`) and `recorded_ranges`.
  `used_live_from` stays for callers; the Usage tab reads the ranges.
- Finance's catch-up is `catchUpCostDays()` (React `cache`, one call per request). The Finance layout calls it; a
  layout and its page render concurrently, so a slice 3 page that reads the record awaits it itself first (no second
  call).
- The redo is its own function, `public.redo_cost_day()` (owner only, the latest stored day only, refused in a closed
  month, one audit line `finance · changed · cost_days:<day>`), not a flag on `record_cost_days`. No button yet: the
  Finance screens of slice 3 can offer it.
- `record_cost_days()` accepts the owner's session or the server's secret key (the request's role is `service_role`).
  The nightly route reuses `CRON_SECRET` (no new variable). Schedule `costs-daily`: `10 0 * * *` Asia/Tashkent.

### The nightly run

`vercel.json` gains a second schedule (planned 23:45; as built **00:10** Asia/Tashkent, storing yesterday: see "As built" above) for a new route `/api/costs/daily`, protected the same
way as `/api/telegram/daily`, calling `record_cost_days()` with the secret key. No new environment variable if the
existing schedule's protection can be reused; otherwise the plan stops and names the variable for Jasurbek to add.
The owner opening Finance also triggers the catch-up, so a missed night heals itself.

## Design rules

- Admin kit and tokens only (`Panel`, `StatTile`, `Notice`, `Badge`), tabular numbers, phones first.
- Every past figure names its basis ("по записям за каждый день"); every live figure says "по сегодняшним ценам".
- Unknown is "—" with the reason and a count of the days concerned, never 0. Late days carry a small mark.
- Copy in `ru`, `uz`, `uzc`. Managers never see revenue, margin or the result.
- Demo mode and the e2e mock get the new tables and functions.

## Slices

1. **Price history.** Migration `0037`, history on the ingredient form, "last changed" on the price sheet, mock and
   e2e. Cold review (money, migration).
2. **Daily record.** Migration `0038` without the Finance read functions' screens: tables, `record_cost_days`, the
   nightly route and schedule, `ingredient_usage` reading stored days, the Usage tab's "live from" mark, local
   tests that change a price, a recipe and a menu place after a day is stored and prove the stored day does not
   move. Cold review (money, migration, a route callable from outside).
3. **Food cost in Finance.** Month panel, per-level margin, bought against used, the year trend, the month's price
   changes; the existing ration cost panel retitled as today's prices. Cold review (money).

   **As built (slice 3)**, UI only, no migration:
   - Reads go through `src/lib/admin/finance/food-cost.ts` (`loadFoodCost`, `loadFoodCostMonths`, `foodCostTotal`,
     `loadPriceMoves`, `loadLatestCostDay`); every panel awaits `catchUpCostDays()` first. Nulls stay nulls end to end.
   - Finance → Month: `FoodCostPanel` ("Себестоимость продуктов за месяц", badge "по записи за каждый день") with
     rations, food cost (partial badge and "только N из M рационов"; "только за N из M прошедших дней" when days are
     missing; "посчитаны все" only when both rations and days are complete), share of revenue (labelled an estimate) and
     bought minus used. Revenue and purchases cover every day of the period, so the share and the difference are shown
     only when every finished day is recorded (today does not count against it) and every ration was costed; otherwise
     "—" with the reason ("себестоимость — за N из M дней, а выручка — за все", partial, no cost, no revenue). The
     running month is read up to yesterday (`finance_food_cost(from, yesterday)`), so its revenue and purchases cover
     the same days, with a caption saying so; today gets its own line in the days list.
     per-level cost, price per day and margin, and a "days of the month" list: one line per kind (before the record,
     closed month, not recorded yet, today, late, redone, not fully costed) with the count and the day ranges. A month
     wholly before the record shows "Запись себестоимости ведётся с <день>". `PriceMovesPanel` lists the month's price
     changes largest rise first (old → new, %, count, when, who, effect on one ration a day), each linking to the
     ingredient. The live `RationCostPanel` is retitled "по сегодняшним ценам" with a "сейчас" badge.
   - Re-record: a section at the foot of the food cost panel, shown on the current month and on the month holding the
     latest stored day. The form sends the day it showed; the action re-reads the latest stored day and refuses if it
     moved (another tab, the nightly run), then calls `redo_cost_day()` and says "<day> записан заново: было X, стало Y".
     Refusals: month closed (names the last closed day), nothing recorded, not owner. A closed month is also checked
     before showing the button (`loadLockedThrough`), so the button is replaced by a sentence; the database refuses
     anyway.
   - Finance → Year: one "Себестоимость продуктов" column (amount, its reason, and "Доля от выручки" under it, so the
     table keeps one extra column), and the same lines in the narrow cards. The window spans two calendar years, so
     both years' `finance_food_cost_year` are read and merged by month. Today is taken out of each month's counts
     (`monthCoverage`): a month's share is given only when all its finished days are recorded and every ration costed;
     the running month's share uses `finance_food_cost(month start, yesterday)`. The window total sums the food cost of
     every recorded day (with "записано N из M дн.") and gives a share over the fully recorded months only, saying how
     many ("только полностью записанные месяцы: N из M"), or "—" when there is none. The table keeps its `@3xl`
     breakpoint with a 56rem minimum width inside its sideways-scrolling wrapper.
   - Help topics: `recordedFoodCost`, `boughtVsUsed`, `priceMoves`.
   - The e2e mock answers `finance_food_cost`, `finance_food_cost_year`, `ingredient_price_moves`, `redo_cost_day`,
     `cost_days` (latest day), `finance_monthly_cashflow` and `finance_totals` from a record built relative to today
     (`costRecord`); `e2e/admin-food-cost.spec.ts` covers partial, unknown, unrecorded, before-the-record, re-record,
     closed-month refusal, price changes and the Year column.

   **As built (fixes after the code review, migration `0039_cost_history_fixes.sql`, additive):** 0037 and 0038 were
   already on production, so the fixes are a new migration; its header documents every change.
   - **Holes are filled.** The catch-up (`private.record_cost_days_at`, replaced) no longer resumes after the latest
     stored day: it stores every day without a record after `greatest(record start − 1, the last closed day)` up to
     yesterday, at most 62 a call (`more`), late by the 03:00 rule: yesterday first when it is missing (on time by the
     usual rule, so a long backlog never pushes the night's own day out), then the oldest gaps with the rest. So a day skipped while its month was
     closed is recorded once the month is reopened (it was called "not recorded yet" and now really is), and so is a
     day missing for any other reason. Days up to the last closed day are still never written; `skipped_closed` names
     the first and last unrecorded day of the closed months on or after the record's start, on every call while such
     days exist (before: only on the call that passed them). `redo_cost_day()` is unchanged and still re-records the
     stored day with the greatest date, never a hole filled later.
   - **On the menu, effect unknown.** `ingredient_price_moves` (replaced, same arguments, every key kept) sets `on_menu`
     when any line of a menu dish's tech card uses the ingredient, whether or not it converts to the purchase unit; the
     effect on a ration is null when any such line cannot be converted (never the convertible part alone). New key
     `effect_unknown_reason`, the first that holds: `no_price` (no price before or after), `unit_changed` or
     `unconvertible` (null when the effect is known or the ingredient is not on the menu). The panel says "влияние не посчитать" (or "…: сменилась единица"), never "нет в
     меню", for such an ingredient.
   - **Each price has its unit.** `ingredient_price_changes` gains `unit`, `pieces_per_unit` (what `new_price` is per),
     `unit_changed`, `old_unit`, `old_pieces_per_unit` (what the price before was per, only on a unit change). The
     trigger function is replaced to fill them, and a second trigger, `ingredients_unit_history` (after update of
     `unit`, `pieces_per_unit`), writes a row when the unit alone changes while a price is set: `old_price` null (the
     0037 check forbids old = new), `new_price` the unchanged price, `unit_changed` true, so the price before is
     `new_price` per `old_unit`. A pack counts as another unit when its number of pieces changes; for kg, l and pcs the
     number of pieces does not change what a price is per, so it writes nothing. A unit changed while there is no price
     writes nothing either (a first price compares with nothing). Existing rows were backfilled with the ingredient's
     unit then (the one UPDATE of the migration, of the new columns only, with the append-only guard off for that
     statement and on again, the three in one `do` block so they are atomic however the file is run, as 0016 does; no
     client can update the table).
   - `ingredient_price_moves` gives `unit_before`, `pieces_per_unit_before`, `unit_after`, `pieces_per_unit_after` and
     `unit_changed` (both prices known and per different units); then `change` and `change_pct` are null, so 10 000 per
     kg → 500 per piece is "сменилась единица", not −95 %. The effect also needs the price after to be per the
     ingredient's unit now (what the tech cards convert to). The ingredient form's history and the Finance price changes
     label each price with its own unit (a pack with its size when two sizes meet) and show "сменилась единица" instead
     of a percentage. `ingredient_price_last_changed` is unchanged (a date only; a unit change counts as a change).
   - The form's "earlier changes" count leaves the opening row out when it is past the listed ones (one extra count
     query, only for a history longer than the list), and the price sheet reads `ingredient_price_last_changed` page by
     page.
   - Local tests: `supabase/local-test/cost_history_fixes.test.sql` (holes, reopen, the 62 cap, yesterday first in a
     long backlog, redo, unconvertible lines, a missing price named before a unit change, units). e2e: the mock's rice (a fifth category, grains) has a 33-row history ending with kg → piece;
     `admin-cost-history.spec.ts` and `admin-food-cost.spec.ts` check the unit labels, the missing percentage, the
     effect wording and the count of earlier changes.

Each slice leaves `main` working.

## Risks and open questions

- **Only as good as the tech cards.** A day whose dishes are not all costed has no ration cost; the panel counts
  such days instead of hiding them.
- **Revenue and food cost use different clocks**: revenue is counted on the payment day (the cash rule), food cost
  on the delivery day. The share of revenue is therefore labelled an estimate; the per-level margin (rations ×
  price per day against stored cost) does not have this problem.
- **A wrong price typed and fixed the next day** leaves one stored day at the wrong price. The owner can re-record
  the latest stored day only (`record_cost_days` with a "redo yesterday" flag, logged in the audit trail); older
  days stay frozen. Decide in slice 2 whether this is needed at once.
- **Re-record race (accepted).** The re-record action checks that the latest stored day is still the one the owner
  confirmed, then calls `redo_cost_day()`, which re-records whatever day is latest at that moment. If the nightly run
  stores a new day in the milliseconds between the check and the call, the new day is re-recorded instead (at the same
  prices it was just stored with, so its figures do not move, though it is marked re-recorded) and the call is in
  the audit log. Accepted for now; the
  later fix is a `p_day` argument to `redo_cost_day()` that the function checks against the latest day itself (needs
  a migration).
- **Vercel schedule availability** (public beta) and its protection: if the route cannot be protected without a new
  secret, Jasurbek has to add one variable in Vercel.
