import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { PAUSE_MAX_DAYS_DEFAULT, PAUSE_MAX_DAYS_KEY, parsePauseMax } from "@/lib/admin/pauses";
import { DEFAULT_CUTOFF_HOUR, DEFAULT_DELIVERY_WINDOWS } from "@/lib/order/rules";
import { DEMO_ANCHOR, demoDishes, demoDurations, demoMenu, demoProgramIngredients, demoPrograms } from "./demo";
import { groupProgramIngredients, type ProgramIngredients } from "./program-ingredients";
import {
  TRIAL_DEAL_KEY,
  TRIAL_DEAL_OFF,
  activeTrialDeal,
  parseTrialDeal,
  tashkentToday,
  type ActiveTrialDeal,
  type TrialDeal,
} from "./trial-deal";
import { cycleDayFor, type Dish, type Duration, type MenuEntry, type Program } from "./types";

/** Cache tag for everything the back office can change. */
export const CATALOG_TAG = "catalog";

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
  return data as Duration[];
}

export async function getMenuDay(variantId: string, cycleDay: number): Promise<MenuEntry[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  const order = ["breakfast", "snack1", "lunch", "snack2", "dinner"];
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
 * Whether a calorie level has at least one dish on any day of the cycle. The menu page shows its 30-day picker
 * only then; before the cook publishes the menu it shows one calm "published before launch" block instead.
 * Rows whose dish the public cannot read (inactive, archived) do not count, as getMenuDay leaves them out too.
 */
export async function hasMenu(variantId: string): Promise<boolean> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  if (!isSupabaseConfigured) return demoMenu.some((m) => m.variant_id === variantId);

  const { data, error } = await createPublicClient()
    .from("menu_items")
    .select("id, dish:dishes!inner(id)")
    .eq("variant_id", variantId)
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
  /** Two-hour delivery windows offered on the order form, e.g. "07:00–09:00". */
  deliveryWindows: string[];
  /** Orders placed before this Tashkent hour can start tomorrow; a customer's pause follows the same rule. */
  cutoffHour: number;
  /** The cap of paused delivery days per order (pause_max_days, migration 0028). */
  pauseMaxDays: number;
  /**
   * The trial deal as stored (trial_deal, migration 0041), whether or not it applies today: a page that renders per
   * request checks its end date against the clock (activeTrialDeal); a static page reads getActiveTrialDeal().
   */
  trialDeal: TrialDeal;
};

/** Delivery windows, the order cutoff, the pause cap and the trial deal from the settings table. */
export async function getOrderSettings(): Promise<OrderSettings> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  const settings: OrderSettings = {
    deliveryWindows: DEFAULT_DELIVERY_WINDOWS,
    cutoffHour: DEFAULT_CUTOFF_HOUR,
    pauseMaxDays: PAUSE_MAX_DAYS_DEFAULT,
    // The demo catalogue has no deal (e2e/trial-deal-off.spec.ts checks the regular price there).
    trialDeal: TRIAL_DEAL_OFF,
  };
  if (!isSupabaseConfigured) return settings;

  const { data, error } = await createPublicClient()
    .from("settings")
    .select("key, value")
    .in("key", ["delivery_windows", "order_cutoff_hour", PAUSE_MAX_DAYS_KEY, TRIAL_DEAL_KEY]);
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
    if (row.key === TRIAL_DEAL_KEY) settings.trialDeal = parseTrialDeal(row.value);
  }
  return settings;
}

/**
 * The trial deal when it applies today (Tashkent), for static pages (prices, program pages, home, calculator,
 * llms.txt, structured data): the day is read inside the cache, so the answer is kept with the page. On the deal's
 * last day it is kept for minutes instead of hours, so it ends on the site soon after midnight, not up to an hour
 * later. The order form checks the end date against the clock itself (it renders per request), and the database
 * charges by the same rule, so a stale page can never make an order cost less than the database says.
 *
 * A failed settings read is no deal (logged; kept for minutes): the regular price is shown, never a made-up one.
 */
export async function getActiveTrialDeal(): Promise<ActiveTrialDeal | null> {
  "use cache";
  cacheTag(CATALOG_TAG);

  let deal: TrialDeal;
  try {
    deal = (await getOrderSettings()).trialDeal;
  } catch (error) {
    console.error("trial deal: settings read failed", error instanceof Error ? error.message : error);
    cacheLife("minutes");
    return null;
  }
  const today = tashkentToday(new Date());
  const active = activeTrialDeal(deal, today);
  if (active?.endsOn === today) cacheLife("minutes");
  else cacheLife("hours");
  return active;
}

/** The cycle's anchor date (settings.cycle_anchor; the demo's anchor without a database). */
export async function getCycleAnchor(): Promise<string> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  if (!isSupabaseConfigured) return DEMO_ANCHOR;
  const { data } = await createPublicClient().from("settings").select("value").eq("key", "cycle_anchor").maybeSingle();
  return typeof data?.value === "string" ? data.value : DEMO_ANCHOR;
}

/**
 * Today's position in the 30-day cycle (Tashkent time), cached with the anchor: up to an hour late after midnight.
 * For static pages (the home preview). A page that renders per request uses currentCycleDay() instead.
 */
export async function getTodayCycleDay(): Promise<number> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  return cycleDayFor(new Date(), await getCycleAnchor());
}

/**
 * Today's position in the 30-day cycle, computed on each request from the cached anchor, so it turns over at
 * midnight in Tashkent. Only in per-request rendering, inside a Suspense boundary (the menu's day browser):
 * connection() tells the prerender to stop here, so the clock is read at request time and never while prerendering.
 */
export async function currentCycleDay(): Promise<number> {
  const anchor = await getCycleAnchor();
  await connection();
  return cycleDayFor(new Date(), anchor);
}
