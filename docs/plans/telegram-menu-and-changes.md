# Plan · Daily menu image and admin change notices in the Telegram group

Status: approved for build, 13 Dec 2026 (Jasurbek asked: "send each day's meal in different portions to the taomiq group in image format; changes made in the admin must be sent to the group, in Russian always").

## Goal

1. **Menu image.** Every morning the group gets one PNG card: tomorrow's menu (the kitchen cooks for tomorrow), every dish of the day with its grams for each calorie level (LIGHT 1200, LIGHT 1500, BALANCE 1800, BALANCE 2200, PROTEIN 2000, PROTEIN 2500, i.e. every active level of every active program, catalogue order), plus each level's kcal and P/F/C for the day.
2. **Change notices.** Every change a staff member makes in the back office reaches the group as a short Russian message: who, what, which item. Kinds already sent today (finance, investor, purchase, close, order, payroll, team, digest) stay as they are; everything else gets a new kind `change`.
3. **Russian always.** Every owner-group message is rendered in Russian, whatever `telegram_owner_locale` says. The language control in Settings is hidden.

## What exists (read first)

- Outbox: `supabase/migrations/0026_telegram_outbox.sql` (table `telegram_outbox`, `private.telegram_enqueue`, `private.telegram_kind_on`, triggers per source, `telegram_claim/finish/drain_*`, `telegram_queue_digest`).
- Delivery: `src/lib/telegram/drain.ts` (paced, 20/run, after() of actions via `scheduleTelegramDrain()`, and the 08:00 daily endpoint `src/app/api/telegram/daily/route.ts`), `send.ts` (text only today), `render.ts` (texts per kind, ru/uz/uzc), `rules.ts` (kinds, switches).
- Image pipeline: `src/lib/order/alertFontConfig.ts` (must be imported before sharp), `src/lib/order/alertImage.ts` (SVG → PNG with sharp, `drawableText`, XML escaping), fonts in `src/assets/fonts/`, `next.config.ts` `outputFileTracingIncludes` (currently only for the order route).
- Audit: `0019_audit_log.sql` already logs `settings` and `catalog` (programs, program_variants, durations) and `finance_fee_rates` (0024), but `telegram_from_audit` forwards only finance/payroll/team.
- Menu: `menu_items (variant_id, cycle_day 1..30, slot, dish_id, weight_g)`, `settings.cycle_anchor`, `cycleDayOn()` in `src/lib/admin/kitchen.ts`, nutrition per 100 g on `dishes`, `portionNutrition` in `src/lib/data/types.ts`.

## Architecture

### Migration `0042_telegram_menu_and_changes.sql` (additive)

1. Widen the `telegram_outbox.kind` check to add `'menu'` and `'change'` (drop and re-add that one check constraint with the larger list; no row changes).
2. Replace `private.telegram_kind_on` (same signature): `'menu'` and `'change'` are always on (not owner switches), `'payroll'` and `'team'` now default to on when the owner has not stored a choice (the owner asked for every change). A stored owner choice still wins for the eight switchable kinds.
3. New `private.telegram_enqueue_change(p_table text, p_action text, p_item text, p_detail jsonb)`: coalesces one save into one message. dedupe_key `change:<table>:<txid_current()>`; on conflict it updates the pending row's payload: `count` + 1, `items` (distinct item labels, at most 5 kept), `actions` (distinct). Only when `auth.uid()` is a staff member (`private.is_staff()` or the equivalent): customers, the server's secret key, cron jobs and migrations never queue a notice. Payload: `table, actions[], items[], count, detail, actor` (actor through `private.telegram_actor` of the staff name). Wrapped so any error is swallowed (never fails the save), as every 0026 trigger is.
4. New AFTER INSERT/UPDATE/DELETE row triggers `<table>_telegram_change` calling it, on the tables the back office writes that have no message today: `dishes`, `menu_items`, `tech_cards`, `tech_card_lines`, `ingredients`, `ingredient_categories`, `equipment`, `order_pauses`, `customer_notes`, and `orders` for inserts (an order created by staff) and status moves not already sent by `telegram_from_order` (paid and cancelled stay there). Check the tables' columns before writing; skip a table the back office never writes. Item labels: dish / ingredient / category / equipment name (Russian), menu `день N · <level>` (level from `program_variants` + `programs`), tech card's dish name, order `№ <number>`. **No customer name, phone, address, note text or exclusions** (customer_notes: only "заметка добавлена/изменена/удалена" with the order or customer key that is not personal, or nothing but the count). Updates that change nothing (`old is not distinct from new`) are ignored. `updated_at`-only touches are ignored.
5. Replace `private.telegram_from_audit` (same signature) so the `settings` and `catalog` areas and `finance_fee_rates` also produce a `change` row via the same coalescing (table = audit subject's table, item = setting key / program name / level / duration, detail = old → new for settings that are not secret-looking, as 0019 already filters). Keep the existing branches byte-for-byte in behaviour.
6. New `public.telegram_queue_menu(p_day date)` (service_role only, like `telegram_queue_digest`): queues `kind 'menu'`, dedupe_key `menu:<day>`, payload `{ day }`, once per day. Returns 'queued' / 'exists' / 'no_menu'.

### App

- `rules.ts`: `OutboxKind` gains `menu` and `change` (not in `TELEGRAM_KINDS`, so Settings shows no switch for them; they are always on). Default switches: payroll and team on.
- `render.ts`: Russian text for `change` (e.g. `✏️ Меню изменено · день 14 · BALANCE 1800 и ещё 2 · Алишер`; verbs per action; table names in Russian) and a text fallback for `menu`. Only `ru` texts are needed for new kinds; the other locales may reuse ru.
- `drain.ts`: always render with `"ru"` (stop reading the locale setting). For `kind === "menu"` render the PNG and send it with a new `sendTelegramPhoto` (in `send.ts`, multipart `FormData`, same outcome classification, timeout 20 s); if rendering fails, send the text fallback. Rendering is a dynamic import so the font config is set before sharp loads.
- Menu image: `src/lib/telegram/menuImage.ts` (renderer, pure SVG builder + `renderMenuPng`) and `src/lib/telegram/menuDay.ts` (reads the day with the secret client: cycle anchor → cycle day, active variants of active programs in catalogue order, their `menu_items`, the dishes' `name_ru` and per-100 g nutrition). Reuse `alertFontConfig.ts`, fonts and `drawableText`/escape from `src/lib/order/alertImage.ts` (export what is needed, no copy).
- `next.config.ts`: add the fonts to `outputFileTracingIncludes` for `/api/telegram/daily` and for the back-office routes whose actions drain (easiest: a glob key covering `/admin/**` routes as Next's docs allow; check `node_modules/next/dist/docs/`).
- Daily endpoint: after the digest, queue tomorrow's menu (`telegram_queue_menu(tomorrow)`), then drain as now.
- `scheduleTelegramDrain()` after every mutating back-office action that does not call it yet (dishes, menu, tech cards, ingredients, categories, equipment, programs/levels/durations, settings, customer notes, pauses, orders), so a notice goes out within seconds, not at 08:00.
- Settings `TelegramControls.tsx`: hide the language picker (messages are always Russian). Do not edit the admin dictionaries (`src/i18n/admin/*.ts`): another session has uncommitted work there.

## Design rules (menu image)

- PNG, 1400 px wide, height to fit. Brand tokens as the order alert: Deep Forest `#183c34` header band, Ivory `#f6f1e8` body, Gold `#c7a86b`, Graphite `#2d2d2a`, Muted `#6b6b63`, Line `#d9d2c2`. Manrope for text, Noto Serif Display for the wordmark and title.
- Header: `TAOMIQ` (IQ in gold), `МЕНЮ НА ЗАВТРА`, the date (`пн, 14 декабря`, Tashkent) and `день цикла 14`.
- Table: first column the dish (meal label above it in small muted caps: Завтрак, Перекус, Обед, Перекус 2, Ужин; dish name wraps to two lines at most), then one column per level headed `LIGHT` / `1200 ккал`. Cell: grams (`320 г`) or a muted `—` when that level does not take the dish. Rows: the day's distinct dishes, in slot order of first use.
- Footer rows per level: `ккал` and `Б / Ж / У` for the day (same rounding as the site, `portionNutrition`). A dish without numbers makes that level's total show `—`.
- Text sizes at least 24 px for cells so it reads on a phone. Caption: `Меню на завтра · 14 декабря · день 14`.
- Footer rows per level also show «Себестоимость», «Цена продажи» and «Маржа» (сум and %), added 13 Dec 2026 at Jasurbek's request. Cost follows `ration_costs` (0023) for that cycle day: unknown (`—`, «нет цены: N») while any dish has no known cost. Read through a service-role-only function `telegram_menu_costs(cycle_day)`.
- No customers.

## Slices

1. **Change notices + Russian always**: migration parts 1–5, rules/render/drain changes (ru always), `scheduleTelegramDrain()` in the actions, Settings language picker hidden. Unit tests for render of `change` (existing test style in the repo).
2. **Menu image**: migration part 6, menuDay/menuImage, `sendTelegramPhoto`, drain branch, daily endpoint queues tomorrow, next.config tracing. A script or test that writes a sample PNG from fixed data to the scratchpad for the report.

## Risks

- Telegram group limit (~20 messages/min): coalescing per save and the existing 3 s pacing keep it in bounds; a burst beyond 20 waits for the next drain.
- Noise: every save is a message. Coalescing makes a menu-day save one message. If the owner finds it too much, a switch for `change` can be added later.
- Uncommitted work of another session in `src/app/admin/**`, `src/i18n/admin/*`: do not edit those files; ship only this plan's files.
