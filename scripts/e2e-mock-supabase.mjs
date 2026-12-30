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
//    calorie level, the durations and a small 30-day menu (day 30 with all eight meals). Every other table is empty.
//  - Back office (e2e/admin-prices.spec.ts, migration 0034): a session whose id starts with "staff-" is also a staff
//    member, the owner (GET /rest/v1/staff); every other session is not. GET /rest/v1/ingredient_categories and
//    /rest/v1/ingredients answer a small catalogue, kept per staff session like the pauses, and
//    POST /rest/v1/rpc/ingredient_prices_save writes its prices with the database's checks. A session whose id starts with
//    "staff-admin-" is an admin (the kitchen's view: recipes without money) instead of the owner. The panel is in
//    Russian; a session whose id starts with "staff-uz-" or "staff-en-" is the owner with the panel in Uzbek or
//    English, for the layout checks in the other languages (e2e/admin-layout.spec.ts).
//    PATCH /rest/v1/staff with a locale (the panel's language switch) is kept for that session and read back
//    (e2e/admin-layout.spec.ts).
//    A staff session whose id contains "-orders-" has two site requests (status "new") and two orders (GET and HEAD
//    /rest/v1/orders with eq. and neq. filters; e2e/admin-requests.spec.ts); every other session has no orders.
//    One whose id also contains "-late-" has a third order, awaiting payment with its start date three days ago: PATCH
//    /rest/v1/orders moves a status and POST /rest/v1/rpc/staff_mark_order_paid marks it paid with a new start date,
//    with the rules of migration 0056, kept per session.
//    A session whose id starts with "staff-requests-" is the owner with two access requests waiting (the count of
//    GET /rest/v1/staff_requests): the pill on the sidebar's Settings row and on the Team tab.
//  - Tech cards and dish nutrition (e2e/admin-nutrition.spec.ts, migrations 0023 and 0033): staff sessions also get three
//    dishes of their own (GET, PATCH and POST /rest/v1/dishes, with the trigger that keeps a dish on "from the card"
//    equal to its card) with fixed tech cards (tech_card_recipes, tech_card_overview), and dish_nutrition and
//    tech_card_nutrition_preview work the card's nutrition out with the rule of 0033. Other sessions see the public
//    menu's dishes. For a session whose id starts with "staff-nonut-", dish_nutrition fails.
//    A session whose id contains "-nutcheck-" has more dishes for the nutrition check (level copies, an archived dish, a
//    copy of an archived level) and the levels they belong to (GET /rest/v1/program_variants). One that also contains
//    "-cutoff-" can write one dish, then PATCH /rest/v1/dishes fails.
//  - Ration print (e2e/admin-ration-print.spec.ts, migration 0035): staff sessions see a 30-day menu of their own dishes
//    (GET /rest/v1/menu_items) and POST /rest/v1/rpc/dish_compositions; a fourth category, packaging, is not food.
//  - Program ingredients (migration 0036): POST /rest/v1/rpc/program_ingredients works the public list out with the
//    function's rule from the public menu above. Those dishes have no tech cards (as on production before the cards are
//    written), so the list is empty and the account build's program page has no ingredient section
//    (e2e/program-ingredients.spec.ts checks the demo build's section; the empty state is checked here).
//  - Cost history (e2e/admin-cost-history.spec.ts, migrations 0037 and 0038): staff sessions keep a price history of their
//    own (GET /rest/v1/ingredient_price_changes, with its exact count in Content-Range, and
//    POST /rest/v1/rpc/ingredient_price_last_changed); ingredient_prices_save adds a change for each price it changes,
//    as the database's trigger does. POST /rest/v1/rpc/ingredient_usage answers a period whose days before today come
//    from the record (recorded_ranges) and today is live (live_ranges: not_recorded). record_cost_days records nothing.
//  - Food cost in Finance (e2e/admin-food-cost.spec.ts, 0038, slice 3): staff sessions see a daily cost record relative
//    to today (costRecord below: a start before which days are "before_history", a complete month, a partial month with
//    a late day and a day not recorded yet, a level whose cost is unknown) through finance_food_cost,
//    finance_food_cost_year and GET /rest/v1/cost_days (the latest day); redo_cost_day re-records it (per session), and
//    a "staff-closed-" session is refused as for a closed month. ingredient_price_moves reads the session's price
//    history. finance_monthly_cashflow and finance_totals answer the same revenue for the Year screen.
//  - Cost history fixes (0039): each price history row carries the unit its price is per (unit, pieces_per_unit,
//    unit_changed, old_unit, old_pieces_per_unit); a fifth category (grains) holds the rice, whose history is longer
//    than the form lists (the form's "earlier changes" count leaves its opening row out: a HEAD count with
//    opening=eq.true) and ends with a change from per kg to per piece. ingredient_price_moves answers unit_before,
//    unit_after, unit_changed and effect_unknown_reason by the rule of 0039 (the rice is on the menu in a unit that
//    does not convert).
//  - Settings (GET /rest/v1/settings, with eq. filters): only the old trial deal row of migration 0041, switched on at
//    20 % without an end date. Promotions (0045) replaced it and nothing reads it any more: e2e/promotions-on.spec.ts
//    checks the trial shows the promotion's 10 %, never these 20 %. Every other key is missing, so the app's defaults
//    apply (delivery windows, cutoff, cycle anchor), as before.
//  - Promotions (GET /rest/v1/promotions, docs/plans/promotions.md, with eq. filters): seven, dated from today (Tashkent)
//    so the suite runs the same on any date (PROMOTIONS below). The public reads only the ones switched on and without a
//    code, as the table's RLS does; staff sessions read all. e2e/promotions-on.spec.ts and admin-promotions.spec.ts. The
//    demo build has none (e2e/promotions-off.spec.ts).
//  - Menu day board (e2e/admin-menu-board.spec.ts, docs/plans/menu-day-board.md): a staff session whose id contains
//    "-board-" sees two programs (BALANCE 1800 / 2200 and LIGHT 1200 with four meals / 1500) and a menu of its own,
//    kept per session: GET, POST (upsert on variant_id, cycle_day, slot) and DELETE (id=in.) of /rest/v1/menu_items,
//    with eq. and in. filters, and GET /rest/v1/program_variants. Its POST refuses another level's recipe copy
//    (dish_wrong_level, migration 0050; a test adds copies through POST /rest/v1/dishes). Its menu_skips (migration 0046, the per-level ticks)
//    start empty and are kept per session too (GET, POST, DELETE with eq. and in. filters). Every other session sees what
//    it saw before, and no skips. A board session whose id also holds "-m6-", "-m7-" or "-m8-" has a BALANCE 3500 with
//    six, seven or eight meals as well (docs/plans/eight-meals.md, e2e/admin-eight-meals.spec.ts; boardPrograms).
//    A board session whose id also contains "-sheet-" has orders to cook on every day (POST
//    /rest/v1/rpc/kitchen_orders_v2) and one day's menu with its dishes embedded, some of them level copies (migration
//    0050): the kitchen's production sheet (SHEET_ORDERS and SHEET_MENU below, e2e/admin-kitchen-sheet.spec.ts).
//  - Calorie levels (e2e/admin-levels.spec.ts, migration 0046): a staff session whose id contains "-levels-" sees
//    BALANCE 1800 / 2200 and LIGHT 1200 / 1500 with ids shaped like the database's (the level actions check them),
//    kept per session with their own menu (the board's day 1): GET /rest/v1/programs and /rest/v1/program_variants,
//    menu_items as for the board, and the RPCs add_program_level, update_program_level, archive_program_level,
//    restore_program_level, delete_program_level and program_level_usage with the database's rules. BALANCE 1800 has a
//    live order (it cannot be archived or change its calories); LIGHT 1500 has a finished one (it cannot be deleted).
//    Managers (slice 2): a session whose id starts with "staff-manager-" is a manager, not the owner. The owner's switch
//    levels_managers (GET /rest/v1/settings?key=eq.levels_managers) is on for a session whose id contains "-lvon-" and
//    off for every other, until the session saves it (POST /rest/v1/settings, kept per session). The level RPCs refuse
//    a manager while it is off (not_allowed, 42501), and a price from a manager, as private.can_edit_levels() does; and
//    a manager's change, archive or delete of a level on the site (level_on_site). Its menu_skips are kept per session
//    (none at first), go with a deleted level, and lose the meals a new meal count does not serve. A session whose id
//    also contains "-noskips-" starts with BALANCE 2200's first snack of day 1 skipped and cannot add any (a 500).
//  - Menu cycle length (e2e/admin-menu-cycle.spec.ts, migration 0049): POST /rest/v1/rpc/set_menu_cycle with the
//    database's rules (the owner only, else not_allowed 42501; 1..CYCLE_MAX days, else invalid_cycle 22023; today keeps its
//    cycle day when it fits, else today becomes day 1 and the anchor moves), kept per staff session and read back as
//    the settings rows cycle_days and cycle_anchor (GET /rest/v1/settings, with eq. and in. filters). The public site
//    reads one shared cycle, changed only by sessions whose id contains "-cycle-"; every other session leaves it at the
//    defaults (no rows: 30 days from 2026-12-01).
//  - Length discount ranges (e2e/admin-length-discounts.spec.ts, migration 0054): GET /rest/v1/durations answers the
//    ranges a staff session saved through POST /rest/v1/rpc/save_length_discounts (the database's rules: owners and
//    managers, whole days 1..60, no overlaps), kept per session; the public site and every other session read the
//    production ranges.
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
  tagline_en: "Everyday balance",
  description_uz: "Har kungi hayot uchun muvozanatli ovqatlanish.",
  description_ru: "Сбалансированное питание на каждый день.",
  description_en: "Balanced meals for every day.",
  photo_url: null,
  sort: 1,
  active: true,
  variants: [
    { id: "e2e-balance-1800", program_id: "e2e-balance", kcal: 1800, meals_per_day: 5, price_per_day: 255000, sort: 1, active: true },
  ],
};

// Length discount ranges as on production since migration 0054: the trial's 2–6 days at the level's price, 7–13 days
// 5 % off, 14–29 and 30+ days 10 % off. Any length 1..60 is priced by the range that holds it (lengthTier()).
const durations = [
  { days: 2, max_days: 6, markup_pct: 0, is_trial: true },
  { days: 7, max_days: 13, markup_pct: -5, is_trial: false },
  { days: 14, max_days: 29, markup_pct: -10, is_trial: false },
  { days: 30, max_days: null, markup_pct: -10, is_trial: false },
];

/** The ranges each staff session saved (absent: the ones above); the public site always reads the ones above. */
const sessionDurations = new Map();
const durationsOf = (session) => sessionDurations.get(session) ?? durations;

/**
 * public.save_length_discounts (migration 0054) with the database's rules: owners and managers (not_allowed, 42501,
 * else); 1..12 rows of whole days 1..60 with from ≤ to (or no end) and a discount 0..90, at most one trial
 * (bad_length_ranges, 22023); no two rows over one day (length_ranges_overlap, 23P01). The list replaces the session's.
 */
async function saveLengthDiscountsRpc(req, session, send) {
  const body = await readBody(req);
  const fail = (status, code, message) => send(status, { code, details: null, hint: null, message });
  if (!["owner", "manager"].includes(staffRowOf(session).role)) return fail(403, "42501", "not_allowed");
  const list = body?.p_rows;
  if (!Array.isArray(list) || list.length < 1 || list.length > 12) return fail(400, "22023", "bad_length_ranges");
  const whole = (n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 60;
  const saved = [];
  for (const row of list) {
    const to = row?.max_days ?? null;
    const discount = row?.discount;
    if (!whole(row?.days) || (to !== null && (!whole(to) || to < row.days))) return fail(400, "22023", "bad_length_ranges");
    if (typeof discount !== "number" || discount < 0 || discount > 90) return fail(400, "22023", "bad_length_ranges");
    const pct = Math.round(discount * 100) / 100;
    saved.push({ days: row.days, max_days: to, markup_pct: pct === 0 ? 0 : -pct, is_trial: row.is_trial === true });
  }
  if (saved.filter((d) => d.is_trial).length > 1) return fail(400, "22023", "bad_length_ranges");
  for (const [i, a] of saved.entries()) {
    for (const b of saved.slice(i + 1)) {
      if (a.days <= (b.max_days ?? 60) && b.days <= (a.max_days ?? 60)) return fail(409, "23P01", "length_ranges_overlap");
    }
  }
  sessionDurations.set(session, saved.sort((a, b) => a.days - b.days));
  return send(204);
}

/** public.settings rows: the old trial deal on (20 %, no last day), which nothing reads since promotions (0045). */
const SETTINGS = [{ key: "trial_deal", value: { enabled: true, percent_off: 20, ends_on: null } }];

// ---------- the menu cycle's length (migration 0049) ----------

/** The menu cycle each staff session set (absent: no rows, the defaults), and the public site's one. */
const menuCycles = new Map();
let publicCycle = null;
const CYCLE_DEFAULT = { days: 30, anchor: "2026-12-01" };
/** The longest cycle: MAX_CYCLE_DAYS of src/lib/data/types.ts, read from its source so there is one number (30 until
 * 0052_menu_cycle_sixty.sql raises it to 60). */
const CYCLE_MAX = Number(
  /export const MAX_CYCLE_DAYS = (\d+);/.exec(readFileSync(new URL("../src/lib/data/types.ts", import.meta.url), "utf8"))?.[1],
);
if (!Number.isInteger(CYCLE_MAX)) throw new Error("e2e mock: MAX_CYCLE_DAYS not found in src/lib/data/types.ts");
const cycleRows = (cycle) =>
  cycle ? [{ key: "cycle_days", value: cycle.days }, { key: "cycle_anchor", value: cycle.anchor }] : [];
const cycleDayIn = (day, anchor, days) => {
  const apart = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86_400_000);
  return (((apart % days) + days) % days) + 1;
};

/** public.set_menu_cycle: the owner; 1..CYCLE_MAX; today keeps its day if it fits, else today is day 1 (the anchor moves). */
async function setMenuCycleRpc(req, session, send) {
  const body = await readBody(req);
  const fail = (status, code, message) => send(status, { code, details: null, hint: null, message });
  if (staffRowOf(session).role !== "owner") return fail(403, "42501", "not_allowed");
  const days = body?.p_days;
  if (!Number.isInteger(days) || days < 1 || days > CYCLE_MAX) return fail(400, "22023", "invalid_cycle");
  const before = menuCycles.get(session) ?? CYCLE_DEFAULT;
  const today = tashkentToday();
  const oldDay = cycleDayIn(today, before.anchor, before.days);
  const newDay = oldDay <= days ? oldDay : 1;
  const anchor =
    days === before.days ? before.anchor : new Date(Date.parse(`${today}T00:00:00Z`) - (newDay - 1) * 86_400_000).toISOString().slice(0, 10);
  const after = { days, anchor };
  menuCycles.set(session, after);
  if (session.includes("-cycle-")) publicCycle = after;
  return send(200, { days, anchor, today_day: newDay, previous_days: before.days, previous_today_day: oldDay });
}

/**
 * public.promotions rows (migration 0045), dated from today in Tashkent: the trial's 10 % for every program (the
 * production row 0045 seeds), 15 % on two weeks of BALANCE only until 20 days from now, 25 % on a month of LIGHT only
 * (not on the public site, so never shown), 50 % on everything from tomorrow (sent to the site, which must not show it
 * yet), 40 % that ended yesterday, 60 % switched off, and 70 % behind a code (slice 2: never automatic). Ids are fixed
 * (e2e/admin-promotions.spec.ts opens them).
 */
function promotionRows() {
  const row = (n, names, percent_off, extra) => ({
    id: `e2e00000-0000-4000-8000-0000000000a${n}`,
    name: names[0],
    name_ru: names[1],
    name_en: names[2],
    percent_off,
    starts_on: tashkentDay(-10),
    ends_on: null,
    durations: [],
    program_ids: [],
    active: true,
    code: null,
    once_per_phone: false,
    created_at: `2026-12-0${n}T00:00:00Z`,
    ...extra,
  });
  return [
    row(1, ["Sinov kunlari chegirmasi", "Скидка на пробные дни", "Trial days deal"], 10, { durations: [2] }),
    row(2, ["Ikki hafta", "Две недели", "Two weeks"], 15, { durations: [14], program_ids: ["e2e-balance"], starts_on: tashkentDay(-1), ends_on: tashkentDay(20) }),
    row(3, ["LIGHT oyi", "Месяц LIGHT", "LIGHT month"], 25, { durations: [30], program_ids: ["e2e-light"] }),
    row(4, ["Tez orada", "Скоро", "Coming soon"], 50, { starts_on: tashkentDay(1) }),
    row(5, ["Tugagan", "Закончилась", "Ended"], 40, { starts_on: tashkentDay(-30), ends_on: tashkentDay(-1) }),
    row(6, ["Oʻchirilgan", "Выключена", "Switched off"], 60, { active: false }),
    row(7, ["Kod bilan", "По коду", "With a code"], 70, { code: "E2E70" }),
  ];
}

const dish = (id, name_uz, name_ru, weight, kcal_100) => ({
  id,
  name_uz,
  name_ru,
  name_en: "",
  photo_url: null,
  default_weight_g: weight,
  kcal_100,
  protein_100: 10,
  fat_100: 5,
  carbs_100: 12,
  ingredients_uz: "",
  ingredients_ru: "",
  ingredients_en: "",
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
// Cycle day 30 also has the three meals of six to eight a day (0047, docs/plans/eight-meals.md), stored out of time order:
// the site lists all eight in time order with their names (e2e/admin-eight-meals.spec.ts).
for (const [slot, d] of [
  ["snack3", SLOT_DISHES[3][1]],
  ["lunch2", SLOT_DISHES[2][1]],
  ["breakfast2", SLOT_DISHES[1][1]],
]) {
  menu.push({ id: `e2e-30-${slot}`, variant_id: program.variants[0].id, cycle_day: 30, slot, dish_id: d.id, weight_g: d.default_weight_g, dish: d });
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
const WINDOWS = ["08:00–11:00"];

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

/**
 * The back office's staff row for a "staff-" session: the owner (an admin for "staff-admin-"), Russian panel; Uzbek
 * for "staff-uz-", English for "staff-en-". Made up.
 */
const staffRow = { user_id: fixture.user.id, name: "E2E Owner", role: "owner", locale: "ru" };
const isStaffSession = (session) => session.startsWith("staff-");
/** The panel language a staff session chose with the language switch (PATCH /rest/v1/staff), kept like the pauses. */
const staffLocales = new Map();
const staffRowOf = (session) => {
  const row = session.startsWith("staff-admin-")
    ? { ...staffRow, name: "E2E Admin", role: "admin" }
    : session.startsWith("staff-manager-")
      ? { ...staffRow, name: "E2E Manager", role: "manager" }
      : session.startsWith("staff-en-")
      ? { ...staffRow, locale: "en" }
      : session.startsWith("staff-uz-")
        ? { ...staffRow, locale: "uz" }
        : staffRow;
  return staffLocales.has(session) ? { ...row, locale: staffLocales.get(session) } : row;
};

/**
 * Orders for a staff session whose id contains "-orders-" (e2e/admin-requests.spec.ts, docs/plans/requests-and-save-state.md,
 * slice 2): two requests from the site (status "new", 5 minutes and 3 hours old, one with a utm_source) and two orders
 * (awaiting payment, delivering), dated from now. Owners and managers only, as RLS. Every other session has none.
 * The customers are made up.
 */
const ORDERS_SESSION = "-orders-";
const LATE_SESSION = "-late-";
/** What a "-late-" session changed on its orders: session → order id → fields. */
const orderChanges = new Map();
function changeOrder(session, id, fields) {
  const changes = orderChanges.get(session) ?? new Map();
  changes.set(id, { ...changes.get(id), ...fields, updated_at: new Date().toISOString() });
  orderChanges.set(session, changes);
}
function staffOrders(session) {
  if (!session.includes(ORDERS_SESSION) || staffRowOf(session).role === "admin") return [];
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const base = {
    variant_id: "e2e-balance-1800",
    program_name: "BALANCE",
    kcal: 1800,
    weekdays_only: false,
    start_date: tashkentDay(2),
    price_per_day: 255000,
    address: "E2E street 1",
    delivery_window: "08:00–11:00",
    comment: "",
    exclusions: "",
    locale: "ru",
    staff_note: "",
    payment_method: null,
    cancel_reason: null,
    created_by: null,
    user_id: null,
    delivery_lat: null,
    delivery_lng: null,
  };
  const order = (n, status, minutes, extra) => ({
    ...base,
    id: `e2e00000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`,
    number: 1000 + n,
    status,
    days: 14,
    total: 255000 * 14,
    consent_at: ago(minutes),
    created_at: ago(minutes),
    updated_at: ago(minutes),
    source: {},
    ...extra,
  });
  return [
    order(1, "new", 5, { customer_name: "E2E Request One", phone: "+998900000101", source: { utm_source: "instagram" } }),
    order(2, "new", 180, { customer_name: "E2E Request Two", phone: "+998900000102", days: 7, total: 255000 * 7 }),
    order(3, "confirmed", 60 * 24 * 2, { customer_name: "E2E Order Three", phone: "+998900000103" }),
    order(4, "active", 60 * 24 * 5, { customer_name: "E2E Order Four", phone: "+998900000104", start_date: tashkentDay(-3), payment_method: "card" }),
    ...(session.includes(LATE_SESSION)
      ? [order(5, "confirmed", 60 * 24 * 4, { customer_name: "E2E Order Late", phone: "+998900000105", start_date: tashkentDay(-3) })]
      : []),
  ].map((row) => ({ ...row, ...orderChanges.get(session)?.get(row.id) }));
}

/** PATCH /rest/v1/orders of a "-late-" session: the rows the filters match, changed; a passed start refuses paid (0056). */
async function patchOrders(req, session, params, send) {
  const body = await readBody(req);
  const list = staffOrders(session).filter((row) => matches(row, params));
  if (body.status === "paid" && list.some((row) => row.start_date < tashkentDay())) {
    return send(400, { code: "23514", details: null, hint: null, message: "start_date_passed" });
  }
  for (const row of list) changeOrder(session, row.id, body);
  return send(200, list.map(({ id }) => ({ id })));
}

/** public.staff_mark_order_paid (0056), without pauses and weekdays-only orders: the mock's late order has neither. */
async function markOrderPaidRpc(req, session, send) {
  const body = await readBody(req);
  const fail = (code, message) => send(400, { code, details: null, hint: null, message });
  const row = staffOrders(session).find((item) => item.id === body.p_id);
  if (!row) return fail("P0002", "not_found");
  if (row.status !== "confirmed") return fail("P0001", `invalid_transition: ${row.status} -> paid`);
  if (!["cash", "card", "transfer"].includes(body.p_payment_method)) return fail("23514", "payment_method_required");
  const start = body.p_start_date ?? row.start_date;
  if (start !== row.start_date) {
    if (row.start_date >= tashkentDay()) return fail("55000", "start_date_not_passed");
    if (start < tashkentDay() || start > tashkentDay(60)) return fail("P0001", "invalid_date");
  } else if (start < tashkentDay()) return fail("23514", "start_date_passed");
  changeOrder(session, row.id, { status: "paid", payment_method: body.p_payment_method, start_date: start });
  return send(200, { start_date: start, end_date: null });
}

/** PostgREST "neq." filters from the query string, e.g. ?status=neq.new. */
function matchesNeq(row, params) {
  for (const [key, value] of params) {
    if (!value.startsWith("neq.") || !(key in row)) continue;
    if (String(row[key]) === value.slice(4)) return false;
  }
  return true;
}

/** Four ingredient categories with their icons (0034) and whether they are food (0035): packaging is not. */
const ingredientCategories = [
  { id: "e2e00000-0000-4000-8000-0000000000c1", name_ru: "Мясо и птица", name_uz: "Goʻsht va parranda", name_en: "Meat and poultry", sort: 10, icon: "meat", is_food: true },
  { id: "e2e00000-0000-4000-8000-0000000000c2", name_ru: "Овощи", name_uz: "Sabzavotlar", name_en: "Vegetables", sort: 40, icon: "vegetable", is_food: true },
  { id: "e2e00000-0000-4000-8000-0000000000c3", name_ru: "Молочное и яйца", name_uz: "Sut mahsulotlari va tuxum", name_en: "Dairy and eggs", sort: 30, icon: "egg", is_food: true },
  { id: "e2e00000-0000-4000-8000-0000000000c4", name_ru: "Упаковка", name_uz: "Qadoq", name_en: "Packaging", sort: 90, icon: "package", is_food: false },
  { id: "e2e00000-0000-4000-8000-0000000000c5", name_ru: "Крупы", name_uz: "Yormalar", name_en: "Grains", sort: 20, icon: "grain", is_food: true },
];

const ingredient = (n, category, name_ru, name_uz, unit, usual_price, extra = {}) => ({
  id: `e2e00000-0000-4000-8000-00000000000${n}`,
  name_ru,
  name_uz,
  name_en: "",
  category_id: ingredientCategories[category].id,
  unit,
  usual_price,
  pieces_per_unit: null,
  kcal_100: null,
  protein_100: null,
  fat_100: null,
  carbs_100: null,
  piece_weight_g: null,
  loss_pct: 0,
  icon: null,
  show_on_site: true,
  archived_at: null,
  updated_at: "2026-11-24T10:00:00Z",
  ...extra,
});

/**
 * A staff session's catalogue, fresh per session: two without a price, one archived (not on the price sheet). The
 * chicken has nutrition, the carrots have none, the eggs (counted in pieces) have nutrition but no piece weight, the
 * container (packaging, not food) has zeros and a piece weight.
 */
function freshIngredients() {
  return [
    ingredient(1, 0, "Куриное филе", "Tovuq filesi", "kg", 52000, { icon: "poultry", kcal_100: 113, protein_100: 23.6, fat_100: 1.9, carbs_100: 0.4 }),
    ingredient(2, 0, "Говядина", "Mol goʻshti", "kg", null),
    ingredient(3, 1, "Морковь", "Sabzi", "kg", 8000),
    ingredient(4, 1, "Огурцы", "Bodring", "kg", null, { show_on_site: false }),
    ingredient(5, 1, "Свёкла", "Lavlagi", "kg", null, { archived_at: "2026-11-01T10:00:00Z" }),
    ingredient(6, 2, "Яйца", "Tuxum", "pcs", 1500, { kcal_100: 157, protein_100: 12.7, fat_100: 11.5, carbs_100: 0.7 }),
    ingredient(7, 3, "Контейнер", "Konteyner", "pcs", 1200, {
      kcal_100: 0, protein_100: 0, fat_100: 0, carbs_100: 0, piece_weight_g: 15, icon: "package", show_on_site: false,
    }),
    // Bought by the kilo until October 2026, then by the piece (migration 0039: its history keeps each price's unit).
    ingredient(8, 4, "Рис", "Guruch", "pcs", 500),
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

/** The rice's long history: 31 changes of its price per kg in September 2026, 10 000 → 13 100, 100 at a time. */
const RICE_KG_CHANGES = 31;

/**
 * A staff session's price history (0037), fresh per session: the opening rows of the priced ingredients, and two real
 * changes of the chicken (48 000 → 50 000 → 52 000), one of the eggs (1 400 → 1 500) by someone without a display name.
 * The carrots and the container have only their opening rows. The rice (0039) has more rows than the form lists: an
 * opening row (10 000 per kg on 1 September 2026), RICE_KG_CHANGES changes per kg in September, then on 15 October one
 * change to 500 per piece (unit_changed, from kg). Every row carries the unit its price is per, as the trigger of 0039
 * (and its backfill) writes it.
 */
function freshPriceChanges() {
  const units = new Map(freshIngredients().map((i) => [i.id, i]));
  const row = (id, n, old_price, new_price, changed_at, extra = {}) => ({
    id,
    ingredient_id: ingredientId(n),
    old_price,
    new_price,
    opening: false,
    changed_at,
    changed_by_name: "E2E Owner",
    unit: units.get(ingredientId(n)).unit,
    pieces_per_unit: units.get(ingredientId(n)).pieces_per_unit,
    unit_changed: false,
    old_unit: null,
    old_pieces_per_unit: null,
    ...extra,
  });
  const riceStart = Date.parse("2026-09-02T05:00:00Z");
  const rice = [
    row(8, 8, null, 10000, "2026-09-01T05:00:00Z", { opening: true, changed_by_name: "", unit: "kg" }),
    ...Array.from({ length: RICE_KG_CHANGES }, (_, i) =>
      row(9 + i, 8, 10000 + i * 100, 10100 + i * 100, new Date(riceStart + i * 20 * 3_600_000).toISOString(), { unit: "kg" }),
    ),
    row(9 + RICE_KG_CHANGES, 8, 10000 + RICE_KG_CHANGES * 100, 500, "2026-10-15T06:00:00Z", {
      unit_changed: true,
      old_unit: "kg",
    }),
  ];
  return [
    row(1, 1, null, 48000, "2026-11-01T05:00:00Z", { opening: true, changed_by_name: "" }),
    row(2, 3, null, 8000, "2026-11-01T05:00:00Z", { opening: true, changed_by_name: "" }),
    row(3, 6, null, 1400, "2026-11-01T05:00:00Z", { opening: true, changed_by_name: "" }),
    row(4, 7, null, 1200, "2026-11-01T05:00:00Z", { opening: true, changed_by_name: "" }),
    row(5, 1, 48000, 50000, "2026-11-20T06:30:00Z", { changed_by_name: "E2E Manager" }),
    row(6, 1, 50000, 52000, "2026-12-03T07:15:00Z"),
    // A staff member without a display name: the history keeps no name (never an email) and shows "—".
    row(7, 6, 1400, 1500, "2026-11-25T08:00:00Z", { changed_by_name: "" }),
    ...rice,
  ];
}

/** session id → that staff session's price changes. */
const priceChangesBySession = new Map();

function sessionPriceChanges(sessionId) {
  let list = priceChangesBySession.get(sessionId);
  if (!list) {
    list = freshPriceChanges();
    priceChangesBySession.set(sessionId, list);
  }
  return list;
}

/** ingredient_price_last_changed (0037): the latest real change of each ingredient (opening rows are not changes). */
function lastChangedRows(sessionId) {
  const latest = new Map();
  for (const change of sessionPriceChanges(sessionId)) {
    if (change.opening) continue;
    const seen = latest.get(change.ingredient_id);
    if (!seen || change.changed_at > seen) latest.set(change.ingredient_id, change.changed_at);
  }
  return [...latest].map(([ingredient_id, changed_at]) => ({ ingredient_id, changed_at }));
}

/** Today in Tashkent (UTC+5, no daylight saving), "YYYY-MM-DD". */
const tashkentToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
/** The calendar day before "YYYY-MM-DD". */
const dayBefore = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * ingredient_usage (0023, replaced in 0038): a fixed estimate for any period that reaches today. The days before today
 * are read from the record, today is live (used_live_from), so the Usage tab shows its "live" mark.
 */
async function usageRpc(req, send) {
  const body = await readBody(req);
  const today = tashkentToday();
  const from = typeof body.p_from === "string" ? body.p_from : today;
  const to = typeof body.p_to === "string" ? body.p_to : today;
  const usedTo = to < today ? to : today;
  const counted = usedTo >= from;
  const chicken = ingredient(1, 0, "Куриное филе", "Tovuq filesi", "kg", 52000);
  const liveToday = counted && usedTo === today;
  const recordedTo = liveToday ? dayBefore(today) : usedTo;
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
  const recorded = counted && recordedTo >= from ? [{ from, to: recordedTo }] : [];
  return send(200, {
    from,
    to,
    used_to: counted ? usedTo : null,
    used_live_from: liveToday ? today : null,
    record_start: "2026-11-01",
    stored_days: recorded.length ? days(from, recordedTo) : 0,
    live_days: liveToday ? 1 : 0,
    live_ranges: liveToday ? [{ from: today, to: today, reason: "not_recorded" }] : [],
    recorded_ranges: recorded,
    rations: counted ? 12 : 0,
    no_menu_rations: 0,
    dishes: counted ? 2 : 0,
    counted_dishes: counted ? 2 : 0,
    uncounted: [],
    rows: counted
      ? [
          {
            ingredient_id: chicken.id,
            name_ru: chicken.name_ru,
            name_uz: chicken.name_uz,
            name_en: "",
            category_id: chicken.category_id,
            unit: "kg",
            usual_price: 52000,
            bought: "3.000",
            bought_amount: 156000,
            other_units: false,
            used: "2.400",
            diff: "0.600",
          },
        ]
      : [],
  });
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
  const history = sessionPriceChanges(session);
  for (const [row, price] of changes) {
    if (row.usual_price === price) continue;
    // The price history's trigger (0037): one row per real change, with who made it.
    history.push({
      id: history.reduce((max, change) => Math.max(max, change.id), 0) + 1,
      ingredient_id: row.id,
      old_price: row.usual_price,
      new_price: price,
      opening: false,
      changed_at: new Date().toISOString(),
      changed_by_name: staffRowOf(session).name,
      unit: row.unit,
      pieces_per_unit: row.pieces_per_unit,
      unit_changed: false,
      old_unit: null,
      old_pieces_per_unit: null,
    });
    row.usual_price = price;
    changed++;
  }
  return send(200, changed);
}

// ---------- tech cards and dish nutrition (0023, 0033) ----------

const adminDishId = (n) => `e2e00000-0000-4000-8000-0000000000d${n}`;
const ingredientId = (n) => `e2e00000-0000-4000-8000-00000000000${n}`;

/**
 * A staff session's dishes, fresh per session: the first two typed by hand (the steamed fillet verified), the omelette on
 * "from the card" (its card cannot be calculated: the eggs have no piece weight) and with allergens.
 */
function freshAdminDishes() {
  const adminDish = (n, name_ru, name_uz, [kcal_100, protein_100, fat_100, carbs_100], extra = {}) => ({
    ...dish(adminDishId(n), name_uz, name_ru, 300, kcal_100),
    protein_100,
    fat_100,
    carbs_100,
    archived_at: null,
    nutrition_from_card: false,
    updated_at: "2026-11-24T10:00:00Z",
    ...extra,
  });
  return [
    adminDish(1, "Курица с морковью", "Tovuq va sabzi", [150, 20, 5, 3]),
    adminDish(2, "Куриное филе на пару", "Bugʻda pishgan tovuq filesi", [120, 25, 2, 1], { verified: true }),
    adminDish(3, "Омлет", "Omlet", [150, 11, 11, 1], { nutrition_from_card: true, allergens: ["egg", "milk"] }),
  ];
}

/** The nutrition check's sessions (docs/plans/review-high-fixes.md, slice 8) and the calorie levels of their copies. */
const isNutritionCheckSession = (session) => isStaffSession(session) && session.includes("-nutcheck-");
const checkLevel = (kcal, archived_at = null) => ({ id: `e2e-balance-${kcal}`, kcal, archived_at, program: { name: program.name } });
const CHECK_LEVELS = [checkLevel(1500), checkLevel(1800), checkLevel(2500, "2026-12-01T10:00:00Z")];

/** Their extra dishes: two copies whose cards give more, one on an archived level and an archived dish (both not listed). */
function nutritionCheckDishes() {
  const [chicken, steamed] = freshAdminDishes();
  const extra = (row, n, fields) => ({ ...row, id: adminDishId(n), verified: false, ...fields });
  return [
    extra(steamed, 4, { base_dish_id: steamed.id, level_variant_id: "e2e-balance-1800", code: "О-04" }),
    extra(chicken, 5, { base_dish_id: chicken.id, level_variant_id: "e2e-balance-1500", active: false }),
    extra(steamed, 6, { name_ru: "Архивное филе", archived_at: "2026-12-01T10:00:00Z", active: false }),
    extra(steamed, 7, { base_dish_id: steamed.id, level_variant_id: "e2e-balance-2500" }),
  ];
}

/** The dishes' tech cards: batch output and lines [ingredient n, quantity, unit]. The same for every session. */
const TECH_CARDS = new Map([
  [adminDishId(1), { batch: 600, lines: [[1, "500.000", "g"], [3, "200.000", "g"]] }],
  [adminDishId(2), { batch: 400, lines: [[1, "500.000", "g"]] }],
  [adminDishId(3), { batch: 165, lines: [[7, "1.000", "pcs"], [6, "3.000", "pcs"]] }],
  // Only in a nutrition check's session: 125,6 and 188,3 kcal per 100 g, and two dishes the check leaves out.
  [adminDishId(4), { batch: 450, lines: [[1, "500.000", "g"]] }],
  [adminDishId(5), { batch: 300, lines: [[1, "500.000", "g"]] }],
  [adminDishId(6), { batch: 300, lines: [[1, "500.000", "g"]] }],
  [adminDishId(7), { batch: 300, lines: [[1, "500.000", "g"]] }],
]);

const dishesBySession = new Map();

function sessionDishes(sessionId) {
  let list = dishesBySession.get(sessionId);
  if (!list) {
    list = freshAdminDishes();
    if (isNutritionCheckSession(sessionId)) list.push(...nutritionCheckDishes());
    dishesBySession.set(sessionId, list);
  }
  return list;
}

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * The rule of 0033 over lines [{ ingredient, qty, unit }] (ingredient null when unknown): the state, the values per
 * 100 g when "ok", and per line its problem. Plain floats are enough for the suite's numbers.
 */
function nutritionRule(batch, lines) {
  const sums = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  let invalid = 0;
  let noNutrition = 0;
  let noPiece = 0;
  const problems = lines.map(({ ingredient, qty, unit }) => {
    if (!ingredient) return (invalid++, "ingredient");
    if (!(qty > 0)) return (invalid++, "quantity");
    if (!["g", "ml", "pcs"].includes(unit)) return (invalid++, "unit");
    if (ingredient.kcal_100 === null) return (noNutrition++, "nutrition");
    const grams = unit === "pcs" ? (ingredient.piece_weight_g === null ? null : qty * ingredient.piece_weight_g) : qty;
    if (grams === null) return (noPiece++, "piece");
    sums.kcal += grams * ingredient.kcal_100;
    sums.protein += grams * ingredient.protein_100;
    sums.fat += grams * ingredient.fat_100;
    sums.carbs += grams * ingredient.carbs_100;
    return null;
  });
  const per100 = batch ? { kcal: round1(sums.kcal / batch), protein: round1(sums.protein / batch), fat: round1(sums.fat / batch), carbs: round1(sums.carbs / batch) } : null;
  const state =
    lines.length === 0 ? "empty"
    : invalid > 0 ? "invalid"
    : noNutrition > 0 ? "nutrition"
    : noPiece > 0 ? "piece"
    : !per100 ? "batch"
    : per100.kcal > 900 || per100.protein + per100.fat + per100.carbs > 100 ? "range"
    : "ok";
  return { state, per100: state === "ok" ? per100 : null, problems, noNutrition, noPiece };
}

/** private.tech_card_nutrition for one dish of a session. */
function cardNutrition(session, dishId) {
  const card = TECH_CARDS.get(dishId);
  if (!card) return { state: "none", lines: 0, batch: null, per100: null, noNutrition: 0, noPiece: 0 };
  const ingredients = sessionIngredients(session);
  const rule = nutritionRule(
    card.batch,
    card.lines.map(([n, qty, unit]) => ({ ingredient: ingredients.find((i) => i.id === ingredientId(n)) ?? null, qty: Number(qty), unit })),
  );
  return { ...rule, lines: card.lines.length, batch: card.batch };
}

/** dishes_nutrition_from_card (0033): a dish on "from the card" whose card is "ok" stores the card's values. */
function applyCardNutrition(session, row) {
  if (!row.nutrition_from_card) return;
  const n = cardNutrition(session, row.id);
  if (n.state !== "ok") return;
  row.kcal_100 = n.per100.kcal;
  row.protein_100 = n.per100.protein;
  row.fat_100 = n.per100.fat;
  row.carbs_100 = n.per100.carbs;
}

/** dish_nutrition (0033), every dish of the session. */
function dishNutritionRows(session) {
  return sessionDishes(session).map((d) => {
    const n = cardNutrition(session, d.id);
    const ok = n.state === "ok";
    return {
      dish_id: d.id,
      state: n.state,
      lines: n.lines,
      batch_output_g: n.batch,
      kcal_100: ok ? n.per100.kcal : null,
      protein_100: ok ? n.per100.protein : null,
      fat_100: ok ? n.per100.fat : null,
      carbs_100: ok ? n.per100.carbs : null,
      missing_nutrition: n.noNutrition,
      missing_piece: n.noPiece,
      from_card: d.nutrition_from_card,
      differs: ok
        ? d.kcal_100 !== n.per100.kcal || d.protein_100 !== n.per100.protein || d.fat_100 !== n.per100.fat || d.carbs_100 !== n.per100.carbs
        : null,
    };
  });
}

/** tech_card_recipes (0023) for the asked dishes that have a card. */
function recipesRows(session, ids) {
  const ingredients = sessionIngredients(session);
  return (Array.isArray(ids) ? ids : [])
    .filter((id) => TECH_CARDS.has(id))
    .map((id) => ({
      dish_id: id,
      batch_output_g: TECH_CARDS.get(id).batch,
      method: "",
      notes: "",
      updated_at: "2026-11-24T10:00:00Z",
      updated_by_name: "E2E Owner",
      lines: TECH_CARDS.get(id).lines.map(([n, quantity, unit], index) => {
        const ing = ingredients.find((i) => i.id === ingredientId(n));
        return {
          ingredient_id: ing.id,
          name_ru: ing.name_ru,
          name_uz: ing.name_uz,
          name_uzc: "",
          ingredient_unit: ing.unit,
          quantity,
          unit,
          unit_ok: true,
          sort: index + 1,
        };
      }),
    }));
}

/**
 * dish_compositions (0035) for the asked dishes of the session: the food lines of each card (the container is not food),
 * heaviest first (pieces × the piece weight), a piece line without a weight last and counted in unordered.
 */
function compositionRows(session, ids) {
  const ingredients = sessionIngredients(session);
  const food = new Set(ingredientCategories.filter((c) => c.is_food).map((c) => c.id));
  return sessionDishes(session)
    .filter((d) => Array.isArray(ids) && ids.includes(d.id))
    .map((d) => {
      const card = TECH_CARDS.get(d.id);
      if (!card) return { dish_id: d.id, state: "none", items: [], unordered: 0 };
      const lines = card.lines
        .map(([n, quantity, unit], index) => {
          const ing = ingredients.find((i) => i.id === ingredientId(n));
          const qty = Number(quantity);
          const grams = unit === "pcs" ? (ing.piece_weight_g === null ? null : qty * ing.piece_weight_g) : qty;
          return { ing, grams, index };
        })
        .filter(({ ing }) => food.has(ing.category_id))
        .sort((a, b) => (a.grams === null) - (b.grams === null) || (b.grams ?? 0) - (a.grams ?? 0) || a.index - b.index);
      return {
        dish_id: d.id,
        state: lines.length === 0 ? "empty" : "ok",
        items: lines.map(({ ing }) => ({ ingredient_id: ing.id, name_ru: ing.name_ru, name_uz: ing.name_uz, name_uzc: "" })),
        unordered: lines.filter((line) => line.grams === null).length,
      };
    });
}

/**
 * The 30-day menu a staff session sees (e2e/admin-ration-print.spec.ts): the session's own dishes on the level's first
 * two days (day 1: the omelette, the steamed fillet and the chicken with carrots; day 2: the fillet and the chicken),
 * every other day empty. The public menu (and the build) keeps the catalogue's dishes.
 */
const STAFF_MENU = [
  [1, "breakfast", 3, 200],
  [1, "lunch", 2, 350],
  [1, "dinner", 1, 300],
  [2, "lunch", 2, 300],
  [2, "dinner", 1, 200],
].map(([day, slot, n, weight_g]) => ({
  id: `e2e-staff-${day}-${slot}`,
  variant_id: program.variants[0].id,
  cycle_day: day,
  slot,
  dish_id: adminDishId(n),
  weight_g,
}));

// ---------- the menu day board (e2e/admin-menu-board.spec.ts) ----------

const isBoardSession = (session) => isStaffSession(session) && session.includes("-board-");

/** public.meal_slot in time order (0001, 0047). */
const MEAL_ORDER = ["breakfast", "breakfast2", "snack1", "lunch", "snack2", "lunch2", "dinner", "snack3"];

/** The board's two programs: the catalogue's BALANCE with a second level, and LIGHT with a four-meal level. */
const BOARD_PROGRAMS = [
  {
    ...program,
    variants: [
      program.variants[0],
      { id: "e2e-balance-2200", program_id: "e2e-balance", kcal: 2200, meals_per_day: 5, price_per_day: 285000, sort: 2, active: true },
    ],
  },
  {
    ...program,
    id: "e2e-light",
    slug: "light",
    name: "LIGHT",
    tag_color: "#7FA37A",
    sort: 2,
    variants: [
      { id: "e2e-light-1200", program_id: "e2e-light", kcal: 1200, meals_per_day: 4, price_per_day: 205000, sort: 1, active: true },
      { id: "e2e-light-1500", program_id: "e2e-light", kcal: 1500, meals_per_day: 5, price_per_day: 225000, sort: 2, active: true },
    ],
  },
];

/**
 * The board's programs for a session. A session whose id holds "-m6-", "-m7-" or "-m8-" (docs/plans/eight-meals.md)
 * also has BALANCE 3500 with six, seven or eight meals (e2e/admin-eight-meals.spec.ts); every other board session sees
 * BOARD_PROGRAMS as before.
 */
function boardPrograms(session) {
  const meals = Number(/-m([678])-/.exec(session)?.[1] ?? 0);
  if (!meals) return BOARD_PROGRAMS;
  const [balance, ...rest] = BOARD_PROGRAMS;
  const extra = { id: "e2e-balance-3500", program_id: "e2e-balance", kcal: 3500, meals_per_day: meals, price_per_day: 420000, sort: 3, active: true };
  return [{ ...balance, variants: [...balance.variants, extra] }, ...rest];
}

/**
 * A board session's menu, fresh per session. Day 1: the omelette, the steamed fillet and the chicken with carrots for
 * every level, grams per level. Day 2: BALANCE's lunch differs per level (old data: the "mixed" cell). Other days empty.
 */
function freshBoardMenu() {
  const rows = [];
  const add = (variant_id, cycle_day, slot, n, weight_g) =>
    rows.push({ id: `e2e-board-${variant_id}-${cycle_day}-${slot}`, variant_id, cycle_day, slot, dish_id: adminDishId(n), weight_g });
  for (const [variant, grams] of [
    ["e2e-balance-1800", [200, 350, 300]],
    ["e2e-balance-2200", [250, 430, 370]],
    ["e2e-light-1200", [150, 250, 200]],
    ["e2e-light-1500", [180, 300, 250]],
  ]) {
    add(variant, 1, "breakfast", 3, grams[0]);
    add(variant, 1, "lunch", 2, grams[1]);
    add(variant, 1, "dinner", 1, grams[2]);
  }
  add("e2e-balance-1800", 2, "lunch", 2, 300);
  add("e2e-balance-2200", 2, "lunch", 1, 360);
  return rows;
}

/**
 * The production sheet of a "-board-" session whose id also holds "-sheet-" (e2e/admin-kitchen-sheet.spec.ts), the same
 * on every day: BALANCE 1800 two rations, BALANCE 2200 one, LIGHT 1200 three. Breakfast is one main dish for everyone;
 * lunch is one main dish at 300 g for everyone, but both BALANCE levels cook their own copy of it (migration 0050).
 */
const isSheetSession = (session) => isBoardSession(session) && session.includes("-sheet-");
const SHEET_ORDERS = ["e2e-balance-1800", "e2e-balance-1800", "e2e-balance-2200", "e2e-light-1200", "e2e-light-1200", "e2e-light-1200"].map(
  (variant_id, i) => ({ number: 2001 + i, variant_id, status: "paid", day_index: 1, days: 7, exclusions: "", exclusion_tags: [] }),
);
const sheetDish = (id, name_ru, level = null) => ({
  id,
  name_uz: name_ru,
  name_ru,
  name_en: "",
  active: true,
  verified: true,
  base_dish_id: level ? "e2e-sheet-plov" : null,
  level_variant_id: level,
});
const SHEET_OMELETTE = sheetDish("e2e-sheet-omelette", "Омлет");
const SHEET_MENU = [
  ["e2e-balance-1800", "breakfast", SHEET_OMELETTE, 200],
  ["e2e-balance-2200", "breakfast", SHEET_OMELETTE, 200],
  ["e2e-light-1200", "breakfast", SHEET_OMELETTE, 150],
  ["e2e-balance-1800", "lunch", sheetDish("e2e-sheet-plov-1800", "Плов", "e2e-balance-1800"), 300],
  ["e2e-balance-2200", "lunch", sheetDish("e2e-sheet-plov-2200", "Плов", "e2e-balance-2200"), 300],
  ["e2e-light-1200", "lunch", sheetDish("e2e-sheet-plov", "Плов"), 300],
].map(([variant_id, slot, dishes, weight_g]) => ({ variant_id, slot, dish_id: dishes.id, weight_g, dishes }));

/**
 * BALANCE 3500's rows in a "-m6-" / "-m7-" / "-m8-" session (boardPrograms): day 1 the same breakfast, lunch and dinner
 * as the other levels, and day 3 a dish in every meal its count serves, with BALANCE 1800 and 2200 given the same
 * dishes in their five meals (a full day for the program). Grams by the meal's share of the level's calories
 * (menu-board.ts, docs/plans/eight-meals.md), in 5 g steps and inside the meal's limits.
 */
function eightMealRows(meals) {
  const SHARES = {
    5: { breakfast: 25, snack1: 10, lunch: 30, snack2: 12, dinner: 23 },
    6: { breakfast: 20, snack1: 10, lunch: 25, snack2: 12, dinner: 20, snack3: 13 },
    7: { breakfast: 17, breakfast2: 10, snack1: 9, lunch: 23, snack2: 11, dinner: 18, snack3: 12 },
    8: { breakfast: 15, breakfast2: 9, snack1: 8, lunch: 19, snack2: 9, lunch2: 15, dinner: 15, snack3: 10 },
  };
  const LIMITS = { breakfast: [150, 450], lunch: [200, 650], lunch2: [200, 650], dinner: [200, 650] };
  const KCAL = { 1: 150, 2: 120, 3: 150 };
  const grams = (slot, n, kcal = 3500, shares = SHARES[meals]) => {
    const [low, high] = LIMITS[slot] ?? [120, 450];
    return Math.min(high, Math.max(low, Math.round((kcal * shares[slot]) / KCAL[n] / 5) * 5));
  };
  const DISH = { breakfast: 3, breakfast2: 2, snack1: 2, lunch: 2, snack2: 3, lunch2: 1, dinner: 1, snack3: 2 };
  const row = (cycle_day, slot, n, kcal = 3500) => ({
    id: `e2e-board-e2e-balance-${kcal}-${cycle_day}-${slot}`,
    variant_id: `e2e-balance-${kcal}`,
    cycle_day,
    slot,
    dish_id: adminDishId(n),
    weight_g: kcal === 3500 ? grams(slot, n) : grams(slot, n, kcal, SHARES[5]),
  });
  return [
    row(1, "breakfast", 3),
    row(1, "lunch", 2),
    row(1, "dinner", 1),
    ...Object.keys(SHARES[meals]).map((slot) => row(3, slot, DISH[slot])),
    ...[1800, 2200].flatMap((kcal) => Object.keys(SHARES[5]).map((slot) => row(3, slot, DISH[slot], kcal))),
  ];
}

const boardMenus = new Map();
function boardMenu(session) {
  let list = boardMenus.get(session);
  if (!list) {
    list = freshBoardMenu();
    const meals = Number(/-m([678])-/.exec(session)?.[1] ?? 0);
    if (meals) list.push(...eightMealRows(meals));
    boardMenus.set(session, list);
  }
  return list;
}

/** PostgREST "in.(a,b)" filters from the query string (values unquoted, as supabase-js sends plain ids). */
function matchesIn(row, params) {
  for (const [key, value] of params) {
    if (!value.startsWith("in.(") || !(key in row)) continue;
    const values = value.slice(4, -1).split(",").map((v) => v.replace(/^"|"$/g, ""));
    if (!values.includes(String(row[key]))) return false;
  }
  return true;
}

/** GET, POST (upsert) and DELETE of a board session's menu_items. */
async function boardMenuItems(req, url, session, send, rows, list = boardMenu(session), skipList = boardSkipList(session)) {
  const picked = () => list.filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams));
  if (req.method === "POST") {
    const body = await readBody(req);
    // check_menu_dish (0050): a level's recipe copy goes only on its own level; nothing of the request is written.
    const levelOf = new Map(sessionDishes(session).map((d) => [d.id, d.level_variant_id ?? null]));
    if ((Array.isArray(body) ? body : [body]).some((row) => (levelOf.get(row.dish_id) ?? row.variant_id) !== row.variant_id)) {
      return send(400, { code: "23514", details: null, hint: null, message: "dish_wrong_level" });
    }
    for (const row of Array.isArray(body) ? body : [body]) {
      const at = list.findIndex((r) => r.variant_id === row.variant_id && r.cycle_day === row.cycle_day && r.slot === row.slot);
      if (at >= 0) list[at] = { ...list[at], ...row };
      else list.push({ id: `e2e-board-${randomUUID()}`, ...row });
      // menu_items_drop_skip (0046): a dish put in a meal removes the level's skip there.
      for (let i = skipList.length - 1; i >= 0; i--) {
        const skip = skipList[i];
        if (skip.variant_id === row.variant_id && skip.cycle_day === row.cycle_day && skip.slot === row.slot) skipList.splice(i, 1);
      }
    }
    return send(201);
  }
  if (req.method === "DELETE") {
    const gone = new Set(picked().map((row) => row.id));
    for (let i = list.length - 1; i >= 0; i--) if (gone.has(list[i].id)) list.splice(i, 1);
    return send(204);
  }
  return rows(paged(picked(), url.searchParams));
}

/** A board session's menu_skips (migration 0046), fresh (none) per session. */
const boardSkipLists = new Map();
function boardSkipList(session) {
  let list = boardSkipLists.get(session);
  if (!list) {
    list = [];
    boardSkipLists.set(session, list);
  }
  return list;
}

/** GET, POST (insert; a skip already there stays, as on_conflict … ignore-duplicates) and DELETE of a session's menu_skips. */
async function sessionMenuSkips(req, url, send, rows, list, menuList) {
  const picked = () => list.filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams));
  if (req.method === "POST") {
    const body = await readBody(req);
    const all = Array.isArray(body) ? body : [body];
    // A dish wins (menu_skips_check_dish, 0046): no skip where the level has a dish; nothing of the request is written.
    const sameMeal = (a, b) => a.variant_id === b.variant_id && a.cycle_day === b.cycle_day && a.slot === b.slot;
    if (all.some((row) => menuList.some((item) => sameMeal(item, row)))) {
      return send(400, { code: "23514", details: null, hint: null, message: "menu_skip_has_dish" });
    }
    for (const row of all) {
      const there = list.some((r) => r.variant_id === row.variant_id && r.cycle_day === row.cycle_day && r.slot === row.slot);
      if (!there) list.push({ variant_id: row.variant_id, cycle_day: row.cycle_day, slot: row.slot });
    }
    return send(201);
  }
  if (req.method === "DELETE") {
    const gone = new Set(picked());
    for (let i = list.length - 1; i >= 0; i--) if (gone.has(list[i])) list.splice(i, 1);
    return send(204);
  }
  return rows(paged(picked(), url.searchParams));
}

// ---------- calorie levels (e2e/admin-levels.spec.ts, migration 0046) ----------

const isLevelsSession = (session) => isStaffSession(session) && session.includes("-levels-");
const levelId = (n) => `e2e00000-0000-4000-8000-0000000001${n}`;
const LEVEL_BALANCE = "e2e00000-0000-4000-8000-0000000002b1";
const LEVEL_LIGHT = "e2e00000-0000-4000-8000-0000000002b2";

/** A levels session's catalogue, orders and menu, fresh per session. */
function freshLevels() {
  const level = (n, program_id, kcal, meals_per_day, price_per_day, sort) => ({
    id: levelId(n), program_id, kcal, meals_per_day, price_per_day, sort, active: true, archived_at: null,
  });
  const variants = [
    level("01", LEVEL_BALANCE, 1800, 5, 255000, 1),
    level("02", LEVEL_BALANCE, 2200, 5, 285000, 2),
    level("03", LEVEL_LIGHT, 1200, 4, 205000, 1),
    level("04", LEVEL_LIGHT, 1500, 5, 225000, 2),
  ];
  const programs = [
    { ...program, id: LEVEL_BALANCE, variants: [] },
    { ...program, id: LEVEL_LIGHT, slug: "light", name: "LIGHT", tag_color: "#7FA37A", sort: 2, variants: [] },
  ];
  // The board's day 1 (freshBoardMenu), under these ids.
  const ids = { "e2e-balance-1800": levelId("01"), "e2e-balance-2200": levelId("02"), "e2e-light-1200": levelId("03"), "e2e-light-1500": levelId("04") };
  const menu = freshBoardMenu()
    .filter((row) => row.cycle_day === 1 && ids[row.variant_id])
    .map((row) => ({ ...row, id: `e2e-levels-${randomUUID()}`, variant_id: ids[row.variant_id] }));
  // live: new / confirmed / paid / active orders; orders: any.
  const orders = { [levelId("01")]: { live: 1, orders: 1 }, [levelId("04")]: { live: 0, orders: 1 } };
  return { programs, variants, menu, orders, skips: [] };
}

const levelSessions = new Map();
function levelState(session) {
  let state = levelSessions.get(session);
  if (!state) {
    state = freshLevels();
    if (session.includes("-noskips-")) state.skips.push({ variant_id: levelId("02"), cycle_day: 1, slot: "snack1" });
    levelSessions.set(session, state);
  }
  return state;
}

const levelPrograms = (state) =>
  state.programs.map((p) => ({ ...p, variants: state.variants.filter((v) => v.program_id === p.id).map((v) => ({ ...v })) }));

/** The owner's levels_managers switch per session: on for "-lvon-" sessions until the session saves it. */
const levelsManagers = new Map();
const levelsManagersOf = (session) => levelsManagers.get(session) ?? session.includes("-lvon-");

/** The level RPCs of 0046 with the database's rules: the owner, or a manager while the owner's switch is on. */
async function levelsRpc(req, name, session, send) {
  const state = levelState(session);
  const body = name === "program_level_usage" ? {} : await readBody(req);
  const fail = (status, code, message, details = null) => send(status, { code, details, hint: null, message });
  const role = staffRowOf(session).role;
  if (!(role === "owner" || (role === "manager" && levelsManagersOf(session)))) return fail(403, "42501", "not_allowed");
  if (name === "add_program_level" && role !== "owner" && body.p_price !== null && body.p_price !== undefined) return fail(403, "42501", "not_allowed");
  const live = (id) => state.orders[id]?.live ?? 0;
  const orders = (id) => state.orders[id]?.orders ?? 0;
  const resort = (programId) =>
    state.variants
      .filter((v) => v.program_id === programId)
      .sort((a, b) => a.kcal - b.kcal)
      .forEach((v, i) => {
        v.sort = i + 1;
      });
  const valid = (kcal, meals) => Number.isInteger(kcal) && kcal >= 500 && kcal <= 6000 && Number.isInteger(meals) && meals >= 3 && meals <= 8;
  const level = state.variants.find((v) => v.id === body.p_id);
  // A level on the site is the owner's (level_on_site, 0046): a manager may not change, archive or delete it.
  const ownerOnly = (v) => role !== "owner" && v.active && !v.archived_at;
  // private.served_slots (0048): 3 → breakfast, lunch, dinner; then + snack1, snack2, snack3, breakfast2, lunch2.
  const served = (meals) => {
    const added = ["snack1", "snack2", "snack3", "breakfast2", "lunch2"].slice(0, Math.max(0, Math.min(5, meals - 3)));
    return MEAL_ORDER.filter((slot) => ["breakfast", "lunch", "dinner", ...added].includes(slot));
  };

  switch (name) {
    case "program_level_usage":
      return send(200, state.variants.map((v) => ({ variant_id: v.id, live_orders: live(v.id), orders: orders(v.id), cost_days: 0 })));
    case "add_program_level": {
      if (!state.programs.some((p) => p.id === body.p_program_id) || !valid(body.p_kcal, body.p_meals)) return fail(400, "22023", "invalid_level");
      const same = state.variants.find((v) => v.program_id === body.p_program_id && v.kcal === body.p_kcal);
      if (same) return fail(409, "23505", same.archived_at ? "duplicate_kcal_archived" : "duplicate_kcal");
      const id = randomUUID();
      state.variants.push({
        id, program_id: body.p_program_id, kcal: body.p_kcal, meals_per_day: body.p_meals, price_per_day: body.p_price ?? 0, sort: 0, active: false, archived_at: null,
      });
      resort(body.p_program_id);
      return send(200, id);
    }
    case "update_program_level": {
      if (!valid(body.p_kcal, body.p_meals)) return fail(400, "22023", "invalid_level");
      if (!level) return fail(404, "P0002", "not_found");
      if (level.archived_at) return fail(400, "55000", "archived");
      if (level.kcal === body.p_kcal && level.meals_per_day === body.p_meals) return send(200, null);
      if (ownerOnly(level)) return fail(400, "55000", "level_on_site");
      if (live(level.id) > 0) return fail(400, "55000", "live_orders", String(live(level.id)));
      if (level.kcal !== body.p_kcal) {
        const same = state.variants.find((v) => v.program_id === level.program_id && v.kcal === body.p_kcal && v.id !== level.id);
        if (same) return fail(409, "23505", same.archived_at ? "duplicate_kcal_archived" : "duplicate_kcal");
      }
      level.kcal = body.p_kcal;
      level.meals_per_day = body.p_meals;
      // program_variants_prune_skips: the skips the new count no longer serves go.
      for (let i = state.skips.length - 1; i >= 0; i--) {
        const skip = state.skips[i];
        if (skip.variant_id === level.id && !served(level.meals_per_day).includes(skip.slot)) state.skips.splice(i, 1);
      }
      resort(level.program_id);
      return send(200, null);
    }
    case "archive_program_level":
      if (!level) return fail(404, "P0002", "not_found");
      if (!level.archived_at) {
        if (ownerOnly(level)) return fail(400, "55000", "level_on_site");
        if (live(level.id) > 0) return fail(400, "55000", "live_orders", String(live(level.id)));
        level.archived_at = new Date().toISOString();
        level.active = false;
      }
      return send(200, null);
    case "restore_program_level":
      // The answer: menu rows removed for archived dishes (none in this mock).
      if (!level) return fail(404, "P0002", "not_found");
      if (level.archived_at) {
        level.archived_at = null;
        level.active = false;
      }
      return send(200, 0);
    case "delete_program_level":
      if (!level) return fail(404, "P0002", "not_found");
      if (ownerOnly(level)) return fail(400, "55000", "level_on_site");
      if (orders(level.id) > 0) return fail(409, "23503", "has_orders", String(orders(level.id)));
      state.variants.splice(state.variants.indexOf(level), 1);
      for (let i = state.menu.length - 1; i >= 0; i--) if (state.menu[i].variant_id === level.id) state.menu.splice(i, 1);
      for (let i = state.skips.length - 1; i >= 0; i--) if (state.skips[i].variant_id === level.id) state.skips.splice(i, 1);
      resort(level.program_id);
      return send(200, null);
    default:
      return fail(404, "PGRST202", `e2e mock: no ${name}`);
  }
}

/**
 * program_ingredients (0036) for anyone: one row per level of the public menu with its items, the food ingredients on the site of the dishes'
 * tech cards, the most grams per portion over the menu first (a piece line without a piece weight last). Names, icon,
 * category and order only. The public dishes have no cards, so today this is an empty list.
 */
function programIngredientRows() {
  const ingredients = freshIngredients();
  const categories = new Map(ingredientCategories.map((c) => [c.id, c]));
  const grams = new Map(); // "variant|ingredient" → grams (null: cannot be weighed)
  for (const item of menu) {
    const card = TECH_CARDS.get(item.dish_id);
    if (!card || !item.dish?.active) continue;
    for (const [n, quantity, unit] of card.lines) {
      const ing = ingredients.find((i) => i.id === ingredientId(n));
      if (!ing || ing.archived_at || ing.show_on_site === false || !categories.get(ing.category_id)?.is_food) continue;
      const lineGrams = unit === "pcs" ? (ing.piece_weight_g === null ? null : Number(quantity) * ing.piece_weight_g) : Number(quantity);
      const key = `${item.variant_id}|${ing.id}`;
      const add = lineGrams === null ? null : (lineGrams * item.weight_g) / card.batch;
      const before = grams.has(key) ? grams.get(key) : null;
      grams.set(key, add === null ? before : (before ?? 0) + add);
    }
  }
  const rows = [...grams].map(([key, total]) => {
    const [variant_id, id] = key.split("|");
    const ing = ingredients.find((i) => i.id === id);
    const category = categories.get(ing.category_id);
    return {
      variant_id,
      ingredient_id: ing.id,
      name_ru: ing.name_ru,
      name_uz: ing.name_uz,
      name_uzc: "",
      name_en: ing.name_en,
      icon: ing.icon ?? category.icon,
      category_id: category.id,
      category_name_ru: category.name_ru,
      category_name_uz: category.name_uz,
      category_name_uzc: "",
      category_name_en: category.name_en,
      category_sort: category.sort,
      total,
    };
  });
  // One row per level: { variant_id, items } with the items in rank order, as the function answers.
  const levels = new Map();
  for (const row of rows.sort((a, b) => (a.total === null) - (b.total === null) || (b.total ?? 0) - (a.total ?? 0) || a.name_ru.localeCompare(b.name_ru, "ru"))) {
    const items = levels.get(row.variant_id) ?? [];
    const item = { ...row, rank: items.length + 1 };
    delete item.variant_id;
    delete item.total;
    items.push(item);
    levels.set(row.variant_id, items);
  }
  return [...levels].map(([variant_id, items]) => ({ variant_id, items }));
}

/** tech_card_nutrition_preview (0033) over the lines sent. */
async function nutritionPreviewRpc(req, session, send) {
  const body = await readBody(req);
  if (!Array.isArray(body.p_lines)) return send(400, { code: "22023", details: null, hint: null, message: "bad_request" });
  const ingredients = sessionIngredients(session);
  const batch = Number.isInteger(body.p_batch_output_g) && body.p_batch_output_g >= 1 ? body.p_batch_output_g : null;
  const portion = Number.isInteger(body.p_portion_g) && body.p_portion_g >= 1 ? body.p_portion_g : null;
  const rule = nutritionRule(
    batch,
    body.p_lines.map((line) => ({
      ingredient: ingredients.find((i) => i.id === line?.ingredient_id) ?? null,
      qty: Number(line?.quantity),
      unit: line?.unit,
    })),
  );
  const v = rule.per100;
  const part = (value) => (v && portion ? round1((value * portion) / 100) : null);
  return send(200, {
    lines: rule.problems.map((problem) => ({ problem })),
    kcal_100: v?.kcal ?? null,
    protein_100: v?.protein ?? null,
    fat_100: v?.fat ?? null,
    carbs_100: v?.carbs ?? null,
    kcal_portion: v ? part(v.kcal) : null,
    protein_portion: v ? part(v.protein) : null,
    fat_portion: v ? part(v.fat) : null,
    carbs_portion: v ? part(v.carbs) : null,
    state: rule.state,
    complete: rule.state === "ok",
  });
}

/** PATCH (update) and POST (insert) of a staff session's dishes, with the nutrition trigger of 0033. */
async function writeDish(req, url, session, send) {
  const body = await readBody(req);
  const list = sessionDishes(session);
  const keep = (row) => {
    for (const key of ["kcal_100", "protein_100", "fat_100", "carbs_100"]) row[key] = Number(row[key]);
    applyCardNutrition(session, row);
  };
  if (req.method === "PATCH") {
    const picked = list.filter((r) => matches(r, url.searchParams) && matchesIn(r, url.searchParams));
    // A "-cutoff-" session: the database refuses once one of its dishes is on the card beside the omelette.
    if (session.includes("-cutoff-") && list.filter((r) => r.nutrition_from_card).length > 1) {
      return send(500, { code: "57014", details: null, hint: null, message: "e2e: cut off" });
    }
    for (const row of picked) {
      Object.assign(row, body);
      keep(row);
    }
    // .select() after an update: the rows written.
    if ((req.headers.prefer ?? "").includes("return=representation")) return send(200, picked.map(({ id }) => ({ id })));
    return send(204);
  }
  const rows = Array.isArray(body) ? body : [body];
  for (const item of rows) {
    const row = { ...dish(randomUUID(), "", "", 300, 0), archived_at: null, nutrition_from_card: false, ...item };
    keep(row);
    list.push(row);
  }
  return send(201);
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

// ---------- the daily cost record in Finance (0038, docs/plans/cost-history.md slice 3) ----------

/** "YYYY-MM-01" of the month `months` away from the month of "YYYY-MM-DD" (negative is earlier). */
function monthStart(day, months = 0) {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
}
/** The last day of the month that starts on "YYYY-MM-01". */
const monthEnd = (start) => dayBefore(monthStart(start, 1));
const dayAfter = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const dayNum = (day) => Number(day.slice(8, 10));

/**
 * The record the Finance screens read, relative to today (Tashkent) so the suite runs the same on any date
 * (e2e/admin-food-cost.spec.ts works the same months out):
 *  - it began on the 20th of three months ago (earlier days are "before_history"), so that month is recorded only
 *    from the 20th;
 *  - the month before last: BALANCE 1800 only, 8 rations a day at 92 000 each, every day recorded and costed (the one
 *    complete month: it alone has a share of revenue and bought minus used);
 *  - last month: the same, and from the 16th also 2 rations a day of BALANCE 1500, whose menu has no cost (null), so
 *    those days and the month are partial; the 12th was recorded late; the last day is not recorded yet (a missed
 *    run), so the latest stored day is the day before it. The owner can re-record that day (redo_cost_day): it is then
 *    marked redone and costs 16 000 more (as if a price was fixed);
 *  - this month: nothing recorded (today and the days before it are "not_recorded").
 * Revenue is paid on the 25th three months ago (10 000 000) and on the 15th after that (30 000 000 the month before last,
 * 32 000 000 last month); ingredients are bought on the 22nd (3 000 000) and the 10th (9 500 000 and 21 000 000). A session whose id starts with "staff-closed-" has its redo refused as if the month
 * had just been closed.
 */
function costRecord(session) {
  const today = tashkentToday();
  const current = monthStart(today);
  const last = monthStart(today, -1);
  const beforeLast = monthStart(today, -2);
  const threeAgo = monthStart(today, -3);
  const start = `${threeAgo.slice(0, 8)}20`;
  const latest = dayBefore(monthEnd(last));
  const redone = costRedoneBySession.get(session) === true;
  const days = new Map();
  for (let day = start; day <= latest; day = dayAfter(day)) {
    const levels = [{ variant_id: "e2e-balance-1800", program_name: "BALANCE", kcal: 1800, price_per_day: 255000, rations: 8, ration_cost: 92000 }];
    if (day >= last && dayNum(day) >= 16) {
      levels.push({ variant_id: "e2e-balance-1500", program_name: "BALANCE", kcal: 1500, price_per_day: 230000, rations: 2, ration_cost: null });
    }
    if (day === latest && redone) levels[0].ration_cost = 94000;
    const rations = levels.reduce((sum, l) => sum + l.rations, 0);
    const costed = levels.filter((l) => l.ration_cost !== null);
    const rationsCosted = costed.reduce((sum, l) => sum + l.rations, 0);
    days.set(day, {
      day,
      levels,
      rations,
      rations_costed: rationsCosted,
      food_cost: rations > 0 && rationsCosted === 0 ? null : costed.reduce((sum, l) => sum + l.rations * l.ration_cost, 0),
      late: day === `${last.slice(0, 8)}12`,
      redone: day === latest && redone,
    });
  }
  const money = new Map([
    [`${threeAgo.slice(0, 8)}25`, { revenue: 10_000_000 }],
    [`${threeAgo.slice(0, 8)}22`, { purchases: 3_000_000 }],
    [`${beforeLast.slice(0, 8)}15`, { revenue: 30_000_000 }],
    [`${last.slice(0, 8)}15`, { revenue: 32_000_000 }],
    [`${beforeLast.slice(0, 8)}10`, { purchases: 9_500_000 }],
    [`${last.slice(0, 8)}10`, { purchases: 21_000_000 }],
  ]);
  return { today, current, last, beforeLast, threeAgo, start, latest, days, money };
}

/** session id → whether its latest stored day was re-recorded. */
const costRedoneBySession = new Map();

/** The rule of finance_food_cost over the days from..to of a session's record. */
function foodCostPeriod(record, from, to) {
  const list = [];
  for (let day = from; day <= to; day = dayAfter(day)) list.push(day);
  const stored = list.map((day) => record.days.get(day)).filter(Boolean);
  const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
  const recorded = stored.length;
  const rations = sum(stored, "rations");
  const rationsCosted = sum(stored, "rations_costed");
  const foodCost = recorded === 0 ? null : rations === 0 ? 0 : rationsCosted === 0 ? null : sum(stored, "food_cost");
  const partial = rationsCosted < rations;
  let revenue = 0;
  let purchases = 0;
  for (const day of list) {
    revenue += record.money.get(day)?.revenue ?? 0;
    purchases += record.money.get(day)?.purchases ?? 0;
  }
  const levels = new Map();
  for (const row of stored) {
    for (const l of row.levels) {
      const level = levels.get(l.variant_id) ?? { ...l, days: 0, rations: 0, rations_costed: 0, food: null, sales: null };
      level.days += 1;
      level.rations += l.rations;
      level.price_per_day = l.price_per_day;
      if (l.ration_cost !== null) {
        level.rations_costed += l.rations;
        level.food = (level.food ?? 0) + l.rations * l.ration_cost;
        level.sales = (level.sales ?? 0) + l.rations * l.price_per_day;
      }
      levels.set(l.variant_id, level);
    }
  }
  return {
    list,
    stored,
    recorded,
    rations,
    rationsCosted,
    foodCost,
    partial,
    revenue,
    purchases,
    share: foodCost !== null && !partial && revenue > 0 ? round1((foodCost * 100) / revenue) : null,
    levels: [...levels.values()].sort((a, b) => a.kcal - b.kcal),
  };
}

function foodCostRpcBody(session, from, to) {
  const record = costRecord(session);
  const p = foodCostPeriod(record, from, to);
  return {
    from,
    to,
    first_record_day: record.start,
    days: p.list.length,
    future_days: p.list.filter((day) => day > record.today).length,
    recorded_days: p.recorded,
    late_days: p.stored.filter((row) => row.late).length,
    redone_days: p.stored.filter((row) => row.redone).length,
    incomplete_days: p.stored.filter((row) => row.rations_costed < row.rations).length,
    unrecorded: p.list
      .filter((day) => day <= record.today && !record.days.has(day))
      .map((day) => ({ day, before_history: day < record.start, reason: day < record.start ? "before_history" : "not_recorded" })),
    rations: p.rations,
    rations_costed: p.rationsCosted,
    food_cost: p.foodCost,
    partial: p.partial,
    revenue: p.revenue,
    food_cost_share_pct: p.share,
    purchases: p.purchases,
    purchases_minus_food_cost: p.foodCost !== null && !p.partial ? p.purchases - p.foodCost : null,
    levels: p.levels.map((l) => ({
      variant_id: l.variant_id,
      program_name: l.program_name,
      kcal: l.kcal,
      price_per_day: l.price_per_day,
      days: l.days,
      rations: l.rations,
      rations_costed: l.rations_costed,
      partial: l.rations_costed < l.rations,
      food_cost: l.food,
      avg_ration_cost: l.rations_costed > 0 ? Math.round(l.food / l.rations_costed) : null,
      sales_at_price: l.sales,
      margin: l.sales === null ? null : l.sales - l.food,
      margin_pct: l.sales ? round1(((l.sales - l.food) * 100) / l.sales) : null,
    })),
    by_day: p.list.map((day) => {
      const row = record.days.get(day);
      return {
        day,
        recorded: Boolean(row),
        late: row ? row.late : null,
        redone: row ? row.redone : null,
        rations: row ? row.rations : null,
        rations_costed: row ? row.rations_costed : null,
        partial: row ? row.rations_costed < row.rations : null,
        food_cost: row ? row.food_cost : null,
      };
    }),
  };
}

function foodCostYearBody(session, year) {
  const record = costRecord(session);
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const start = `${year}-${String(m).padStart(2, "0")}-01`;
    const end = monthEnd(start);
    const p = foodCostPeriod(record, start, end);
    const upToToday = p.list.filter((day) => day <= record.today);
    months.push({
      month_start: start,
      days: p.list.length,
      recorded_days: p.recorded,
      late_days: p.stored.filter((row) => row.late).length,
      incomplete_days: p.stored.filter((row) => row.rations_costed < row.rations).length,
      unrecorded_days: upToToday.filter((day) => day >= record.start && !record.days.has(day)).length,
      month_closed_days: 0,
      before_history_days: upToToday.filter((day) => day < record.start).length,
      rations: p.rations,
      rations_costed: p.rationsCosted,
      partial: p.partial,
      food_cost: p.foodCost,
      revenue: p.revenue,
      food_cost_share_pct: p.share,
      purchases: p.purchases,
    });
  }
  const whole = foodCostPeriod(record, `${year}-01-01`, `${year}-12-31`);
  return {
    year,
    first_record_day: record.start,
    months,
    totals: {
      recorded_days: whole.recorded,
      rations: whole.rations,
      rations_costed: whole.rationsCosted,
      partial: whole.partial,
      food_cost: whole.foodCost,
      revenue: whole.revenue,
      food_cost_share_pct: whole.share,
      purchases: whole.purchases,
    },
  };
}

/** finance_monthly_cashflow (0013) for the Year screen: the last p_months months, with the record's revenue and purchases. */
function cashflowRows(session, months) {
  const record = costRecord(session);
  const rows = [];
  for (let i = Math.max(1, Math.min(36, Number(months) || 12)) - 1; i >= 0; i--) {
    const start = monthStart(record.today, -i);
    const p = foodCostPeriod(record, start, monthEnd(start));
    rows.push({ month_start: start, revenue: p.revenue, order_count: p.revenue > 0 ? 40 : 0, investor_support: 0, other_income: 0, expenses: p.purchases, salaries: 0 });
  }
  return rows;
}

/** finance_totals (0013): all time, from the same money. */
function financeTotals(session) {
  const record = costRecord(session);
  const p = foodCostPeriod(record, record.threeAgo, record.today);
  return { investor_support: 0, revenue: p.revenue, other_income: 0, expenses: p.purchases, salaries: 0, first_order_day: `${record.threeAgo.slice(0, 8)}25`, first_investment_day: null };
}

/** How much one ration-day of the session's menu needs of an ingredient (in its unit), for the effect on a ration. */
const MENU_QTY = new Map([[ingredientId(1), 0.36], [ingredientId(3), 0.1], [ingredientId(6), 1.8], [ingredientId(7), 1]]);
/** On the menu, but a tech card line's unit does not convert to the purchase unit (the rice's cards are in grams). */
const MENU_UNCONVERTIBLE = new Set([ingredientId(8)]);

/** private.same_price_unit (0039): the same unit, and for a pack the same number of pieces. */
const samePriceUnit = (a, pa, b, pb) => a === b && (a !== "pack" || pa === pb);

/** ingredient_price_moves (0038) over the session's price history: Tashkent days, largest rise first. */
function priceMovesBody(session, from, to) {
  const startAt = Date.parse(`${from}T00:00:00+05:00`);
  const endAt = Date.parse(`${dayAfter(to)}T00:00:00+05:00`);
  const changes = sessionPriceChanges(session)
    .filter((c) => !c.opening && Date.parse(c.changed_at) >= startAt && Date.parse(c.changed_at) < endAt)
    .sort((a, b) => a.changed_at.localeCompare(b.changed_at) || a.id - b.id);
  const per = new Map();
  for (const c of changes) {
    // The price before a change of the unit alone is its new price, per the old unit (0039).
    const before = c.unit_changed && c.old_price === null ? c.new_price : c.old_price;
    const move = per.get(c.ingredient_id) ?? {
      changes: 0,
      price_before: before,
      unit_before: c.old_unit ?? c.unit,
      pieces_per_unit_before: c.old_unit ? c.old_pieces_per_unit : c.pieces_per_unit,
    };
    move.changes += 1;
    move.price_after = c.new_price;
    move.unit_after = c.unit;
    move.pieces_per_unit_after = c.pieces_per_unit;
    move.last_changed_at = c.changed_at;
    move.last_changed_by_name = c.changed_by_name;
    per.set(c.ingredient_id, move);
  }
  const ingredients = sessionIngredients(session);
  const moves = [...per].map(([id, move]) => {
    const ing = ingredients.find((i) => i.id === id);
    const known = move.price_before !== null && move.price_after !== null;
    const unitChanged =
      known && !samePriceUnit(move.unit_before, move.pieces_per_unit_before, move.unit_after, move.pieces_per_unit_after);
    const unitSince = !samePriceUnit(move.unit_after, move.pieces_per_unit_after, ing.unit, ing.pieces_per_unit);
    const change = known && !unitChanged ? move.price_after - move.price_before : null;
    const unconvertible = MENU_UNCONVERTIBLE.has(id);
    const onMenu = MENU_QTY.has(id) || unconvertible;
    // The gross quantity (0058): MENU_QTY is net.
    const net = MENU_QTY.get(id) ?? null;
    const qty = unconvertible || net === null ? null : (net * 100) / (100 - ing.loss_pct);
    return {
      ingredient_id: id,
      name_ru: ing.name_ru,
      name_uz: ing.name_uz,
      name_uzc: "",
      category_id: ing.category_id,
      unit: ing.unit,
      archived: ing.archived_at !== null,
      changes: move.changes,
      price_before: move.price_before,
      unit_before: move.unit_before,
      pieces_per_unit_before: move.pieces_per_unit_before,
      price_after: move.price_after,
      unit_after: move.unit_after,
      pieces_per_unit_after: move.pieces_per_unit_after,
      unit_changed: unitChanged,
      change,
      change_pct: change === null ? null : round1((change * 100) / move.price_before),
      last_changed_at: move.last_changed_at,
      last_changed_by_name: move.last_changed_by_name,
      on_menu: onMenu,
      ration_effect: change !== null && !unitSince && qty !== null ? Math.round(change * qty) : null,
      // The first that holds: a missing price, a unit change (in the period or since), a line that does not convert.
      effect_unknown_reason: !onMenu
        ? null
        : !known
          ? "no_price"
          : unitChanged || unitSince
            ? "unit_changed"
            : unconvertible
              ? "unconvertible"
              : null,
    };
  });
  const pctOf = (m) => (m.change === null ? -Infinity : (m.change * 100) / m.price_before);
  moves.sort((a, b) => pctOf(b) - pctOf(a) || (b.change ?? -Infinity) - (a.change ?? -Infinity) || b.last_changed_at.localeCompare(a.last_changed_at));
  return { from, to, moves };
}

/** redo_cost_day (0038): the latest stored day again, refused for a "staff-closed-" session (a closed month). */
function redoCostDayRpc(session, send) {
  const record = costRecord(session);
  if (session.startsWith("staff-closed-")) {
    return send(400, { code: "55000", details: monthEnd(record.last), hint: null, message: "month_closed" });
  }
  const before = record.days.get(record.latest);
  if (!before) return send(404, { code: "P0002", details: null, hint: null, message: "not_found" });
  costRedoneBySession.set(session, true);
  const after = costRecord(session).days.get(record.latest);
  return send(200, {
    day: record.latest,
    food_cost: after.food_cost,
    previous_food_cost: before.food_cost,
    rations: after.rations,
    rations_costed: after.rations_costed,
    late: false,
  });
}

/** GET /rest/v1/cost_days: the latest stored day (the screens read only that one). */
function latestCostDayRows(session) {
  const record = costRecord(session);
  const row = record.days.get(record.latest);
  if (!row) return [];
  return [{ day: row.day, food_cost: row.food_cost, rations: row.rations, rations_costed: row.rations_costed, redone_at: row.redone ? new Date().toISOString() : null }];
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
        // The language switch saves the person's own locale (setAdminLocale): kept for the session, read back above.
        if (req.method === "PATCH") {
          if (!signedIn || !isStaffSession(sessionOf(token))) return send(204);
          return readBody(req).then((body) => {
            if (["uz", "ru", "en"].includes(body.locale)) staffLocales.set(sessionOf(token), body.locale);
            send(204);
          });
        }
        return rows(signedIn && isStaffSession(sessionOf(token)) ? [staffRowOf(sessionOf(token))] : []);
      case "/rest/v1/rpc/staff_mark_order_paid":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return markOrderPaidRpc(req, sessionOf(token), send);
      case "/rest/v1/orders": {
        if (req.method === "PATCH" && signedIn && sessionOf(token).includes(LATE_SESSION)) {
          return patchOrders(req, sessionOf(token), url.searchParams, send);
        }
        // An "-orders-" session's orders (staffOrders above), with eq. and neq. filters, the newest first, paged by
        // offset and limit, and the exact count in Content-Range (head: true reads it alone). Every other session: none.
        const list = (signedIn ? staffOrders(sessionOf(token)) : [])
          .filter((row) => matches(row, url.searchParams) && matchesNeq(row, url.searchParams))
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        const page = paged(list, url.searchParams);
        res.setHeader("content-range", `${page.length ? `0-${page.length - 1}` : "*"}/${list.length}`);
        return rows(page);
      }
      case "/rest/v1/staff_requests":
        // A "staff-requests-" session has two people waiting for access: the exact count PostgREST sends for a
        // head: true read (the pill on the Settings row and on the Team tab; e2e/admin-layout.spec.ts). No rows.
        if (signedIn && sessionOf(token).startsWith("staff-requests-")) res.setHeader("content-range", "*/2");
        return rows([]);
      case "/rest/v1/ingredient_categories":
        return rows(signedIn && isStaffSession(sessionOf(token)) ? ingredientCategories : []);
      case "/rest/v1/ingredients": {
        if (!signedIn || !isStaffSession(sessionOf(token))) return rows([]);
        // The ingredient form's save: kept for the session, the changed rows answered as PostgREST does with a select.
        if (req.method === "PATCH") {
          return readBody(req).then((body) => {
            const changed = sessionIngredients(sessionOf(token)).filter((row) => matches(row, url.searchParams));
            for (const row of changed) Object.assign(row, body);
            send(200, changed);
          });
        }
        const list = sessionIngredients(sessionOf(token))
          .filter((row) => matches(row, url.searchParams))
          .sort((a, b) => a.name_ru.localeCompare(b.name_ru, "ru") || a.id.localeCompare(b.id));
        return rows(paged(list, url.searchParams));
      }
      case "/rest/v1/ingredient_price_changes": {
        if (!signedIn || !isStaffSession(sessionOf(token))) return rows([]);
        const list = sessionPriceChanges(sessionOf(token))
          .filter((row) => matches(row, url.searchParams))
          .sort((a, b) => b.changed_at.localeCompare(a.changed_at) || b.id - a.id);
        const page = paged(list, url.searchParams);
        // select(..., { count: "exact" }): the total in Content-Range, as PostgREST sends it.
        res.setHeader("content-range", `${page.length ? `0-${page.length - 1}` : "*"}/${list.length}`);
        return rows(page);
      }
      case "/rest/v1/rpc/ingredient_price_last_changed":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return send(200, lastChangedRows(sessionOf(token)));
      case "/rest/v1/rpc/ingredient_usage":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return usageRpc(req, send);
      case "/rest/v1/rpc/record_cost_days":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return send(200, { recorded: [], through: null, more: false, skipped_closed: null });
      case "/rest/v1/rpc/finance_food_cost":
      case "/rest/v1/rpc/finance_food_cost_year":
      case "/rest/v1/rpc/ingredient_price_moves":
      case "/rest/v1/rpc/finance_monthly_cashflow":
      case "/rest/v1/rpc/finance_totals":
      case "/rest/v1/rpc/redo_cost_day": {
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_owner" });
        const session = sessionOf(token);
        const name = url.pathname.slice("/rest/v1/rpc/".length);
        if (name === "redo_cost_day") return redoCostDayRpc(session, send);
        if (name === "finance_totals") return send(200, financeTotals(session));
        return readBody(req).then((body) => {
          if (name === "finance_food_cost") return send(200, foodCostRpcBody(session, body.p_from, body.p_to));
          if (name === "finance_food_cost_year") return send(200, foodCostYearBody(session, Number(body.p_year)));
          if (name === "finance_monthly_cashflow") return send(200, cashflowRows(session, body.p_months));
          return send(200, priceMovesBody(session, body.p_from, body.p_to));
        });
      }
      case "/rest/v1/cost_days":
        return rows(signedIn && isStaffSession(sessionOf(token)) ? latestCostDayRows(sessionOf(token)) : []);
      case "/rest/v1/rpc/ingredient_prices_save":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return pricesRpc(req, sessionOf(token), send);
      case "/rest/v1/settings":
        // The owner's levels_managers switch (calorie levels, slice 2) is kept per staff session.
        if (signedIn && isStaffSession(sessionOf(token))) {
          if (req.method === "POST") {
            return readBody(req).then((body) => {
              for (const item of Array.isArray(body) ? body : [body]) {
                if (item?.key === "levels_managers") levelsManagers.set(sessionOf(token), item.value === true);
              }
              send(201);
            });
          }
          const own = [
            ...SETTINGS,
            { key: "levels_managers", value: levelsManagersOf(sessionOf(token)) },
            ...cycleRows(menuCycles.get(sessionOf(token))),
          ];
          return rows(own.filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams)));
        }
        return rows([...SETTINGS, ...cycleRows(publicCycle)].filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams)));
      case "/rest/v1/rpc/set_menu_cycle":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return setMenuCycleRpc(req, sessionOf(token), send);
      case "/rest/v1/promotions": {
        // As the table's RLS: the public reads the automatic ones switched on; staff read every row.
        const staff = signedIn && isStaffSession(sessionOf(token));
        const visible = promotionRows().filter((row) => staff || (row.active && row.code === null));
        return rows(visible.filter((row) => matches(row, url.searchParams)));
      }
      case "/rest/v1/programs":
        if (signedIn && isLevelsSession(sessionOf(token))) {
          return rows(levelPrograms(levelState(sessionOf(token))).filter((row) => matches(row, url.searchParams)));
        }
        if (signedIn && isBoardSession(sessionOf(token))) return rows(boardPrograms(sessionOf(token)));
        return rows([program]);
      case "/rest/v1/program_variants":
        if (signedIn && isLevelsSession(sessionOf(token))) {
          return rows(levelState(sessionOf(token)).variants.filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams)));
        }
        if (signedIn && isNutritionCheckSession(sessionOf(token))) {
          return rows(CHECK_LEVELS.filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams)));
        }
        // Board sessions only; every other read falls through to the empty answer, as before.
        if (!signedIn || !isBoardSession(sessionOf(token))) return rows([]);
        return rows(
          boardPrograms(sessionOf(token))
            .flatMap((p) => p.variants)
            .filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams)),
        );
      case "/rest/v1/rpc/program_level_usage":
      case "/rest/v1/rpc/add_program_level":
      case "/rest/v1/rpc/update_program_level":
      case "/rest/v1/rpc/archive_program_level":
      case "/rest/v1/rpc/restore_program_level":
      case "/rest/v1/rpc/delete_program_level":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        // Other staff sessions: no orders on any level, and no writes.
        if (!isLevelsSession(sessionOf(token))) return send(200, url.pathname.endsWith("/program_level_usage") ? [] : null);
        return levelsRpc(req, url.pathname.slice("/rest/v1/rpc/".length), sessionOf(token), send);
      case "/rest/v1/durations":
        return rows(signedIn && isStaffSession(sessionOf(token)) ? durationsOf(sessionOf(token)) : durations);
      case "/rest/v1/rpc/save_length_discounts":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return saveLengthDiscountsRpc(req, sessionOf(token), send);
      case "/rest/v1/menu_items":
        if (signedIn && isLevelsSession(sessionOf(token))) {
          const state = levelState(sessionOf(token));
          return boardMenuItems(req, url, sessionOf(token), send, rows, state.menu, state.skips);
        }
        if (signedIn && isSheetSession(sessionOf(token))) return rows(SHEET_MENU);
        if (signedIn && isBoardSession(sessionOf(token))) return boardMenuItems(req, url, sessionOf(token), send, rows);
        if (signedIn && isStaffSession(sessionOf(token))) return rows(STAFF_MENU.filter((row) => matches(row, url.searchParams)));
        return rows(menu.filter((row) => matches(row, url.searchParams)));
      case "/rest/v1/rpc/kitchen_orders_v2":
        // The production sheet's orders; none for every other session (null, as an unknown function answers here).
        return send(200, signedIn && isSheetSession(sessionOf(token)) ? SHEET_ORDERS : null);
      case "/rest/v1/menu_skips":
        // Kept per session for levels and board sessions; none for everyone else (the public menu skips nothing).
        if (signedIn && isLevelsSession(sessionOf(token))) {
          if (req.method === "POST" && sessionOf(token).includes("-noskips-")) {
            return readBody(req).then(() => send(500, { code: "XX000", details: null, hint: null, message: "e2e: no skips" }));
          }
          return sessionMenuSkips(req, url, send, rows, levelState(sessionOf(token)).skips, levelState(sessionOf(token)).menu);
        }
        if (signedIn && isBoardSession(sessionOf(token))) {
          return sessionMenuSkips(req, url, send, rows, boardSkipList(sessionOf(token)), boardMenu(sessionOf(token)));
        }
        if (req.method === "POST") return send(201);
        if (req.method === "DELETE") return send(204);
        return rows([]);
      case "/rest/v1/dishes": {
        if (!signedIn || !isStaffSession(sessionOf(token))) return rows(SLOT_DISHES.map(([, d]) => d));
        if (req.method === "PATCH" || req.method === "POST") return writeDish(req, url, sessionOf(token), send);
        return rows(sessionDishes(sessionOf(token)).filter((row) => matches(row, url.searchParams) && matchesIn(row, url.searchParams)));
      }
      case "/rest/v1/rpc/ration_costs":
        // The owner's live ration cost (migration 0023), one level: 28 of the 30 days costed, one day's menu not full
        // and one with a dish of unknown cost. Programs and prices and Finance read it (e2e/admin-forms.spec.ts).
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(200, null);
        return send(200, {
          levels: program.variants.map((variant) => ({
            variant_id: variant.id,
            program_name: program.name,
            kcal: variant.kcal,
            price_per_day: variant.price_per_day,
            meals_per_day: variant.meals_per_day,
            active: variant.active,
            days_with_menu: 29,
            days_complete: 28,
            days_not_full: 1,
            days_no_cost: 1,
            avg_cost: 96400,
            avg_margin: variant.price_per_day - 96400,
            avg_margin_pct: Math.round(((variant.price_per_day - 96400) * 1000) / variant.price_per_day) / 10,
            days: [],
          })),
        });
      case "/rest/v1/rpc/program_ingredients":
        return send(200, programIngredientRows());
      case "/rest/v1/rpc/dish_compositions":
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        return readBody(req).then((body) => send(200, compositionRows(sessionOf(token), body.p_dish_ids)));
      case "/rest/v1/rpc/tech_card_recipes":
      case "/rest/v1/rpc/tech_card_overview":
      case "/rest/v1/rpc/dish_nutrition":
      case "/rest/v1/rpc/tech_card_nutrition_preview": {
        if (!signedIn || !isStaffSession(sessionOf(token))) return send(403, { code: "42501", details: null, hint: null, message: "not_allowed" });
        const session = sessionOf(token);
        const name = url.pathname.slice("/rest/v1/rpc/".length);
        if (name === "tech_card_nutrition_preview") return nutritionPreviewRpc(req, session, send);
        if (name === "dish_nutrition") {
          // A "staff-nonut-" session cannot read the cards' nutrition (the dish form's "could not be read" state).
          if (session.startsWith("staff-nonut-")) return send(500, { code: "XX000", details: null, hint: null, message: "e2e: no nutrition" });
          return send(200, dishNutritionRows(session));
        }
        if (name === "tech_card_overview") {
          return send(
            200,
            [...TECH_CARDS].map(([id, card]) => ({ dish_id: id, state: "ready", lines: card.lines.length, batch_output_g: card.batch, updated_at: "2026-11-24T10:00:00Z" })),
          );
        }
        return readBody(req).then((body) => send(200, recipesRows(session, body.p_dish_ids)));
      }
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
