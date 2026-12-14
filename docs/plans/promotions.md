# Promotions and discounts

Requested by Jasurbek on 14 December 2026 (screenshot of Programs & prices → "Terms and markups"):
"we should also add some kind of discounts for days trials or something new year days can you add this kind of feature."

## Goal and user flow

- **Owner** (admin → Programs → new tab **Promotions**): a list of promotions with their state (running, scheduled,
  ended, off). Create or edit one: name in uz / ru / en, percent off (5–90), first day and optional last day
  (inclusive, Tashkent dates), which terms it covers (any of the durations; none ticked = all), which programs it covers
  (none ticked = all), an on/off switch, and (slice 2) an optional promo code. Examples: "Trial days −10%" on the 2-day
  term with no end; "New Year −15%" on every term from 25 Dec to 7 Jan.
- **Customer** (order page, prices page, program pages, home, structured data, llms.txt): wherever a price per day is
  shown and a promotion applies to that program and term today, the price shows the badge «−15%», the discounted price
  and the regular one struck through, exactly as the trial deal does today. The order summary names the promotion
  ("New Year −15%"). With a code (slice 2), a "Promo code" field in the order form's contact step applies it and the
  summary updates.
- **Back office orders**: staff-created orders get the same automatic promotions (same SQL function). The order detail
  page and the Telegram order alert show the promotion name and the regular price (slice 3).

## Rules (sensible defaults, chosen without asking)

- **Percent off only** in this round. A fixed sum ("−50 000 сум") is ambiguous (per day or per order) and breaks the
  "price per day" model; add later if asked.
- **No stacking.** The single best promotion that applies wins (highest percent; ties: the one ending soonest, then
  the oldest). The markup of the term still applies first; the promotion comes off the marked-up price.
- Price per day = `round(base × (100 + markup) × (100 − pct) / 10 000 000) × 1 000` (half up to 1 000 UZS) — **the
  formula already in production** (0041). With pct = 0 it is the plain markup price. No existing customer's price
  changes: the live trial deal (10 % on the 2-day term, no end) is carried over as a promotion with the same numbers.
- An order stores its prices at submit time, as today. Promotions never re-price placed orders.
- Dates are Tashkent days (UTC+5), inclusive at both ends, compared on the server with `now() at time zone
  'Asia/Tashkent'` and on the client with `tashkentToday()`.
- Code promotions (slice 2) apply only when the code is typed; they are never listed to the public. Codes are case
  insensitive, stored upper case, `^[A-Z0-9]{3,20}$`, unique. Optional "once per phone": a phone that already has a
  non-cancelled order with that promotion cannot use it again.

## Architecture

- **SQL is the source of truth for the charge.** New `private.order_quote(p_variant_id, p_days, p_code text default
  null)` returns `program_name, kcal, regular_price_per_day, price_per_day, promotion_id, promotion_name,
  discount_pct`. `private.order_plan_price(uuid, int)` stays (same signature and outputs) as a thin wrapper, so nothing
  that calls it breaks. `public.submit_order` and `public.staff_create_order` are replaced (same signatures in slice 1)
  to call `order_quote` and store the promotion on the order.
- **TS mirror** in `src/lib/data/promotions.ts` (pure, not server-only): `parsePromotion(row)`,
  `activePromotions(list, today)`, `bestPromotion(list, { programId, days }, today)` → `{ id, pct, name } | null`,
  `promotionPct(...)`. `pricePerDay(base, markup, pct)` in `types.ts` is unchanged. Every caller that today uses
  `trialDealPct(deal, duration)` switches to `promotionPct(promos, programId, duration, today)`: order form (site and
  back office), `ProgramPrices`, structured data, home page, prices page, calculator suite, `llms.txt`,
  `lib/order/actions.ts`.
- **Reading:** `lib/data/catalog.ts` reads public promotions (active, no code, not ended) with the catalogue, under the
  catalogue cache tag; demo data and `scripts/e2e-mock-supabase.mjs` get a list (empty by default, one for the e2e
  check).
- **Writing:** `src/lib/admin/promotions.ts` server actions (owner only): create, update, switch on/off. Validated by a
  `promotion-rules.ts` and again by table constraints. `updateTag(CATALOG_TAG)` after each write. Audited through the
  existing audit trigger pattern (add `promotions` to it).
- **Retire the trial-deal path:** `src/lib/data/trial-deal.ts`, the Settings "Trial deal" panel and `trialDeal` in
  `getOrderSettings()` are removed in slice 1. The `trial_deal` settings row and `private.trial_deal_pct` stay in the
  database, unused (dropping them is a destructive cleanup for later, with Jasurbek's OK).

## Data model

### Migration `0045_promotions.sql` (slice 1, additive)

```
public.promotions
  id            uuid pk default gen_random_uuid()
  name          text not null  check 2..60 chars       -- uz (default locale)
  name_ru       text not null  check 2..60 chars
  name_en       text not null  check 2..60 chars
  percent_off   int  not null  check between 5 and 90
  starts_on     date not null  default (now() at time zone 'Asia/Tashkent')::date
  ends_on       date null      check (ends_on is null or ends_on >= starts_on)
  durations     int[] not null default '{}'   -- days values; empty = every term
  program_ids   uuid[] not null default '{}'  -- empty = every program
  active        boolean not null default true
  code          text null unique check (code ~ '^[A-Z0-9]{3,20}$')   -- used from slice 2
  once_per_phone boolean not null default false                      -- used from slice 2
  created_at, updated_at timestamptz (updated_at trigger like other tables)
```

- RLS on. `public read promotions`: `for select to anon, authenticated using (active and code is null)`.
  `staff read promotions`: `for select to authenticated using (public.is_staff())`.
  `owner write promotions`: `for all to authenticated using (private.is_owner()) with check (private.is_owner())`.
  Grants like the other catalogue tables.
- Index: none needed beyond pk/unique (a handful of rows).
- `public.orders` gains, all nullable / defaulted (existing rows untouched):
  `promotion_id uuid null references public.promotions(id) on delete set null`,
  `promotion_name text null` (the uz name at order time, so history survives edits),
  `discount_pct int not null default 0 check (discount_pct between 0 and 90)`,
  `regular_price_per_day int null`.
- Seed: one row from the live `trial_deal` setting, inserted only when the setting is enabled and no promotion exists:
  names «Sinov kunlari chegirmasi» / «Скидка на пробные дни» / «Trial days deal», `percent_off` = its percent,
  `durations` = the days of the `is_trial` duration, `ends_on` = its `ends_on`, `starts_on` = today.
- `private.best_promotion(p_program_id uuid, p_days int, p_code text)` (stable, `search_path = ''`, not callable by
  clients): the row as above. `private.order_quote` uses it. Defensive: anything odd means no promotion, never an error
  that blocks an order.
- `submit_order` / `staff_create_order`: `create or replace`, same signatures, insert the four new columns.
- Applied straight to production after a local Postgres test (no Supabase branch, Free plan). Check advisors.

### Slice 2 migration `NNNN_promo_codes.sql` (the next free number)

- `submit_order` and `staff_create_order` gain `p_promo_code text default null` as the **last** parameter. Because the
  argument list changes, the old overloads are dropped and recreated in the same migration (grants re-issued exactly as
  before); the app deploys right after. Error `invalid_promo_code` when a typed code matches nothing usable (unknown,
  off, not started, ended, not for this program/term, or already used by this phone with `once_per_phone`).
- A code promotion competes with the automatic ones: the best percent wins.
- Rate limit is the existing per-phone/per-IP one; code guessing is bounded by it.

## Design rules

- Admin: the admin kit (`Panel`, inputs, switch, the tabular-number inputs), Inter, owner only. List rows show name,
  percent, terms, programs, dates and a state chip (Running / Scheduled / Ended / Off). Empty state: one line and a
  "New promotion" button. Form errors inline. All admin copy in uz / ru / en admin dictionaries.
- Site: reuse `DealBadge` and the struck-through price; summary line "{name} −{pct}%". Locales uz / ru / en.
  `trialAtWeekPrice` note hidden whenever the trial term has a promotion today.
- Mobile first; check phones at 393×660 with motion on.

## Slices

1. **Promotions engine and admin tab.** Migration 0045, `promotions.ts` engine and every site caller switched, admin
   Promotions tab (list, create, edit, on/off), Settings trial panel removed, demo / e2e mock, e2e checks: the trial
   shows −10% when the mock has the trial promotion; a program-scoped promotion shows only on that program; none →
   plain prices. Unit-level check that TS and SQL give the same price for a few cases (in the local migration test).
   Cold review (money, RLS, migration).
2. **Promo codes.** Its own migration, code field in the order form (site and back office), server validation and error
   copy, admin form fields (code, once per phone). Cold review.
3. **Show it on orders.** Order detail page, orders list chip, Telegram order alert line (Russian: «Акция: Новый год
   −15%, без скидки 290 000 сум/день»), finance/report revenue uses stored totals already (no change).

## Risks and open questions

- Cache: public promotions ride the catalogue cache (`cacheLife("hours")`); the client re-checks dates against the
  Tashkent day, and the server always charges what SQL computes, so the site can at worst show a just-ended promotion
  for a moment and the summary would then mismatch on submit. The order form refreshes the price from the server's
  answer only through the stored total, so keep the client check.
- Fixed-sum discounts, referral (docs/03: friend 5 % off first order) and a "first order only" automatic promotion are
  left for later; the model (code, once_per_phone) leaves room for them.
