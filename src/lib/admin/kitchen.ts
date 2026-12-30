import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeTags } from "@/lib/allergens";
import { isFirm, sheetVariants, type KitchenOrder, type SheetDish, type SheetMenuItem, type SheetVariant } from "./kitchen-sheet";
import { cycleDayOn } from "./menu-cycle";
import { listPrograms, readMenuCycle } from "./queries";
import { addDays, tashkentDay } from "./stats";

/*
 * The kitchen's production sheet (docs/plans/kitchen-day-sheet.md, slice 1): what to cook on a date, from the orders
 * that deliver that day, the 30-day menu and the cycle anchor. Which orders deliver on a date is decided once, in
 * SQL (public.kitchen_orders, migration 0009); this file reads it, and ./kitchen-sheet.ts (pure, re-exported here)
 * aggregates it.
 *
 * Orders reach the kitchen without any personal data: number, calorie level, status, day index, length, exclusions and
 * the allergens ticked at order (exclusion_tags, migration 0031, read through public.kitchen_orders_v2).
 */
export * from "./kitchen-sheet";

// ---------- dates ----------

/** The sheet opens on tomorrow; these bound the date field (the order form takes starts up to 60 days ahead). */
export const SHEET_DAYS_BACK = 30;
export const SHEET_DAYS_AHEAD = 60;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day written as "YYYY-MM-DD" (not 2026-02-30). */
export function isIsoDay(value: string): boolean {
  return ISO_DAY.test(value) && addDays(value, 0) === value;
}

export type SheetDate = {
  /** The day the sheet shows. */
  day: string;
  today: string;
  tomorrow: string;
  /** The allowed range, inclusive. */
  min: string;
  max: string;
  /** The neighbouring days, or null at the edge of the range. */
  prev: string | null;
  next: string | null;
};

/** The day of `?date=`: tomorrow (Tashkent) unless a valid day inside the range is asked for. */
export function sheetDate(param: string | undefined, now: Date): SheetDate {
  const today = tashkentDay(now)!;
  const tomorrow = addDays(today, 1);
  const min = addDays(today, -SHEET_DAYS_BACK);
  const max = addDays(today, SHEET_DAYS_AHEAD);
  // "YYYY-MM-DD" strings compare in calendar order.
  const day = param && isIsoDay(param) && param >= min && param <= max ? param : tomorrow;
  return {
    day,
    today,
    tomorrow,
    min,
    max,
    prev: day > min ? addDays(day, -1) : null,
    next: day < max ? addDays(day, 1) : null,
  };
}

// ---------- loader ----------

export type ProductionDay = {
  /** Null when the read failed (each part fails on its own). */
  orders: KitchenOrder[] | null;
  /** Null when the cycle anchor could not be read. */
  cycleDay: number | null;
  /** That day's menu for every level; null when it (or the anchor before it) could not be read. */
  menu: SheetMenuItem[] | null;
  /** Dishes on that day's menu; null when the read failed. */
  dishes: SheetDish[] | null;
  /** Null when the catalogue could not be read. */
  variants: SheetVariant[] | null;
};

function logFailure(what: string, error: unknown) {
  console.error(`kitchen: ${what} failed`, error instanceof Error ? error.message : error);
}

async function readOrders(supabase: SupabaseClient, day: string): Promise<KitchenOrder[] | null> {
  try {
    let { data, error } = await supabase.rpc("kitchen_orders_v2", { p_date: day });
    // Before migration 0031 is applied there is only kitchen_orders (PostgREST: no such function): the same rows
    // without the tags. Remove once 0031 is in production.
    if (error?.code === "PGRST202") ({ data, error } = await supabase.rpc("kitchen_orders", { p_date: day }));
    if (error) throw new Error(error.message);
    return ((data ?? []) as (Omit<KitchenOrder, "exclusion_tags"> & { exclusion_tags?: unknown })[]).map((row) => ({
      ...row,
      number: Number(row.number),
      exclusions: row.exclusions ?? "",
      exclusion_tags: normalizeTags(Array.isArray(row.exclusion_tags) ? row.exclusion_tags : []),
    }));
  } catch (error) {
    logFailure("orders read", error);
    return null;
  }
}

/** The menu cycle (anchor and length), with the public site's fallbacks, so the kitchen cooks the menu customers see. */
async function readCycle(supabase: SupabaseClient) {
  try {
    return await readMenuCycle(supabase);
  } catch (error) {
    logFailure("menu cycle read", error);
    return null;
  }
}

async function readMenuDay(
  supabase: SupabaseClient,
  cycleDay: number,
): Promise<{ menu: SheetMenuItem[] | null; dishes: SheetDish[] | null }> {
  // The day's dishes come embedded in the same request (menu_items.dish_id references dishes), so the sheet needs one
  // round trip here, not two. A dish row the session cannot read comes back as null: the sheet then shows the dish as
  // missing, as it did when the second read left it out.
  type Row = SheetMenuItem & { dishes: SheetDish | SheetDish[] | null };
  let rows: Row[];
  try {
    const { data, error } = await supabase
      .from("menu_items")
      .select("variant_id, slot, dish_id, weight_g, dishes(id, name_uz, name_ru, name_en, active, verified, base_dish_id, level_variant_id)")
      .eq("cycle_day", cycleDay);
    if (error) throw new Error(error.message);
    rows = (data ?? []) as unknown as Row[];
  } catch (error) {
    logFailure("menu read", error);
    return { menu: null, dishes: null };
  }

  const menu: SheetMenuItem[] = rows.map(({ variant_id, slot, dish_id, weight_g }) => ({ variant_id, slot, dish_id, weight_g }));
  const dishes = new Map<string, SheetDish>();
  for (const row of rows) {
    const dish = Array.isArray(row.dishes) ? row.dishes[0] : row.dishes;
    if (dish) dishes.set(dish.id, dish);
  }
  return { menu, dishes: [...dishes.values()] };
}

async function readVariants(supabase: SupabaseClient): Promise<SheetVariant[] | null> {
  try {
    return sheetVariants(await listPrograms(supabase));
  } catch (error) {
    logFailure("catalogue read", error);
    return null;
  }
}

/**
 * Everything the production sheet of one day needs, read through the signed-in staff member's session: the orders
 * through public.kitchen_orders (staff only, no personal data), the menu and the catalogue from the staff-readable
 * tables. Never throws; a failed part is null.
 */
export async function loadProductionDay(supabase: SupabaseClient, day: string): Promise<ProductionDay> {
  const menuPart = async () => {
    const cycle = await readCycle(supabase);
    if (cycle === null) return { cycleDay: null, menu: null, dishes: null };
    const cycleDay = cycleDayOn(day, cycle.anchor, cycle.days);
    return { cycleDay, ...(await readMenuDay(supabase, cycleDay)) };
  };
  const [orders, menuDay, variants] = await Promise.all([readOrders(supabase, day), menuPart(), readVariants(supabase)]);
  return { orders, ...menuDay, variants };
}

// ---------- overview ----------

/** The overview's "tomorrow" tile: rations to cook on a day and the confirmed orders still awaiting payment. */
export type RationCount = { firm: number; awaiting: number };

/** Firm and awaiting-payment orders among the rows that deliver on a day (the same split as the sheet). Pure. */
export function countRations(orders: readonly Pick<KitchenOrder, "status">[]): RationCount {
  let firm = 0;
  let awaiting = 0;
  for (const order of orders) {
    if (isFirm(order.status)) firm += 1;
    else if (order.status === "confirmed") awaiting += 1;
  }
  return { firm, awaiting };
}

/** The ration count of one day through public.kitchen_orders (staff only). Never throws; null when the read failed. */
export async function loadRationCount(supabase: SupabaseClient, day: string): Promise<RationCount | null> {
  const orders = await readOrders(supabase, day);
  return orders === null ? null : countRations(orders);
}
