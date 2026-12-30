import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { PAUSE_MAX_DAYS_DEFAULT, PAUSE_MAX_DAYS_KEY, parsePauseMax } from "@/lib/admin/pauses";
import { DEFAULT_CUTOFF_HOUR, DEFAULT_DELIVERY_WINDOWS } from "@/lib/order/rules";
import { tashkentToday } from "@/lib/order/days";
import {
  DEMO_ANCHOR,
  demoDishes,
  demoDurations,
  demoMenu,
  demoProgramIngredients,
  demoPrograms,
  demoPromotions,
} from "./demo";
import { groupProgramIngredients, topIngredients, type LevelIngredient, type ProgramIngredients } from "./program-ingredients";
import { PROMOTION_COLUMNS, activePromotions, parsePromotions, promotionsTurnSoon, type Promotion } from "./promotions";
import { dayComplete } from "@/lib/admin/menu-board";
import {
  DEFAULT_CYCLE_DAYS,
  SLOTS,
  cycleDayFor,
  readCycleDays,
  toDurations,
  type Dish,
  type Duration,
  type MenuCycle,
  type MenuEntry,
  type Program,
  type Slot,
  type Variant,
} from "./types";

/** Cache tag for everything the back office can change. */
export const CATALOG_TAG = "catalog";

/*
 * The menu reads made while a page renders per request (/menu follows its query, /order waits for the connection) use
 * "use cache: remote", Vercel's Runtime Cache, which every server instance shares. Plain "use cache" keeps an entry in
 * one instance's memory, so there almost every page view asked the database again: in December 2026 crawlers on /menu
 * took the project over Supabase's transfer allowance that way. Reads that end up in a static page, and /order's few
 * small rows (durations, settings, promotions), keep "use cache": every remote read counts against the hosting plan's
 * allowance (8 KB per unit), so only what is worth sharing is remote, and what it returns stays small.
 */

/** True while the site shows demonstration data instead of the real database. */
export const isDemoCatalog = !isSupabaseConfigured;

export async function getPrograms(): Promise<Program[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  if (!isSupabaseConfigured) return demoPrograms;

  const { data, error } = await createPublicClient()
    .from("programs")
    .select("*, variants:program_variants(*)")
    .eq("active", true)
    .order("sort");
  if (error) throw new Error(`programs: ${error.message}`);

  return (data as Program[]).map((p) => ({
    ...p,
    variants: p.variants.filter((v) => v.active).sort((a, b) => a.sort - b.sort),
  }));
}

export async function getDurations(): Promise<Duration[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  if (!isSupabaseConfigured) return demoDurations;

  const { data, error } = await createPublicClient().from("durations").select("*").order("days");
  if (error) throw new Error(`durations: ${error.message}`);
  return toDurations(data);
}

export async function getMenuDay(variantId: string, cycleDay: number): Promise<MenuEntry[]> {
  "use cache: remote";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  // The day's meals in time order (breakfast … the evening snack).
  const order: readonly string[] = SLOTS;
  let entries: MenuEntry[];

  if (!isSupabaseConfigured) {
    const dishes = new Map<string, Dish>(demoDishes.map((d) => [d.id, d]));
    entries = demoMenu
      .filter((m) => m.variant_id === variantId && m.cycle_day === cycleDay)
      .map((m) => ({ ...m, dish: dishes.get(m.dish_id)! }));
  } else {
    const { data, error } = await createPublicClient()
      .from("menu_items")
      .select("*, dish:dishes(*)")
      .eq("variant_id", variantId)
      .eq("cycle_day", cycleDay);
    if (error) throw new Error(`menu: ${error.message}`);
    entries = (data as MenuEntry[]).filter((m) => m.dish);
  }

  return entries.sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
}

/**
 * The meals a calorie level does not get on one cycle day (menu_skips, migration 0046: public read, nothing private).
 * With getMenuDay's slots they tell whether the day is complete (dayComplete). None without a database. A failed read
 * (the migration not applied yet, a network error) is logged and counts as none, kept for minutes: the day then needs
 * every meal its count serves, the rule before skips.
 */
export async function getMenuSkips(variantId: string, cycleDay: number): Promise<Slot[]> {
  "use cache";
  cacheTag(CATALOG_TAG);

  if (!isSupabaseConfigured) {
    cacheLife("hours");
    return [];
  }

  const { data, error } = await createPublicClient()
    .from("menu_skips")
    .select("slot")
    .eq("variant_id", variantId)
    .eq("cycle_day", cycleDay);
  if (error) {
    console.error("menu skips: read failed", error.code);
    cacheLife("minutes");
    return [];
  }
  cacheLife("hours");
  return ((data ?? []) as { slot: Slot }[]).map((row) => row.slot);
}

/**
 * Whether a level's menu day is complete: it has dishes, and every meal it needs (its count's meals less the ones it
 * skips that day, docs/plans/calorie-levels.md) has one. `entries`: that day's getMenuDay. The ration label prints a
 * day's totals only then.
 */
export async function menuDayComplete(
  variant: Pick<Variant, "id" | "meals_per_day">,
  cycleDay: number,
  entries: readonly MenuEntry[],
): Promise<boolean> {
  if (entries.length === 0) return false;
  return dayComplete(
    variant.meals_per_day,
    entries.map((entry) => entry.slot),
    await getMenuSkips(variant.id, cycleDay),
  );
}

/**
 * Whether a calorie level has at least one dish on any day of the cycle. The menu page shows its day picker
 * only then; before the cook publishes the menu it shows one calm "published before launch" block instead.
 * Rows whose dish the public cannot read (inactive, archived) do not count, as getMenuDay leaves them out too; nor do
 * days past the cycle's length (kept from a longer cycle, migration 0049).
 */
export async function hasMenu(variantId: string): Promise<boolean> {
  "use cache: remote";
  cacheTag(CATALOG_TAG);

  const { cycle, ok } = await loadMenuCycle();
  if (ok) cacheLife("hours");
  else cacheLife("minutes");
  const { days } = cycle;
  if (!isSupabaseConfigured) return demoMenu.some((m) => m.variant_id === variantId && m.cycle_day <= days);

  const { data, error } = await createPublicClient()
    .from("menu_items")
    .select("id, dish:dishes!inner(id)")
    .eq("variant_id", variantId)
    .lte("cycle_day", days)
    .limit(1);
  if (error) throw new Error(`menu check: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Whether any calorie level of these programs has a dish on the menu (the menu is published at all). */
export async function hasAnyMenu(programs: Pick<Program, "variants">[]): Promise<boolean> {
  const checks = await Promise.all(programs.flatMap((p) => p.variants.map((v) => hasMenu(v.id))));
  return checks.some(Boolean);
}

/**
 * What each active calorie level is cooked from (public.program_ingredients, migration 0036): per level id, its
 * ingredients grouped by category, the most used first. Names, icons and categories only. A level whose dishes have no
 * tech cards yet has no entry, and the program page leaves its chip out (no data, no section).
 *
 * A failed read (the migration not applied yet, a network error) shows no section instead of breaking the program
 * page: it is logged, and the empty answer is kept for minutes, not hours, so the cards come back by themselves.
 */
export async function getProgramIngredients(): Promise<ProgramIngredients> {
  "use cache";
  cacheTag(CATALOG_TAG);

  if (!isSupabaseConfigured) {
    cacheLife("hours");
    return groupProgramIngredients(demoProgramIngredients);
  }

  const { data, error } = await createPublicClient().rpc("program_ingredients");
  if (error) {
    console.error("program ingredients: read failed", error.code);
    cacheLife("minutes");
    return {};
  }
  cacheLife("hours");
  return groupProgramIngredients(data);
}

/**
 * A calorie level's most used products for the strip on /menu and /order: the first twelve by rank. Asks the database
 * for that level's row only: the whole list (every level with every ingredient, getProgramIngredients) is about 290 KB,
 * and these two pages need a few names of it. Empty without a list, and after a failed read (kept for minutes then, as
 * getProgramIngredients does).
 */
export async function getLevelTopIngredients(variantId: string): Promise<LevelIngredient[]> {
  "use cache: remote";
  cacheTag(CATALOG_TAG);

  if (!isSupabaseConfigured) {
    cacheLife("hours");
    return topIngredients(groupProgramIngredients(demoProgramIngredients)[variantId]);
  }

  const { data, error } = await createPublicClient().rpc("program_ingredients").eq("variant_id", variantId);
  if (error) {
    console.error("level ingredients: read failed", error.code);
    cacheLife("minutes");
    return [];
  }
  cacheLife("hours");
  return topIngredients(groupProgramIngredients(data)[variantId]);
}

/**
 * When a dish the public can see last changed (dishes.updated_at, set by every dish save and archive), as an ISO
 * time: the sitemap's lastModified for /menu. null without a database or a dish. It is the only page date the
 * catalogue records: programs, prices, menu days and settings have no change time, so their pages state none.
 */
export async function getDishesLastModified(): Promise<string | null> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  if (!isSupabaseConfigured) return null;
  const { data, error } = await createPublicClient()
    .from("dishes")
    .select("updated_at")
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`dishes date: ${error.message}`);
  const latest = data?.[0]?.updated_at;
  return typeof latest === "string" ? latest : null;
}

export type OrderSettings = {
  /** Delivery windows offered on the order form, e.g. "08:00–11:00". */
  deliveryWindows: string[];
  /** Orders placed before this Tashkent hour can start tomorrow; a customer's pause follows the same rule. */
  cutoffHour: number;
  /** The cap of paused delivery days per order (pause_max_days, migration 0028). */
  pauseMaxDays: number;
};

/** Delivery windows, the order cutoff and the pause cap from the settings table. */
export async function getOrderSettings(): Promise<OrderSettings> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  const settings: OrderSettings = {
    deliveryWindows: DEFAULT_DELIVERY_WINDOWS,
    cutoffHour: DEFAULT_CUTOFF_HOUR,
    pauseMaxDays: PAUSE_MAX_DAYS_DEFAULT,
  };
  if (!isSupabaseConfigured) return settings;

  const { data, error } = await createPublicClient()
    .from("settings")
    .select("key, value")
    .in("key", ["delivery_windows", "order_cutoff_hour", PAUSE_MAX_DAYS_KEY]);
  if (error) throw new Error(`settings: ${error.message}`);

  for (const row of data ?? []) {
    if (
      row.key === "delivery_windows" &&
      Array.isArray(row.value) &&
      row.value.length > 0 &&
      row.value.every((w: unknown) => typeof w === "string")
    ) {
      settings.deliveryWindows = row.value;
    }
    if (row.key === "order_cutoff_hour") {
      const hour = Number(row.value);
      if (Number.isInteger(hour) && hour >= 0 && hour <= 24) settings.cutoffHour = hour;
    }
    if (row.key === PAUSE_MAX_DAYS_KEY) settings.pauseMaxDays = parsePauseMax(row.value);
  }
  return settings;
}

/**
 * The promotions the public may see (docs/plans/promotions.md, migration 0045): switched on, without a code, not ended
 * (one that starts later is included, for a page that checks the day itself). Oldest first. null when the read fails
 * (logged; kept for minutes). It never throws: an error inside a cached function fails a prerender even when the
 * caller catches it, and a promotion that cannot be read must only mean the regular prices.
 */
async function readPromotions(): Promise<Promotion[] | null> {
  "use cache";
  cacheTag(CATALOG_TAG);

  if (!isSupabaseConfigured) {
    cacheLife("hours");
    return demoPromotions;
  }

  const today = tashkentToday(new Date());
  const { data, error } = await createPublicClient()
    .from("promotions")
    .select(PROMOTION_COLUMNS)
    .eq("active", true)
    .is("code", null)
    .order("created_at");
  if (error) {
    console.error("promotions: read failed", error.message);
    cacheLife("minutes");
    return null;
  }
  cacheLife("hours");
  return parsePromotions(data).filter((p) => p.endsOn === null || p.endsOn >= today);
}

/**
 * The public promotions for a page that renders per request (the order form), which checks their days against the
 * clock itself (activePromotions()). A failed read is none: the regular prices are shown, and the database charges by
 * its own copy of the rules (private.order_quote) anyway.
 */
export async function getPromotions(): Promise<Promotion[]> {
  return (await readPromotions()) ?? [];
}

/**
 * The promotions that apply today (Tashkent), for static pages (prices, program pages, home, llms.txt, structured
 * data): the day is read inside the cache, so the answer is kept with the page. When one ends today or starts
 * tomorrow the answer is kept for minutes instead of hours, so the site changes soon after midnight, not up to an hour
 * later. The order form checks the dates against the clock itself (it renders per request), and the database charges
 * by the same rule, so a stale page can never make an order cost less than the database says.
 *
 * A failed read is no promotion (kept for minutes): the regular price is shown, never a made-up one.
 */
export async function getActivePromotions(): Promise<Promotion[]> {
  "use cache";
  cacheTag(CATALOG_TAG);

  const all = await readPromotions();
  if (all === null) {
    cacheLife("minutes");
    return [];
  }
  const today = tashkentToday(new Date());
  if (promotionsTurnSoon(all, today)) cacheLife("minutes");
  else cacheLife("hours");
  return activePromotions(all, today);
}

/**
 * The menu cycle, read in one request: the anchor date and the length (the demo's anchor and 30 days without a
 * database, and for a key that is missing or not a valid value, as private.cycle_anchor() and private.cycle_days()).
 */
export async function getMenuCycle(): Promise<MenuCycle> {
  "use cache";
  cacheTag(CATALOG_TAG);

  const { cycle, ok } = await loadMenuCycle();
  // A failed read falls back for minutes, not hours: the site must not keep a day the kitchen is not cooking.
  if (ok) cacheLife("hours");
  else cacheLife("minutes");
  return cycle;
}

/**
 * The cycle's settings rows, uncached: `ok` is false when the read failed and the fallback was used. Each cached
 * reader that depends on the cycle sets its own lifetime from it, since an explicit outer cacheLife wins over an
 * inner one (cacheLife.md, nested caching).
 */
async function loadMenuCycle(): Promise<{ cycle: MenuCycle; ok: boolean }> {
  const fallback = { anchor: DEMO_ANCHOR, days: DEFAULT_CYCLE_DAYS };
  if (!isSupabaseConfigured) return { cycle: fallback, ok: true };
  const { data, error } = await createPublicClient()
    .from("settings")
    .select("key, value")
    .in("key", ["cycle_anchor", "cycle_days"]);
  if (error) {
    console.error("menu cycle: read failed", error.code);
    return { cycle: fallback, ok: false };
  }
  const rows = (data ?? []) as { key: string; value: unknown }[];
  const anchor = rows.find((row) => row.key === "cycle_anchor")?.value;
  return {
    cycle: {
      anchor: typeof anchor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? anchor : DEMO_ANCHOR,
      days: readCycleDays(rows.find((row) => row.key === "cycle_days")?.value),
    },
    ok: true,
  };
}

/**
 * Today's position in the menu cycle (Tashkent time), cached with the cycle: up to an hour late after midnight.
 * For static pages (the home preview). A page that renders per request uses currentCycleDay() instead.
 */
export async function getTodayCycleDay(): Promise<number> {
  "use cache";
  cacheTag(CATALOG_TAG);

  const { cycle, ok } = await loadMenuCycle();
  if (ok) cacheLife("hours");
  else cacheLife("minutes");
  return cycleDayFor(new Date(), cycle.anchor, cycle.days);
}

/**
 * Today's position in the menu cycle, computed on each request from the cached cycle, so it turns over at
 * midnight in Tashkent. Only in per-request rendering, inside a Suspense boundary (the menu's day browser):
 * connection() tells the prerender to stop here, so the clock is read at request time and never while prerendering.
 */
export async function currentCycleDay(): Promise<number> {
  const { anchor, days } = await getMenuCycle();
  await connection();
  return cycleDayFor(new Date(), anchor, days);
}
