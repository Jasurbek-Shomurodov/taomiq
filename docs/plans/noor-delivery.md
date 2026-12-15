# Noor courier delivery

Investigation of 15 Dec 2026. Status: **plan only, nothing built.** Needs Jasurbek's answers in "Open questions" before slice 2.

Sources read: the Noor Delivery API docs (developer.help.noor.uz, OpenAPI 3.0, "Noor Delivery API 1.0"), the public
reference endpoints of the test and production API, the test merchant panel's login page (tmerchant.noor.uz; not signed
in), and our own `orders`, `delivery_orders_v2`, the delivery sheet (`src/lib/admin/deliveries.ts`) and
`docs/delivery-partners.md`.

The Noor test token and test password from the Telegram group are **not** in this repo, in any doc or in any chat. They
go only into Vercel's Development environment, typed by Jasurbek (see slice 1).

## 1. What Noor offers

| Topic | Finding |
|---|---|
| Environments | Test `https://tback.noor.uz/api/v1`, production `https://back.noor.uz/api/v1`. Test merchant panel `tmerchant.noor.uz` (production is presumably `merchant.noor.uz`). |
| Auth | One static token per merchant in the `X-Auth` header on every call. No OAuth, no signing. The token is the whole secret: server-only, never `NEXT_PUBLIC_`. |
| Time | Everything is UTC. Tashkent is UTC+5, no DST. |
| Language | `Accept-Language: uz \| ru \| en` for messages and names. |
| Endpoints | `POST /orders/eval` (price and ETA, creates nothing) · `POST /orders` (create) · `GET /orders/{id}` · `GET /orders` (list, filters: `fromDate`, `tillDate`, `stage`, `isActive`, `isFinished`, `isCancelled`, `phone`, `search`, `limit`, `skip`) · `PATCH /orders/{id}/cancel` (`{reason}`) · `GET /products/types` · `GET /equipments`. |
| Order body | `vendor_order_id` (our id, required, 1–255 chars), `origin[]` (exactly **one** pickup point), `destination[]` (an array of points), `payment_type`, `delivery { time, product_paid, send_link, door_to_door, equipment_id, delivery_base_price }`. |
| A point | `location {lat, long}` and `client {phone, name}` and `order` (sequence) are **required**; optional `address`, `entrance`, `floor`, `apartment`, `door_phone`, `comment`, `products {type_id, items[{name, quantity, weight, …}]}`. |
| Delivery types | `EXPRESS` (now) or `DELAYED` (scheduled, `delivery.time` in UTC). The create schema has no `type` field even though the order response has one: to confirm with Noor how DELAYED is selected. |
| Payment | `BALANCE` (prepaid merchant balance), `CARD` (merchant card, charged after delivery), `CASH` (customer pays the courier), `PAYME`. For us: `BALANCE` or `CARD`, with `product_paid: true` so the courier collects nothing from the customer. |
| Order stages | 1 New · 2 Estimating · 3 Ready for payment · 4 Scheduled · 5 Performer look-up · 6 Performer draft · 7 Performer found · 8 Pick-up arrived · 9 Ready for pick-up confirmation · 10 Picked up · 11 Delivery arrived · 12 Ready for delivery confirmation · 13 Pay waiting · 14 Delivered · 15 Delivered finish · 16–20 return flow · 21 Cancelled by taxi · 22 Cancelled · 23 Cancelled with payment · 24 Cancelled with items on hand · 25 Failed · 26 Estimating failed · 27 Performer not found · 28 Cancelled out of zone · 29 Cancelled out of range. |
| Order response | Noor `id` and `display_id`, `stage`, `pricing.total`, `courier {name, phone, location}`, `link` (tracking link), `destination[].eta / arrived_at / handed_over_at`, `trace`, `reason`. |
| Status updates | The docs say "poll GET /orders/{id} **or consume webhooks**", but **no webhook is documented** (no callback URL, no events, no signature). Until Noor gives us one, we poll. |
| Equipment | `GET /equipments` (public): scooter boxes carry 2–3 orders at once (15 kg), a car carries 4. "Issiq ovqat" (hot food) is product type 2. |
| Zones and pricing | No zone or tariff endpoint. The only pricing is `/orders/eval` per order (`total_delivery_price`, `order_distance`, `out_of_zone_points`). Tariffs are in the merchant contract. |
| Account | Merchant accounts are issued by Noor (no public sign-up). The test account came from Noor's manager in the "Taomiq & Noor" Telegram group. |

## 2. How it fits TaomIQ

**Decided 15 Dec 2026: deliveries run between 08:00 and 11:00 Tashkent time** (Noor-only; replaces the 06:00–10:00
windows). How it is split into windows is still open (section 7).

TaomIQ sells **multi-day plans**: one `orders` row delivers a ration every day (or every weekday) from `start_date`, in a
morning window (`06:00–08:00`, `07:00–09:00`, `08:00–10:00`), minus paused days. Which orders deliver on a date is
decided in SQL by `public.delivery_orders_v2(date)`, and the admin delivery sheet groups them by window.

Noor is **per trip**: one Noor order = one pickup at our kitchen and one (or more) drops. So the unit we send to Noor is
**one delivery day of one order** (the rows of the delivery sheet), not the plan.

```
delivery_orders_v2(D)  ──►  admin delivery sheet for D
                              │  "Price with Noor"  → POST /orders/eval per row (nothing created)
                              │  "Send to Noor"     → POST /orders (DELAYED, time = window start, BALANCE, product_paid)
                              ▼
                     courier_dispatches row per (order, D)  ◄── status sync (poll GET /orders/{id})
                              │
                              ├─► sheet shows stage, courier, ETA, tracking link
                              ├─► Telegram group alert on "performer not found", cancel, failure
                              └─► pause/skip of day D after dispatch → PATCH /orders/{id}/cancel (asks first)
```

### Gaps on our side

1. **A map point is required by Noor, ours is optional.** `orders.delivery_lat/lng` is filled only when the customer
   taps "Share my location". Every dispatched day needs a point: make the pin required at checkout for new orders,
   let staff set it on the order page (map pin or pasted Yandex/Google link), and geocode the text address as a last
   resort (Yandex Geocoder, which `docs/05` already picks for maps).
2. **No kitchen (pickup) point** is stored anywhere. Add settings: kitchen address, point, contact phone, entrance note.
3. **Address details** (entrance, floor, apartment, door code) live inside the free-text `address`/`comment`. Sent as
   `address` + `comment` at first; structured fields later only if couriers ask.
4. **Delivery cost** is included in our price (docs/03: "delivery inside the zone included"). Each Noor trip is a cost
   to book in finance, and per-drop cost decides whether Noor is viable for 50–200 morning drops.

## 3. Architecture

- **Client:** `src/lib/delivery/noor.ts` (`server-only`): typed `evalOrder`, `createOrder`, `getOrder`, `listOrders`,
  `cancelOrder`; base URL and token from env; 10 s timeout; maps Noor's `{valid, value}` nullable shapes to plain
  values; never logs the token or customer data. A `DeliveryProvider` interface so Yandex Delivery could be added later
  the same way (as `PaymentProvider` in docs/05).
- **Env (Vercel is the single source):** `NOOR_API_BASE` (Development/Preview: `https://tback.noor.uz/api/v1`,
  Production: `https://back.noor.uz/api/v1` only after the contract) and `NOOR_API_TOKEN` (Secret, typed by Jasurbek in
  Vercel; pulled into `.env.local` by `npm run env:pull`). Both unset → every Noor control is hidden.
- **Admin:** the existing delivery sheet (`/admin/deliveries`) gets a Noor column and day actions; Settings gets a
  "Courier service" section (kitchen point, mode, lead time). Owners and managers only, like the sheet.
- **Server actions** for eval / send / cancel / refresh, each re-checking `private.can_handle_orders()`.
- **Status sync:** a Vercel Schedule `noor-sync` every 5 minutes during 07:00–12:00 Tashkent (and the sheet refreshes
  its own rows on view). It reads open dispatches only and stops when none are open. Replaced by a webhook route
  (`/api/delivery/noor`) if Noor gives one, with a shared secret in the URL or header.
- **Idempotency:** `vendor_order_id = "taomiq-<order number>-<YYYY-MM-DD>"`, unique in our table, so a double click or a
  retry never creates two couriers. Before a retry after a timeout, look the id up with `GET /orders?search=…`.

## 4. Data model (one additive migration, slice 3)

`public.courier_dispatches`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid pk | |
| `order_id` | uuid → orders, on delete restrict | |
| `delivery_date` | date | Tashkent date of the ration |
| `provider` | text check in ('noor') | |
| `vendor_order_id` | text unique | `taomiq-<number>-<date>` |
| `provider_order_id` | bigint null | Noor `id` |
| `provider_display_id` | bigint null | shown to staff, used when calling Noor |
| `stage` | int null | Noor stage |
| `state` | text check in ('quoted','sent','scheduled','searching','assigned','picked_up','delivered','cancelled','failed') | our coarse state, mapped from `stage` |
| `scheduled_at` | timestamptz | the time sent to Noor |
| `price` | int null | UZS, from eval then from the order |
| `courier_name`, `courier_phone` | text null | personal data of the courier: staff only |
| `tracking_url` | text null | |
| `delivered_at` | timestamptz null | |
| `error` | text not null default '' | last error code or Noor `reason` |
| `raw` | jsonb | last Noor response, for support |
| `created_by` | uuid → staff | |
| `created_at`, `updated_at` | timestamptz | |

Unique `(order_id, delivery_date, provider)` for live rows (partial unique index where state not in cancelled/failed, so a
failed day can be re-sent). Index on `(state, delivery_date)` for the sync.

RLS: enabled; select for `private.can_handle_orders()`; **no** insert/update/delete grants to `authenticated`, every
write goes through `security definer` functions or the service role in server actions. Audit log entries for send and
cancel (as other order edits, migration 0019). Settings rows: `courier_kitchen` (address, lat, lng, phone, note),
`courier_mode` (`off` | `manual` | `auto`), `courier_lead_minutes`.

## 5. Design rules

- Admin copy in uz, ru and en (the back office has all three); dates and times through `src/lib/dates.ts`
  (`formatDateTime` gives Tashkent time; never show Noor's UTC), sums through `formatSum`.
- Brand tokens and the admin kit only. States per row: not sent · priced (sum) · out of zone · scheduled · looking for a
  courier · courier assigned (name, phone, tracking link) · picked up · delivered (time) · cancelled · failed (reason,
  "Send again").
- Loading: per-row spinner; error: a row keeps its last known state with the error text; empty: "No deliveries on this
  day". Bulk "Send all priced rows of this window" asks for confirmation with the count and total price.
- Phone check at 393×660 with motion on; wide-screen check at ~2494 px.
- Nothing customer-facing until slice 6.

## 6. Slices

0. **Prep (no code).** Jasurbek puts `NOOR_API_TOKEN` and `NOOR_API_BASE` (test) into Vercel → Development and runs
   `npm run env:pull`. Kitchen address and map point decided. Noor answers the questions in section 7.
1. **Read-only pricing.** Noor client (`eval`, `getOrder`, reference data), Settings › Courier service (kitchen point,
   mode `off`/`manual`), and on the delivery sheet a "Price with Noor" action that shows per-row price, ETA and
   out-of-zone flags plus a day total. Creates nothing at Noor and writes nothing to the database except settings.
   Lets us see real per-drop cost on the test account before deciding anything.
2. **Map points for every delivery.** Pin required at checkout for new orders (uz/ru/en copy), staff can set or fix a
   point on the order page (pin or pasted map link), Yandex geocoding fallback with a "check the pin" badge. Rows
   without a point cannot be sent. Touches personal data: reviewer required.
3. **Manual dispatch on test.** Migration for `courier_dispatches` and settings; "Send to Noor" per row and per window,
   "Cancel at Noor", idempotent ids; dispatch state on the sheet. Test environment only. Reviewer required (RLS,
   migration, personal data, money).
4. **Status sync and alerts.** `noor-sync` schedule, stage → state mapping, courier and tracking link on the sheet,
   Telegram group alert (Russian, like other admin notices) on performer not found, cancel or failure; a pause or skip
   after dispatch prompts to cancel the Noor order.
5. **Go live.** Production token and base in Vercel → Production (typed by Jasurbek), production kitchen point, a 1–2
   week trial on a few addresses, then `auto` mode: dispatch the next morning's firm rows at a set hour the evening
   before. Delivery cost booked into finance per day (cost history, finance tab).
6. **Customer side (optional).** "Courier on the way" with Noor's tracking link in the account and the Telegram bot;
   `send_link` decides whether Noor also sends its own SMS.

Slices 1 and 2 are independent and can ship in either order; 3 needs both.

### Slice 1a: Noor test sender (15 Dec 2026, built first)

Jasurbek asked to send one test request to Noor from the app. Defaults decided for him: delivery stays included in the
price, sending is manual from the admin. No migration and no database writes: this slice only talks to Noor.

- **Env:** `NOOR_API_TOKEN` (Sensitive) and `NOOR_API_BASE`, typed by Jasurbek in Vercel (Development and, for testing
  from admin.taomiq.uz, Production too, both pointing at `https://tback.noor.uz/api/v1`). Missing token → the page says
  "Noor is not connected" and every action refuses. `NOOR_API_BASE` must be an `https://` URL on `noor.uz`
  (`*.noor.uz`), else treated as not connected. Add both, empty, with comments to `.env.example`.
- **Client `src/lib/delivery/noor.ts`** (`server-only`): `evalOrder`, `createOrder`, `getOrder`, `cancelOrder`; JSON,
  headers `X-Auth`, `Accept-Language` (the admin locale), 10 s timeout (AbortSignal.timeout); unwraps Noor's
  `{valid, value}` / `{string, valid}` / `{int64, valid}` / `{time, valid}` shapes into plain values; returns a typed
  result `{ ok: true, data } | { ok: false, code, message }` (codes: not_configured, unauthorized, bad_request,
  not_found, timeout, network, server). Never logs the token, request bodies or customer data; a failure logs the
  endpoint and HTTP status only. Stage numbers → names in `src/lib/delivery/noor-stages.ts` (pure, the 29 stages of
  section 1, plus a coarse group: waiting, searching, assigned, picked_up, delivered, cancelled, failed).
- **Body** built by a pure `buildNoorOrder(input)` (in a pure module so e2e unit tests can check it): one `origin`
  point (the pickup: address, location, client {name, phone}, order 1) and one `destination` point (customer address,
  location, client {name, phone}, comment, order 1, `products {type_id: 2 "Issiq ovqat", items: [{name: "TaomIQ
  ratsion", quantity: 1}]}`), `payment_type` (BALANCE default; CARD and CASH selectable), `delivery {product_paid: true,
  send_link: false, door_to_door: true, type: "EXPRESS" | "DELAYED", time}` (`time` only for DELAYED: the chosen
  Tashkent date and time converted to UTC ISO, e.g. "2026-12-16T04:00:00Z" for 09:00; `type` is sent although the
  create schema does not list it, as the response carries it; to confirm with Noor), `vendor_order_id`
  (`taomiq-test-<order number or "manual">-<UTC yyyymmddHHMMss>`), `is_integration: true`. Coordinates checked with
  `inTashkent` (lib/order/location.ts); phones `+998` and 9 digits.
- **Page `/admin/deliveries/noor`** ("Noor test", owners and managers: `requireOrdersAccess`), linked from a small
  "Noor" button on the delivery sheet's header. Admin kit and brand tokens only; uz, ru and en strings in
  `src/i18n/admin/*.ts`. Sections:
  1. Connection: connected or not, and "Test server" / "Production server" by the base host (`tback` = test).
  2. Pickup (the kitchen): address, map point (lat, lng, or a pasted Yandex/Google map link parsed like the order
     page does, if a parser exists; otherwise two fields), contact name and phone. Remembered in the browser's
     localStorage (not personal data of customers) until slice 3 stores it in settings.
  3. Destination: "From an order" (a day picker defaulting to tomorrow; lists that day's firm delivery rows that have a
     map point, from `loadDeliveryDay`; choosing one fills the fields) or typed by hand (name, phone, address, map
     point, comment).
  4. When: "Now" or "At" (date and time, Tashkent; default tomorrow 08:00). Payment: Balance / Card / Cash.
  5. Actions: "Get price" (eval) shows total price (formatSum), distance, ETAs (Tashkent time via dates.ts) and
     out-of-zone points; "Send to Noor" asks to confirm ("Noor's test server will look for a courier") then creates
     the order and shows Noor id, display id, stage name, price, tracking link.
  6. Sent from this browser: a list (localStorage, Noor ids only) with "Check status" (getOrder: stage, courier name
     and phone, ETA, link) and "Cancel" (confirm, reason text) per row.
- **Server actions** in `src/lib/delivery/noor-actions.ts`: each calls `requireOrdersAccess()` first, validates input
  on the server again, and returns plain serialisable results. Sending and cancelling write an audit entry only if the
  audit log has a ready server-side helper for free-form staff actions; otherwise skip (slice 3 adds proper records).
- **Tests:** unit tests (Playwright `test()` without a page, like other pure specs) for `buildNoorOrder` (UTC
  conversion, required fields, product_paid, vendor id format) and the stage mapping. The page itself: a smoke test that
  it renders "not connected" in e2e demo mode without a token.
- **Not in this slice:** storing dispatches, status sync, automatic sending, the kitchen point in settings.

## 7. Open questions

For Jasurbek:

1. ~~Noor for all deliveries or as overflow?~~ **Decided 15 Dec 2026: Noor does all deliveries; TaomIQ has no own
   couriers.** docs/08 #5 ("own couriers") no longer holds.
2. Who pays: Noor cost absorbed in our price (as now), or a delivery fee shown to customers?
3. Kitchen pickup address, point and who hands bags to couriers from about 07:30.
5. The 08:00–11:00 range: one window, or three one-hour windows (08–09, 09–10, 10–11) customers pick from? Changing
   the `delivery_windows` setting is a production setting change, and orders already placed with 06:00–10:00 windows
   need moving.
4. Manual "Send" each evening first, or straight to automatic dispatch?

For Noor (their manager in the Telegram group):

1. Is `tback`/`tmerchant` fully a test environment (no real couriers, no real charges)? Jasurbek already asked this in
   the group; the answer is not in the screenshot.
2. Webhooks: is there a status callback, how is it registered, and how is it signed?
3. Scheduled delivery: how is `DELAYED` selected in `POST /orders`, and is `delivery.time` the pickup time or the
   delivery deadline? Minimum lead time? Can they hold an 08:00–11:00 range reliably every day?
4. Multi-drop: can one order carry several `destination` points (a route of 3–4 rations from one kitchen run), and
   how is it priced? This decides the cost at 50–200 drops.
5. Tariff: per-drop price inside the ring road, morning or volume rates, monthly invoice to our LLC, BALANCE top-up
   method, VAT.
6. Cooler/thermal bags for chilled food (equipment id?), and proof of delivery (photo, `handed_over_at`).
7. Liability for late, lost or damaged boxes; what happens on "performer not found" at 06:00.
8. Rate limits on the API; IP allowlist needed from our side (Vercel fra1 has no fixed IP).

## 8. Risks

- **Cost**: on-demand per-trip pricing for a fixed daily route can be far above a dedicated courier; slice 1 measures it
  before anything is built on top.
- **Morning reliability**: Noor is the only courier, so "performer not found" in the 08:00–11:00 range means a missed breakfast with no
  in-house fallback. Needed before going live: dispatch the evening before (not at 06:00), an alert with an automatic
  re-send, a direct line to Noor's dispatcher, and a customer notice when a day is late.
- **Single supplier**: if Noor's API or service is down, nothing is delivered. Keep the `DeliveryProvider` interface so a
  second service (Yandex Delivery, docs/delivery-partners.md) can be added, and keep the printed delivery sheet usable
  for booking couriers by hand in Noor's merchant panel.
- **Polling only**: status lags up to 5 minutes and costs function time; acceptable at this scale.
- **Personal data** goes to a third party (name, phone, address, point): add Noor to the privacy policy as a delivery
  processor before slice 5.
- **Test vs production mix-up**: base URL and token are per environment in Vercel; Production stays unset until slice 5.
