import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_ANCHOR } from "@/lib/data/demo";
import { toDurations, type Dish, type Duration, type MenuCycle, type MenuItem, type Program, type Variant } from "@/lib/data/types";
import { CYCLE_KEYS, menuCycleOf } from "./menu-cycle";
import { parseLocation } from "@/lib/order/location";
import {
  ORDER_EVENT_KINDS,
  REQUEST_STATUS,
  type Order,
  type OrderEvent,
  type OrderRow,
  type OrderStatus,
  type RequestRow,
} from "./orders";
import { PAUSE_MAX_DAYS_KEY, parsePauseMax, type OrderPause } from "./pauses";

/** A calorie level as the back office reads it: archived_at (migration 0046) is set for an archived level. */
export type AdminVariant = Variant & { archived_at?: string | null };
export type AdminProgram = Omit<Program, "variants"> & { variants: AdminVariant[] };

/**
 * Programs with their calorie levels, hidden ones included. Archived levels (docs/plans/calorie-levels.md) are left out
 * unless `archived` is true (the Programs page, which lists them under "Archive"): the menu board, the 30 days, the ration
 * print, the kitchen sheet, the overview and the order form never show them.
 */
export async function listPrograms(supabase: SupabaseClient, { archived = false }: { archived?: boolean } = {}): Promise<AdminProgram[]> {
  const { data, error } = await supabase
    .from("programs")
    .select("*, variants:program_variants(*)")
    .order("sort");
  if (error) throw new Error(error.message);
  return (data as AdminProgram[]).map((p) => ({
    ...p,
    variants: p.variants.filter((v) => archived || !v.archived_at).sort((a, b) => a.sort - b.sort || a.kcal - b.kcal),
  }));
}

export async function listDishes(supabase: SupabaseClient): Promise<Dish[]> {
  const { data, error } = await supabase.from("dishes").select("*").order("name_ru");
  if (error) throw new Error(error.message);
  return data as Dish[];
}

export async function listDurations(supabase: SupabaseClient): Promise<Duration[]> {
  const { data, error } = await supabase.from("durations").select("*").order("days");
  if (error) throw new Error(error.message);
  return toDurations(data);
}

/** Every menu entry of one calorie level (at most 150 rows). */
export async function listMenu(supabase: SupabaseClient, variantId: string): Promise<MenuItem[]> {
  const { data, error } = await supabase.from("menu_items").select("*").eq("variant_id", variantId);
  if (error) throw new Error(error.message);
  return data as MenuItem[];
}

/**
 * The menu cycle (settings cycle_anchor and cycle_days, migration 0049), in one read; a missing or broken value is the
 * database's own fallback (2026-12-01, 30 days). Throws when the read fails.
 */
export async function readMenuCycle(supabase: SupabaseClient): Promise<MenuCycle> {
  const { data, error } = await supabase.from("settings").select("key, value").in("key", [CYCLE_KEYS.anchor, CYCLE_KEYS.days]);
  if (error) throw new Error(error.message);
  return menuCycleOf((data ?? []) as { key: string; value: unknown }[], DEMO_ANCHOR);
}

/** A menu entry without its row id: what the menu day board reads of the whole menu. */
export type MenuCell = Omit<MenuItem, "id">;

const MENU_PAGE = 1000;

/**
 * The whole menu of every calorie level (870 rows on 13 December 2026), five small columns, days past the cycle's
 * length included (kept from a longer cycle: callers keep the days 1..length they show). Read in pages of
 * 1000, the most PostgREST answers at once, so a larger menu is never cut short.
 */
export async function listWholeMenu(supabase: SupabaseClient): Promise<MenuCell[]> {
  const all: MenuCell[] = [];
  for (let from = 0; ; from += MENU_PAGE) {
    const { data, error } = await supabase
      .from("menu_items")
      .select("variant_id, cycle_day, slot, dish_id, weight_g")
      .order("variant_id")
      .order("cycle_day")
      .order("slot")
      .range(from, from + MENU_PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as MenuCell[];
    all.push(...page);
    if (page.length < MENU_PAGE) return all;
  }
}

/** A menu_skips row (migration 0046): a meal a calorie level's count serves but that it does not get on one cycle day. */
export type MenuSkip = { variant_id: string; cycle_day: number; slot: MenuItem["slot"] };

/** Every skip of every calorie level, in pages like listWholeMenu (at most one per level, day and meal). */
export async function listMenuSkips(supabase: SupabaseClient): Promise<MenuSkip[]> {
  const all: MenuSkip[] = [];
  for (let from = 0; ; from += MENU_PAGE) {
    const { data, error } = await supabase
      .from("menu_skips")
      .select("variant_id, cycle_day, slot")
      .order("variant_id")
      .order("cycle_day")
      .order("slot")
      .range(from, from + MENU_PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as MenuSkip[];
    all.push(...page);
    if (page.length < MENU_PAGE) return all;
  }
}

/** How many menu entries each calorie level has on the days of a cycle of `cycleDays` days, for the progress overview. */
export async function menuCounts(supabase: SupabaseClient, cycleDays: number): Promise<Map<string, { items: number; days: number }>> {
  // Read in pages like listWholeMenu: PostgREST answers at most 1000 rows at once and the menu passes that.
  const rows: { variant_id: string; cycle_day: number }[] = [];
  for (let from = 0; ; from += MENU_PAGE) {
    const { data, error } = await supabase
      .from("menu_items")
      .select("variant_id, cycle_day")
      .lte("cycle_day", cycleDays)
      .order("variant_id")
      .order("cycle_day")
      .order("slot")
      .range(from, from + MENU_PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as { variant_id: string; cycle_day: number }[];
    rows.push(...page);
    if (page.length < MENU_PAGE) break;
  }
  const result = new Map<string, { items: number; days: Set<number> }>();
  for (const row of rows) {
    const entry = result.get(row.variant_id) ?? { items: 0, days: new Set<number>() };
    entry.items += 1;
    entry.days.add(row.cycle_day);
    result.set(row.variant_id, entry);
  }
  return new Map([...result].map(([id, v]) => [id, { items: v.items, days: v.days.size }]));
}

// ---------- orders (owners and managers; RLS returns nothing to other roles) ----------

export const ORDERS_PAGE_SIZE = 50;

const ORDER_LIST_COLUMNS =
  "id, number, status, program_name, kcal, days, weekdays_only, start_date, total, customer_name, phone, payment_method, created_by, created_at";

/**
 * One page of orders, newest first, of one status or (null) of every status but a request's, matching a search.
 * Requests (status "new") are listed by listRequests on their own page, never in the orders' "All".
 * `search` is an or() filter from orderSearchFilter() (lib/admin/order-search.ts), never raw input.
 * No count here: the caller pages with orderCounts() (given the same search), and a range past the end simply
 * returns no rows (with count: "exact" PostgREST would answer 416 / PGRST103 instead).
 */
export async function listOrders(
  supabase: SupabaseClient,
  status: OrderStatus | null,
  page: number,
  search: string | null = null,
): Promise<OrderRow[]> {
  return readOrderPage<OrderRow>(supabase, ORDER_LIST_COLUMNS, status, page, search);
}

/** What the requests list shows beside an order row's columns: where the customer came from (utm_source or ref). */
const REQUEST_LIST_COLUMNS = `${ORDER_LIST_COLUMNS}, source`;

/** One page of requests (status "new"), newest first, matching a search; paged with orderCounts() as listOrders. */
export async function listRequests(
  supabase: SupabaseClient,
  page: number,
  search: string | null = null,
): Promise<RequestRow[]> {
  return readOrderPage<RequestRow>(supabase, REQUEST_LIST_COLUMNS, REQUEST_STATUS, page, search);
}

async function readOrderPage<Row>(
  supabase: SupabaseClient,
  columns: string,
  status: OrderStatus | null,
  page: number,
  search: string | null,
): Promise<Row[]> {
  const from = (page - 1) * ORDERS_PAGE_SIZE;
  let query = supabase
    .from("orders")
    .select(columns)
    .order("created_at", { ascending: false })
    .range(from, from + ORDERS_PAGE_SIZE - 1);
  query = status ? query.eq("status", status) : query.neq("status", REQUEST_STATUS);
  if (search) query = query.or(search);
  const { data, error } = await query;
  if (error) {
    if (error.code === "PGRST103") return [];
    throw new Error(error.message);
  }
  return (data ?? []) as unknown as Row[];
}

/**
 * How many orders are in each of `statuses` (head-only count queries, no rows transferred). With `search` (an
 * orderSearchFilter() result) the counts are of the matching orders, so the tabs agree with the list.
 */
export async function orderCounts<S extends OrderStatus>(
  supabase: SupabaseClient,
  search: string | null,
  statuses: readonly S[],
): Promise<Record<S, number>> {
  const results = await Promise.all(
    statuses.map((status) => {
      const query = supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", status);
      return search ? query.or(search) : query;
    }),
  );
  const counts = {} as Record<S, number>;
  statuses.forEach((status, i) => {
    const { error, count } = results[i];
    if (error) throw new Error(error.message);
    counts[status] = count ?? 0;
  });
  return counts;
}

/** Requests waiting for a call (status "new"): the count on the sidebar's Requests row and in the live updates. */
export async function newOrderCount(supabase: SupabaseClient): Promise<number> {
  const { error, count } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("status", REQUEST_STATUS);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Everything except ip_hash, which is only for rate limiting. */
const ORDER_DETAIL_COLUMNS =
  "id, number, status, variant_id, program_name, kcal, days, weekdays_only, start_date, price_per_day, total, customer_name, phone, address, delivery_window, comment, exclusions, locale, source, staff_note, payment_method, cancel_reason, created_by, user_id, consent_at, created_at, updated_at";

/** The map point the customer shared (migration 0032). */
const ORDER_LOCATION_COLUMNS = "delivery_lat, delivery_lng";

export async function getOrder(supabase: SupabaseClient, id: string): Promise<Order | null> {
  const read = (columns: string) => supabase.from("orders").select(columns).eq("id", id).maybeSingle();
  let { data, error } = await read(`${ORDER_DETAIL_COLUMNS}, ${ORDER_LOCATION_COLUMNS}`);
  // Before migration 0032 is applied the two columns do not exist (42703): read the order without them. Remove once
  // 0032 is in production.
  if (error?.code === "42703") ({ data, error } = await read(ORDER_DETAIL_COLUMNS));
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as unknown as Omit<Order, "delivery_lat" | "delivery_lng"> & {
    delivery_lat?: unknown;
    delivery_lng?: unknown;
  };
  const location = parseLocation(row.delivery_lat, row.delivery_lng);
  return { ...row, delivery_lat: location?.lat ?? null, delivery_lng: location?.lng ?? null };
}

/** How many history rows the order page shows (newest first); an order collects a handful, so this is a guard. */
export const ORDER_EVENTS_LIMIT = 200;

/**
 * An order's history (public.order_events, migration 0018), newest first. Owners and managers only (RLS). Rows of an
 * unknown kind (a later migration) are left out rather than shown wrong.
 */
export async function listOrderEvents(supabase: SupabaseClient, orderId: string): Promise<OrderEvent[]> {
  const { data, error } = await supabase
    .from("order_events")
    .select("id, at, actor, actor_name, kind, from_status, to_status, detail")
    .eq("order_id", orderId)
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(ORDER_EVENTS_LIMIT);
  if (error) throw new Error(error.message);
  return ((data ?? []) as OrderEvent[]).filter((event) =>
    (ORDER_EVENT_KINDS as readonly string[]).includes(event.kind),
  );
}

// ---------- pauses (public.order_pauses, migration 0028) ----------

/** An order's pauses, active and cancelled, by first day. Owners and managers only (RLS). */
export async function listOrderPauses(supabase: SupabaseClient, orderId: string): Promise<OrderPause[]> {
  const { data, error } = await supabase
    .from("order_pauses")
    .select("id, from_date, to_date, source, created_at, cancelled_at")
    .eq("order_id", orderId)
    .order("from_date", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as OrderPause[];
}

/** The cap of paused delivery days per order: settings key pause_max_days, else the default (private.pause_max_days). */
export async function getPauseMaxDays(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.from("settings").select("value").eq("key", PAUSE_MAX_DAYS_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  return parsePauseMax((data as { value?: unknown } | null)?.value);
}
