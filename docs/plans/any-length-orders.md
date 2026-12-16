# Orders of any length, with length discounts

Asked 16 Dec 2026 (owner screenshot of admin "New order"):

1. The length (Muddat / Срок / Length) takes any number of days the customer wants (1 day, 13 days…), not only 2/7/14/30.
2. Length discount: **5% from 7 days, 10% from 14 days** (instead of the per-length markups).
3. "Programs and prices says BALANCE 1800 kcal = 180 000, the order form shows 198 000."

## What item 3 really was

Not a stale read. The order form and the database both price as `level price × (100 + duration markup)`; the 7-day
length had `markup_pct = +10`, so 180 000 became 198 000 (order 1005, 16 Dec 06:59 UTC). Someone set every markup to 0
at 07:16 UTC the same day; `private.order_quote(<1800 level>, 7)` now returns 180 000. The fix for the future is this
plan: a length only ever lowers the level's price, and the form shows the level price, the length discount and the
total separately, so the number on "Programs and prices" is always the number on the order before discounts.

## Model

`public.durations` stays, but each row now means **"from this many days"** (a tier), not "a length you can pick":

| days | markup_pct | meaning |
|---|---|---|
| 2 (is_trial) | 0 | trial tier, 2–6 days (the trial promotion still covers exactly 2 days) |
| 7 | −5 | 7–13 days: 5% off |
| 14 | −10 | 14+ days: 10% off |
| 30 | −10 | 30+ days: 10% off (kept so the site's price tables keep their 30-day column) |

- A length is any whole number **1–60** (`ORDER_DAYS_MIN = 1`, `ORDER_DAYS_MAX = 60`, one constant in
  `src/lib/order/rules.ts` and the same numbers in SQL).
- The tier of a length = the row with the greatest `days ≤ length`; none (1 day) → markup 0.
- Price per day stays `pricePerDay(base, markup, promotionPct)` / `order_quote`'s arithmetic, rounded to 1 000.
- Promotions are unchanged: `promotions.durations` still lists exact lengths; empty = every length.
- `markup_pct` stays a column (audit log, Telegram, demo data read it); a negative value is a discount. New check:
  `markup_pct between -90 and 100`.

## Slice 1 — database (migration `0053_any_length_orders.sql`)

- `private.length_tier_markup(p_days int) returns numeric` (stable, search_path ''): the tier rule above.
- `private.order_quote`: `p_days` must be 1–60 else `invalid_days`; markup from `length_tier_markup`. Same outputs.
  `submit_order` and `staff_create_order` go through it, so they accept any length. Check every other function that
  reads `public.durations` by exact `days` (0018 `staff_edit_order` etc.) and make it use the same rule.
- Data: `update durations set markup_pct = -5 where days = 7; … = -10 where days in (14, 30); … = 0 where days = 2`.
  This is the price change the owner asked for (approval in the thread), applied with the migration.
- Check constraint on `markup_pct`.
- Local test in `supabase/local-test/` (1, 6, 7, 13, 14, 45 days; 0 and 61 refused; trial promotion still only on 2).

## Slice 2 — app

**Shared**: `lengthTier(durations, days)` and `lengthDiscountPct` in `src/lib/data/types.ts` (same rule as SQL);
`pricePerDay` unchanged. Demo data and the e2e mock use the new tiers.

**Admin "New order"** (`src/app/admin/(panel)/orders/OrderForm.tsx`, `orders/new/page.tsx`, `lib/admin/order-actions.ts`,
`lib/admin/order-form.ts`): the length dropdown becomes a number field (1–60, digits only, stepper buttons fine) with
quick picks 7 / 14 / 30. The summary ("Program and payment") shows: level price per day (the "Programs and prices"
number), the length discount line when there is one ("7+ days −5%"), a promotion line if any, price per day, total
(`formatSum`). The server action validates 1–60.

**Customer order form** (`src/app/[locale]/order/OrderForm.tsx`, `order/page.tsx`, `lib/order/actions.ts`): the
length chips stay as quick picks (from the tier rows, trial labelled as now) plus an "Other" choice that opens a
number field (1–60). `?days=` and repeat-order prefill accept any 1–60. Summary as on the admin form.

**Owner settings** (`programs/Forms.tsx` DurationsForm, `saveDurations`): relabel as "Length discounts": each row
"from N days" with a **discount %** field (0–90; stored as `-discount`). Hint text explains the rule.

**Site price tables** (`ProgramPrices`, prices page, structured data, llms.txt, calculator, home "from"): keep listing
the tier rows; make sure a negative markup shows as a lower price and the "from … per day" is the lowest. Copy that
says "choose 2, 7, 14 or 30 days" (FAQ, order page, llms.txt) says any length from 1 to 60 days, 5% off from 7 and
10% off from 14 — uz, ru and en.

Copy in uz / ru / en for every new string. Money through `formatSum` / `MoneyInput`; no dates added.

## Risks

- Order pricing = money: cold review required.
- Telegram cost/margin card reads `markup_pct`: check it still means "price after length".
- Any code that does `durations.find(d => d.days === days)` for pricing must switch to `lengthTier`.

---

# Slice 3 — length discounts as editable ranges (asked 16 Dec 2026, 14:38)

The owner: "from 1 day to 3 days 10%, from 3 days to 7 days different; a range, selectable and editable by the manager."

## Model

- `public.durations` gains `max_days int null` ("to", inclusive; null = no upper end). A row is now a **range**
  `days`..`max_days` (`days` stays the primary key and means "from"). Check: `max_days is null or max_days >= days`;
  both within 1..60 (existing rows: 2, 7, 14, 30 are fine).
- Ranges may not overlap (two rows covering one length). Enforced in the database (a constraint trigger or an
  exclusion constraint on `int4range(days, coalesce(max_days, 60), '[]')` with btree_gist if available; a trigger is
  fine) and in the save action, with a clear message. Gaps are allowed: a length in no range gets no discount.
- `private.length_tier_markup(p_days)`: the markup of the row whose range contains `p_days`; none → 0.
  `lengthTier` / `lengthMarkup` / `lengthDiscountPct` in `src/lib/data/types.ts`: same rule. Rounding unchanged.
- Migration data (additive, new column only): 2→6, 7→13, 14→29, 30→null. Same prices as today for every length.
- `is_trial` stays on its row; the trial promotion still matches exact lengths.
- Who edits: **owners and managers** (the owner said "manager"). Change the write policy on `public.durations` to
  owner or manager (use the role helper from 0012_manager_role.sql), and the save action's guard to match. Managers
  see this card on their Programs page (the rest of the owner's prices stay hidden from them).
- Audit trigger (0019) must keep logging insert / update / delete including `max_days`.

## Settings card "Length discounts" (programs/Forms.tsx DurationsForm, saveDurations)

- A list of rows, each: **From day** (1–60), **To day** (1–60, empty = "and more"), **Discount, %** (0–90), a
  delete button. An "Add range" button adds an empty row. One Save writes the whole list (insert / update / delete
  in one call: a security-definer-free plain upsert/delete under RLS is fine, or a small `save_length_discounts(jsonb)`
  function so it is atomic; prefer the function so a half-saved list is impossible).
- Validation before saving (client and server, same rule): whole numbers, from ≤ to, no overlaps, 0–90 %, at most
  ~12 rows. Errors name the row ("1–3 days overlaps 3–7 days").
- Row labels show the range: "1–3 days", "14+ days"; uz/ru/en (Russian plural forms as already done).
- Trial row: keep its "(trial)" mark; deleting it is allowed.
- Hint text: lengths in no range are full price.

## Everywhere else

- Order forms' discount line says the range ("Length discount 7–13 days −5%" / "14+ days").
- Customer quick-pick chips: the range starts (as now). Site price tables list one column per range labelled with
  the range. llms.txt / price-page rule text built from the rows, not hardcoded 5/10 % (check `length-words.ts`).
- Demo data, e2e mock and local SQL tests updated; new SQL test for overlaps refused, gaps = 0, edits by manager
  allowed and by anon / other staff refused.
