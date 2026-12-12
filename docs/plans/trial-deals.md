# Trial deals

Requested by Jasurbek on 12 December 2026 (screenshot of the order page, 2-day «Sinov» trial at 237 000/day):
"for experiences we should make deals. Those deals should be controlled by the settings in the admin app."

## Goal and user flow

- **Owner** (admin → Settings): a "Trial deal" panel with a switch (on / off), a discount in percent (5–90) and an
  optional last day (inclusive, Tashkent date). Saving updates the public site at once (catalogue cache tag).
- **Customer** (order page, prices page, program pages, home): while the deal is active, the trial duration card shows
  a badge «−20%», the discounted price per day and the regular one struck through. The order summary shows the
  discounted per-day price and total, and a line "Trial deal −20%". When the deal is active, the note "trial days cost
  the same as a week" is not shown (it would be wrong).
- The deal applies only to the duration marked as trial (`durations.is_trial`), for every program and calorie level,
  for orders from the site and orders staff create in the back office (both go through `private.order_plan_price`).
- Orders already placed keep their stored price (orders store `price_per_day` at submit time).

## Architecture

- One price rule, in two mirrored places, as today:
  - SQL `private.order_plan_price(variant, days)` (used by `submit_order` and `staff_create_order`) gains the deal:
    when the duration is the trial and the deal is active today in Tashkent, the per-day price is
    `round(base × (100 + markup) × (100 − pct) / 10 000 000) × 1000` (half up to 1 000 UZS); otherwise unchanged.
  - TS `pricePerDay(base, markup, dealPct = 0)` in `src/lib/data/types.ts`, integer arithmetic, same rounding; and
    `trialDealPct(deal, duration, now)` returning the percent that applies (0 when none). Every caller that prices a
    duration passes it: order form (site and back office), `ProgramPrices`, structured data, calculator suite,
    `llms.txt`, `lib/order/actions.ts` (the total in the notification), the prices page.
- Reading: `getOrderSettings()` / the catalogue reader in `lib/data/catalog.ts` reads `trial_deal` with the other
  public settings (public read policy already covers it). Demo data and `scripts/e2e-mock-supabase.mjs` get it
  (disabled by default).
- Writing: `saveTrialDeal` in `src/lib/admin/settings.ts` (owner only, like the other settings), validated by
  `settings-rules.ts` and again by the database; `updateTag(CATALOG_TAG)` so the site updates.

## Data model: migration `0041_trial_deal.sql` (additive)

- `public.settings` row `trial_deal` = `{"enabled": false, "percent_off": 20, "ends_on": null}`, inserted only when
  missing. **Off by default**: nothing changes on the site until the owner switches it on.
- New trigger `settings_check_trial_deal` (before insert or update on `public.settings`, only for key `trial_deal`):
  value must be an object with `enabled` boolean, `percent_off` integer 5–90, `ends_on` null or an ISO date;
  else `check_violation` (23514), which the settings action already turns into "invalid".
- `private.trial_deal_pct(p_is_trial boolean)` (stable, `search_path = ''`): the active percent or 0.
- `create or replace private.order_plan_price` with the same signature and outputs, the deal added. No grant,
  policy or column changes. Audit: settings writes are already audited if the settings audit covers all keys;
  otherwise add `trial_deal` to it in this migration.

## Design rules

- Badge in the brand accent, struck-through old price in muted text; mobile first; all copy in `uz`, `ru`, `uzc`
  (site and admin dictionaries). Admin panel uses the admin kit (`Panel`, inputs, switch) like the other settings.
- Empty / invalid states: percent outside 5–90 or a past end date shows the form error; an expired deal shows
  "ended" in the admin panel.

## Slices

1. Everything above in one slice (migration, price rule in SQL and TS, admin panel, site display, dictionaries,
   demo / e2e mock, an e2e check that the trial shows the discounted price when the mock deal is on and the regular
   price when off). Cold review (money).

## Risks

- Price shown vs charged: both sides use the same rule and Tashkent date; the server's price is what is stored.
- The catalogue cache (`cacheLife("hours")`) could show an expired deal for up to an hour after its last day ends;
  the client evaluates `ends_on` against the current Tashkent date too, so the form never shows a price the server
  would not charge.
