// A tiny stand-in for Supabase, for the signed-in account suite (scripts/e2e-server.mjs --account, e2e/account-signout.spec.ts).
// localhost only, in memory, no packages. It answers just what the build and the account pages ask for:
//  - Auth: GET /auth/v1/user (the fixture customer when the bearer token carries the fixture's signature, else 401),
//    POST /auth/v1/logout (204).
//  - Customer data: GET /rest/v1/profiles, POST /rest/v1/rpc/my_orders (the fixture order, then its progressOrders with
//    start dates counted from today in Tashkent, so the account's status lines are the same whatever day the suite runs),
//    POST /rest/v1/rpc/my_order_pauses and my_order_pauses_v2 (the session's pauses), pause_my_order and cancel_my_pause
//    (migration 0029). Pauses are kept in memory per session id (the access token's session_id claim), so the suites
//    and the two account projects never see each other's pauses: the default session "e2e" has none, and a session
//    whose id starts with "pause-" starts with one pause staff set on the fixture's pauseOrder (e2e/account-pauses.spec.ts).
//  - Saved delivery details and repeat (migration 0030): GET /rest/v1/profiles also carries the session's saved address,
//    time and note; POST /rest/v1/rpc/save_my_delivery stores them (with the database's checks), per session id like the
//    pauses: a session whose id starts with "saved-" starts with the fixture's savedDelivery, every other one with none.
//    POST /rest/v1/rpc/my_order_for_repeat answers the fixture's orders and its retiredLevelOrder (e2e/account-delivery.spec.ts).
//  - Catalogue (read by the build too, e.g. generateStaticParams of /[locale]/programs/[slug]): one program with one
//    calorie level, the durations and a small 30-day menu. Every other table is empty.
//  - Back office (e2e/admin-prices.spec.ts, migration 0034): a session whose id starts with "staff-" is also a staff
//    member, the owner (GET /rest/v1/staff); every other session is not. GET /rest/v1/ingredient_categories and
//    /rest/v1/ingredients answer a small catalogue, kept per staff session like the pauses, and
//    POST /rest/v1/rpc/ingredient_prices_save writes its prices with the database's checks.
// The customer is made up (e2e/account-fixture.json). Nothing here is a real key or a real person.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";

const fixture = JSON.parse(readFileSync(new URL("../e2e/account-fixture.json", import.meta.url), "utf8"));

const user = {
  id: fixture.user.id,
  aud: "authenticated",
  role: "authenticated",
  email: fixture.user.email,
  last_sign_in_at: "2026-11-24T10:00:00Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [
    {
      id: "e2e-identity",
      identity_id: "e2e-identity",
      user_id: fixture.user.id,
      provider: "email",
      last_sign_in_at: "2026-11-24T10:00:00Z",
      identity_data: { email: fixture.user.email, sub: fixture.user.id },
    },
  ],
  created_at: "2026-01-01T00:00:00Z",
};

const program = {
  id: "e2e-balance",
  slug: "balance",
  name: "BALANCE",
  tag_color: "#C7A86B",
  tagline_uz: "Kundalik muvozanat",
  tagline_ru: "Ежедневный баланс",
  tagline_uzc: "",
  description_uz: "Har kungi hayot uchun muvozanatli ovqatlanish.",
  description_ru: "Сбалансированное питание на каждый день.",
  description_uzc: "",
  photo_url: null,
  sort: 1,
  active: true,
  variants: [
    { id: "e2e-balance-1800", program_id: "e2e-balance", kcal: 1800, meals_per_day: 5, price_per_day: 255000, sort: 1, active: true },
  ],
};

const durations = [
  { days: 2, markup_pct: 10, is_trial: true },
  { days: 7, markup_pct: 10, is_trial: false },
  { days: 14, markup_pct: 5, is_trial: false },
  { days: 30, markup_pct: 0, is_trial: false },
];

const dish = (id, name_uz, name_ru, weight, kcal_100) => ({
  id,
  name_uz,
  name_ru,
  name_uzc: "",
  photo_url: null,
  default_weight_g: weight,
  kcal_100,
  protein_100: 10,
  fat_100: 5,
  carbs_100: 12,
  ingredients_uz: "",
  ingredients_ru: "",
  ingredients_uzc: "",
  allergens: [],
  verified: false,
  active: true,
});

const SLOT_DISHES = [
  ["breakfast", dish("e2e-oat", "Suli boʻtqasi", "Овсяная каша", 250, 110)],
  ["snack1", dish("e2e-yogurt", "Yogurt", "Йогурт", 180, 120)],
  ["lunch", dish("e2e-chicken", "Tovuq va guruch", "Курица с рисом", 350, 150)],
  ["snack2", dish("e2e-cottage", "Tvorog", "Творог", 200, 105)],
  ["dinner", dish("e2e-fish", "Baliq va sabzavot", "Рыба с овощами", 300, 105)],
];

const menu = [];
for (let day = 1; day <= 30; day++) {
  for (const [slot, d] of SLOT_DISHES) {
    menu.push({ id: `e2e-${day}-${slot}`, variant_id: program.variants[0].id, cycle_day: day, slot, dish_id: d.id, weight_g: d.default_weight_g, dish: d });
  }
}

/** The fixture's orders as my_orders() returns them: progressOrders get a start date relative to today (Tashkent). */
function myOrders() {
  const today = new Date(Date.now() + 5 * 3_600_000);
  const shifted = (days) => {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const progress = fixture.progressOrders.map(({ start_offset_days, ...order }) => ({
    ...order,
    start_date: shifted(start_offset_days),
    created_at: "2026-11-24T10:00:00Z",
  }));
  return [fixture.order, ...progress];
}

/** Today in Tashkent plus `days`, YYYY-MM-DD. */
function tashkentDay(days = 0) {
  const date = new Date(Date.now() + 5 * 3_600_000);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The first day a customer may pause (private.customer_pause_first_day, 0029) with the default cutoff hour 14. */
function firstPauseDay() {
  return tashkentDay(new Date(Date.now() + 5 * 3_600_000).getUTCHours() < 14 ? 1 : 2);
}

/** The order the "pause-" sessions start with a staff pause on, and how many days after today that pause is. */
const PAUSE_ORDER = fixture.pauseOrder;
const STAFF_PAUSE_OFFSET = fixture.staffPauseOffsetDays;

/** session id → that session's active pauses ({ id, number, from_date, to_date, source }). */
const pausesBySession = new Map();

function sessionPauses(sessionId) {
  let list = pausesBySession.get(sessionId);
  if (!list) {
    list = sessionId.startsWith("pause-")
      ? [{ id: randomUUID(), number: PAUSE_ORDER, from_date: tashkentDay(STAFF_PAUSE_OFFSET), to_date: tashkentDay(STAFF_PAUSE_OFFSET), source: "staff" }]
      : [];
    pausesBySession.set(sessionId, list);
  }
  return list;
}

/** The session_id claim of a bearer token, "" when there is none. */
function sessionOf(token) {
  try {
    return String(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")).session_id ?? "");
  } catch {
    return "";
  }
}

/** The JSON body of a request ({} when empty or not JSON). */
function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

/** pause_my_order and cancel_my_pause, with the checks the account suite can reach (the database has them all). */
async function pauseRpc(req, name, session, send) {
  const body = await readBody(req);
  const fail = (status, code, message) => send(status, { code, details: null, hint: null, message });
  const list = sessionPauses(session);
  const first = firstPauseDay();
  if (name === "pause_my_order") {
    const order = myOrders().find((o) => o.number === Number(body.p_number));
    if (!order) return fail(404, "P0002", "not_found");
    if (!["confirmed", "paid", "active"].includes(order.status)) return fail(400, "55000", "not_pausable");
    if (typeof body.p_from !== "string" || typeof body.p_to !== "string" || body.p_to < body.p_from) {
      return fail(400, "22023", "bad_range");
    }
    if (body.p_from < first) return fail(400, "22023", "pause_too_soon");
    const pause = { id: randomUUID(), number: order.number, from_date: body.p_from, to_date: body.p_to, source: "customer" };
    list.push(pause);
    return send(200, { id: pause.id, number: order.number, end_date: null, skipped: null, max: 30 });
  }
  const index = list.findIndex((pause) => pause.id === body.p_id);
  if (index < 0) return fail(404, "P0002", "not_found");
  if (list[index].source !== "customer") return fail(403, "42501", "staff_pause");
  if (list[index].from_date < first) return fail(400, "55000", "pause_locked");
  const [removed] = list.splice(index, 1);
  return send(200, { number: removed.number, end_date: null });
}

/** session id → that session's saved delivery details ({ address, delivery_window, courier_note }, null when none). */
const deliveryBySession = new Map();

function sessionDelivery(sessionId) {
  if (!deliveryBySession.has(sessionId)) {
    deliveryBySession.set(sessionId, sessionId.startsWith("saved-") ? { ...fixture.savedDelivery } : null);
  }
  return deliveryBySession.get(sessionId);
}

/** The delivery windows of the e2e build: the settings table is empty, so the app's defaults (src/lib/order/rules.ts). */
const WINDOWS = ["06:00–08:00", "07:00–09:00", "08:00–10:00"];

/** save_my_delivery (0030) with its checks: blank is null, all null clears, address 5..300, a known window, note ≤ 500. */
async function saveDeliveryRpc(req, session, send) {
  const body = await readBody(req);
  const fail = (code, message) => send(400, { code, details: null, hint: null, message });
  const clean = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const address = clean(body.p_address);
  const window = clean(body.p_window);
  const note = clean(body.p_note);
  if (address && (address.length < 5 || address.length > 300)) return fail("22023", "invalid_address");
  if (window && !WINDOWS.includes(window)) return fail("22023", "invalid_window");
  if (note && note.length > 500) return fail("22001", "too_long");
  deliveryBySession.set(session, address || window || note ? { address, delivery_window: window, courier_note: note } : null);
  return send(200, null);
}

/** my_order_for_repeat (0030): the caller's own order with its delivery fields; [] for any other number. */
async function repeatRpc(req, send) {
  const body = await readBody(req);
  const number = Number(body.p_number);
  const retired = fixture.retiredLevelOrder;
  const fields = {
    address: fixture.repeat.address,
    delivery_window: fixture.repeat.delivery_window,
    comment: fixture.repeat.comment,
    exclusions: fixture.repeat.exclusions,
  };
  if (number === retired.number) {
    const { variant_id, program_slug, kcal, days, weekdays_only } = retired;
    return send(200, [{ variant_id, program_slug, kcal, days, weekdays_only, ...fields }]);
  }
  const order = myOrders().find((o) => o.number === number);
  if (!order) return send(200, []);
  return send(200, [
    {
      variant_id: program.variants.find((v) => v.kcal === order.kcal)?.id ?? `e2e-balance-${order.kcal}`,
      program_slug: program.slug,
      kcal: order.kcal,
      days: order.days,
      weekdays_only: order.weekdays_only,
      ...fields,
    },
  ]);
}

/** The back office's staff row for a "staff-" session: the owner, Russian panel. Made up. */
const staffRow = { user_id: fixture.user.id, name: "E2E Owner", role: "owner", locale: "ru" };
const isStaffSession = (session) => session.startsWith("staff-");

/** Two ingredient categories with their icons (0034). */
const ingredientCategories = [
  { id: "e2e00000-0000-4000-8000-0000000000c1", name_ru: "Мясо и птица", name_uz: "Goʻsht va parranda", name_uzc: "Гўшт ва парранда", sort: 10, icon: "meat" },
  { id: "e2e00000-0000-4000-8000-0000000000c2", name_ru: "Овощи", name_uz: "Sabzavotlar", name_uzc: "Сабзавотлар", sort: 40, icon: "vegetable" },
];

const ingredient = (n, category, name_ru, name_uz, unit, usual_price, extra = {}) => ({
  id: `e2e00000-0000-4000-8000-00000000000${n}`,
  name_ru,
  name_uz,
  name_uzc: "",
  category_id: ingredientCategories[category].id,
  unit,
  usual_price,
  pieces_per_unit: null,
  kcal_100: null,
  protein_100: null,
  fat_100: null,
  carbs_100: null,
  piece_weight_g: null,
  icon: null,
  show_on_site: true,
  archived_at: null,
  updated_at: "2026-11-24T10:00:00Z",
  ...extra,
});

/** A staff session's catalogue, fresh per session: two without a price, one archived (not on the price sheet). */
function freshIngredients() {
  return [
    ingredient(1, 0, "Куриное филе", "Tovuq filesi", "kg", 52000, { icon: "poultry", kcal_100: 113, protein_100: 23.6, fat_100: 1.9, carbs_100: 0.4 }),
    ingredient(2, 0, "Говядина", "Mol goʻshti", "kg", null),
    ingredient(3, 1, "Морковь", "Sabzi", "kg", 8000),
    ingredient(4, 1, "Огурцы", "Bodring", "kg", null, { show_on_site: false }),
    ingredient(5, 1, "Свёкла", "Lavlagi", "kg", null, { archived_at: "2026-11-01T10:00:00Z" }),
  ];
}

/** session id → that staff session's ingredients. */
const ingredientsBySession = new Map();

function sessionIngredients(sessionId) {
  let list = ingredientsBySession.get(sessionId);
  if (!list) {
    list = freshIngredients();
    ingredientsBySession.set(sessionId, list);
  }
  return list;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ingredient_prices_save (0034) with its checks: all or nothing, the number of prices that changed. */
async function pricesRpc(req, session, send) {
  const body = await readBody(req);
  const fail = (status, code, message, details = null) => send(status, { code, details, hint: null, message });
  const items = body.p_prices;
  if (!Array.isArray(items) || items.length > 500) return fail(400, "22023", "bad_request");
  const list = sessionIngredients(session);
  const seen = new Set();
  const changes = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || !("id" in item) || !("price" in item)) return fail(400, "22023", "bad_request");
    const id = String(item.id);
    if (!UUID.test(id) || seen.has(id)) return fail(400, "22023", "bad_request");
    seen.add(id);
    const price = item.price;
    if (price !== null && !(typeof price === "number" && Number.isInteger(price) && price > 0 && price <= 100_000_000_000)) {
      return fail(400, "22023", "bad_price", id);
    }
    const row = list.find((r) => r.id === id);
    if (!row) return fail(404, "P0002", "not_found", id);
    changes.push([row, price]);
  }
  let changed = 0;
  for (const [row, price] of changes) {
    if (row.usual_price === price) continue;
    row.usual_price = price;
    changed++;
  }
  return send(200, changed);
}

/** A page of PostgREST's offset/limit (supabase-js .range()). */
function paged(list, params) {
  const offset = Number(params.get("offset") ?? 0);
  const limit = params.has("limit") ? Number(params.get("limit")) : list.length;
  return list.slice(offset, offset + limit);
}

/** PostgREST "eq." filters from the query string, e.g. ?variant_id=eq.x&cycle_day=eq.1. */
function matches(row, params) {
  for (const [key, value] of params) {
    if (!value.startsWith("eq.") || !(key in row)) continue;
    if (String(row[key]) !== value.slice(3)) return false;
  }
  return true;
}

/** Starts the mock on localhost and resolves once it listens. */
export function startMockSupabase(port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const signedIn = token.split(".")[2] === fixture.tokenSignature;
    const wantsObject = (req.headers.accept ?? "").includes("vnd.pgrst.object");

    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    /** A table read: an array, or one object for .single()/.maybeSingle() (406 when there is not exactly one row). */
    const rows = (list) => {
      if (!wantsObject) return send(200, list);
      if (list.length === 1) return send(200, list[0]);
      return send(406, { code: "PGRST116", details: `The result contains ${list.length} rows`, hint: null, message: "JSON object requested, multiple (or no) rows returned" });
    };

    switch (url.pathname) {
      case "/auth/v1/user":
        return signedIn ? send(200, user) : send(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
      case "/auth/v1/logout":
        return send(204);
      case "/rest/v1/profiles": {
        if (!signedIn) return rows([]);
        const delivery = sessionDelivery(sessionOf(token));
        return rows([
          {
            ...fixture.profile,
            address: delivery?.address ?? null,
            delivery_window: delivery?.delivery_window ?? null,
            courier_note: delivery?.courier_note ?? null,
          },
        ]);
      }
      case "/rest/v1/rpc/save_my_delivery":
        if (!signedIn) return send(401, { code: "42501", details: null, hint: null, message: "permission denied" });
        return saveDeliveryRpc(req, sessionOf(token), send);
      case "/rest/v1/rpc/my_order_for_repeat":
        if (!signedIn) return send(401, { code: "42501", details: null, hint: null, message: "permission denied" });
        return repeatRpc(req, send);
      case "/rest/v1/rpc/my_orders":
        return send(200, signedIn ? myOrders() : []);
      case "/rest/v1/rpc/my_order_pauses":
        return send(200, signedIn ? sessionPauses(sessionOf(token)).map(({ number, from_date, to_date }) => ({ number, from_date, to_date })) : []);
      case "/rest/v1/rpc/my_order_pauses_v2":
        return send(200, signedIn ? sessionPauses(sessionOf(token)) : []);
      case "/rest/v1/rpc/pause_my_order":
      case "/rest/v1/rpc/cancel_my_pause":
        if (!signedIn) return send(401, { code: "42501", details: null, hint: null, message: "permission denied" });
        return pauseRpc(req, url.pathname.slice("/rest/v1/rpc/".length), sessionOf(token), send);
      case "/rest/v1/staff":
        return rows(signedIn && isStaffSession(sessionOf(token)) ? [staffRow] : []);
      case "/rest/v1/ingredient_categories":
        return rows(signedIn && isStaffSession(sessionOf(token)) ? ingredientCategories : []);
      case "/rest/v1/ingredients": {
        if (!signedIn || !isStaffSession(sessionOf(token))) return rows([]);
        const list = sessionIngredients(sessionOf(token))
          .filter((row) => matches(row, url.searchParams))
          .sort((a, b) => a.name_ru.localeCompare(b.name_ru, "ru") || a.id.localeCompare(b.id));
        return rows(paged(list, url.searchParams));
      }
      case "/rest/v1/rpc/ingredient_prices_save":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return pricesRpc(req, sessionOf(token), send);
      case "/rest/v1/programs":
        return rows([program]);
      case "/rest/v1/durations":
        return rows(durations);
      case "/rest/v1/menu_items":
        return rows(menu.filter((row) => matches(row, url.searchParams)));
      case "/rest/v1/dishes":
        return rows(SLOT_DISHES.map(([, d]) => d));
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) return send(200, null);
    if (url.pathname.startsWith("/rest/v1/")) return rows([]);
    return send(404, { message: `e2e mock: no ${req.method} ${url.pathname}` });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "localhost", () => resolve(server));
  });
}
