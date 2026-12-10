import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isIngredientUnit, type IngredientUnit } from "../ingredients";
import { isUsageLiveReason, type UsageLiveReason } from "../tech-cards";
import { addDays } from "../stats";

/*
 * Food cost from the daily cost record (docs/plans/cost-history.md, slice 3; migration 0038): finance_food_cost,
 * finance_food_cost_year, ingredient_price_moves and the latest stored day (public.cost_days, owner only by RLS). Each
 * loader takes the owner's session client and throws on a failed read, so the screen decides what to show. A page
 * that reads the record awaits catchUpCostDays() (cost-days.ts) first.
 *
 * Unknown stays unknown: every figure the database answers with null is null here too, never 0, so the screens can
 * print "—" with the reason.
 */

/** A whole number from a JSON value, or null when it is null or not a finite number. */
function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A count: 0 when missing (the functions always send counts). */
function count(value: unknown): number {
  return numOrNull(value) ?? 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function strOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

/** A day of the period without a record, and why (before the record began, a closed month, not stored yet). */
export type UnrecordedDay = { day: string; reason: UsageLiveReason };

export type FoodCostLevel = {
  variantId: string;
  programName: string;
  kcal: number | null;
  /** The latest price per day of the period (a snapshot). */
  pricePerDay: number | null;
  days: number;
  rations: number;
  rationsCosted: number;
  partial: boolean;
  /** Σ rations × that day's ration cost over the costed days; null when no day was costed. */
  foodCost: number | null;
  avgRationCost: number | null;
  /** Σ costed rations × that day's price per day. */
  salesAtPrice: number | null;
  margin: number | null;
  marginPct: number | null;
};

export type FoodCostDay = {
  day: string;
  recorded: boolean;
  late: boolean;
  redone: boolean;
  rations: number | null;
  rationsCosted: number | null;
  partial: boolean;
  foodCost: number | null;
};

/** public.finance_food_cost(from, to). */
export type FoodCostPeriod = {
  from: string;
  to: string;
  /** The record's first day; days before it are never recorded. */
  firstRecordDay: string | null;
  days: number;
  futureDays: number;
  recordedDays: number;
  lateDays: number;
  redoneDays: number;
  /** Recorded days where some rations could not be costed. */
  incompleteDays: number;
  unrecorded: UnrecordedDay[];
  rations: number;
  rationsCosted: number;
  /** Null when nothing is recorded or no ration could be costed; the partial sum when `partial`. */
  foodCost: number | null;
  partial: boolean;
  revenue: number;
  /** Null when the food cost is unknown or partial, or there is no revenue. An estimate (different clocks). */
  foodCostSharePct: number | null;
  /** The ledger's ingredients expense dated in the period. */
  purchases: number;
  /** Null when the food cost is unknown or partial. */
  purchasesMinusFoodCost: number | null;
  levels: FoodCostLevel[];
  byDay: FoodCostDay[];
};

export async function loadFoodCost(supabase: SupabaseClient, from: string, to: string): Promise<FoodCostPeriod> {
  const { data, error } = await supabase.rpc("finance_food_cost", { p_from: from, p_to: to });
  if (error) throw new Error(`finance_food_cost: ${error.code} ${error.message}`);
  const body = record(data);
  return {
    from: str(body.from) || from,
    to: str(body.to) || to,
    firstRecordDay: strOrNull(body.first_record_day),
    days: count(body.days),
    futureDays: count(body.future_days),
    recordedDays: count(body.recorded_days),
    lateDays: count(body.late_days),
    redoneDays: count(body.redone_days),
    incompleteDays: count(body.incomplete_days),
    unrecorded: list(body.unrecorded).flatMap((row) =>
      typeof row.day === "string" && isUsageLiveReason(row.reason) ? [{ day: row.day, reason: row.reason }] : [],
    ),
    rations: count(body.rations),
    rationsCosted: count(body.rations_costed),
    foodCost: numOrNull(body.food_cost),
    partial: body.partial === true,
    revenue: count(body.revenue),
    foodCostSharePct: numOrNull(body.food_cost_share_pct),
    purchases: count(body.purchases),
    purchasesMinusFoodCost: numOrNull(body.purchases_minus_food_cost),
    levels: list(body.levels).map((row) => ({
      variantId: str(row.variant_id),
      programName: str(row.program_name),
      kcal: numOrNull(row.kcal),
      pricePerDay: numOrNull(row.price_per_day),
      days: count(row.days),
      rations: count(row.rations),
      rationsCosted: count(row.rations_costed),
      partial: row.partial === true,
      foodCost: numOrNull(row.food_cost),
      avgRationCost: numOrNull(row.avg_ration_cost),
      salesAtPrice: numOrNull(row.sales_at_price),
      margin: numOrNull(row.margin),
      marginPct: numOrNull(row.margin_pct),
    })),
    byDay: list(body.by_day).map((row) => ({
      day: str(row.day),
      recorded: row.recorded === true,
      late: row.late === true,
      redone: row.redone === true,
      rations: numOrNull(row.rations),
      rationsCosted: numOrNull(row.rations_costed),
      partial: row.partial === true,
      foodCost: numOrNull(row.food_cost),
    })),
  };
}

/** One month of public.finance_food_cost_year(year). */
export type FoodCostMonth = {
  /** "YYYY-MM-01". */
  monthStart: string;
  days: number;
  recordedDays: number;
  lateDays: number;
  incompleteDays: number;
  /** Days up to today, on or after the record's first day, without a record. */
  unrecordedDays: number;
  /** Of those, the days of a closed month the record skipped. */
  monthClosedDays: number;
  /** Days up to today before the record began. */
  beforeHistoryDays: number;
  rations: number;
  rationsCosted: number;
  partial: boolean;
  foodCost: number | null;
  revenue: number;
  foodCostSharePct: number | null;
  purchases: number;
};

export type FoodCostYear = { year: number; firstRecordDay: string | null; months: FoodCostMonth[] };

export async function loadFoodCostYear(supabase: SupabaseClient, year: number): Promise<FoodCostYear> {
  const { data, error } = await supabase.rpc("finance_food_cost_year", { p_year: year });
  if (error) throw new Error(`finance_food_cost_year: ${error.code} ${error.message}`);
  const body = record(data);
  return {
    year: count(body.year) || year,
    firstRecordDay: strOrNull(body.first_record_day),
    months: list(body.months).map((row) => ({
      monthStart: str(row.month_start),
      days: count(row.days),
      recordedDays: count(row.recorded_days),
      lateDays: count(row.late_days),
      incompleteDays: count(row.incomplete_days),
      unrecordedDays: count(row.unrecorded_days),
      monthClosedDays: count(row.month_closed_days),
      beforeHistoryDays: count(row.before_history_days),
      rations: count(row.rations),
      rationsCosted: count(row.rations_costed),
      partial: row.partial === true,
      foodCost: numOrNull(row.food_cost),
      revenue: count(row.revenue),
      foodCostSharePct: numOrNull(row.food_cost_share_pct),
      purchases: count(row.purchases),
    })),
  };
}

/**
 * The food cost of every month of the given years, by "YYYY-MM" (the Year screen's 12 months can span two calendar
 * years). One call per year, read together.
 */
export async function loadFoodCostMonths(
  supabase: SupabaseClient,
  years: number[],
): Promise<{ firstRecordDay: string | null; months: Map<string, FoodCostMonth> }> {
  const loaded = await Promise.all([...new Set(years)].map((year) => loadFoodCostYear(supabase, year)));
  const months = new Map<string, FoodCostMonth>();
  for (const year of loaded) for (const month of year.months) months.set(month.monthStart.slice(0, 7), month);
  return { firstRecordDay: loaded.find((year) => year.firstRecordDay)?.firstRecordDay ?? null, months };
}

/**
 * The food cost total of several months by the functions' rule: null when nothing is recorded or no ration could be
 * costed, 0 when recorded days had no rations, else the sum of the costed rations; partial when some rations were not
 * costed. No share of revenue here: the months' revenue covers every day, the record may not (see shareOfRevenue).
 */
export function foodCostTotal(months: FoodCostMonth[]): {
  recordedDays: number;
  rations: number;
  rationsCosted: number;
  partial: boolean;
  foodCost: number | null;
} {
  const recordedDays = months.reduce((sum, m) => sum + m.recordedDays, 0);
  const rations = months.reduce((sum, m) => sum + m.rations, 0);
  const rationsCosted = months.reduce((sum, m) => sum + m.rationsCosted, 0);
  const costed = months.reduce((sum, m) => sum + (m.foodCost ?? 0), 0);
  const foodCost = recordedDays === 0 ? null : rations === 0 ? 0 : rationsCosted === 0 ? null : costed;
  return { recordedDays, rations, rationsCosted, partial: rationsCosted < rations, foodCost };
}

/** Food cost as a percent of revenue, one decimal (the functions' rounding); null without revenue. */
export function shareOfRevenue(foodCost: number, revenue: number): number | null {
  return revenue > 0 ? Math.round((foodCost * 1000) / revenue) / 10 : null;
}

/**
 * Which finished days of a month the record covers. Today is never recorded (a day is stored once it is over), so it
 * counts neither as finished nor as missing; the year function counts it among the month's unrecorded days (or its
 * days before the record when the record starts later), and it is taken out here.
 */
export function monthCoverage(
  month: FoodCostMonth,
  today: string,
  firstRecordDay: string | null,
): {
  /** Days of the month before today. */
  finishedDays: number;
  /** Finished days before the record began. */
  beforeHistory: number;
  /** Finished days on or after the record's start without a record (closed month or not stored). */
  unrecorded: number;
  /** Of those, the days of a closed month. */
  monthClosed: number;
  /** Every finished day is recorded, and there is at least one. */
  complete: boolean;
} {
  const start = month.monthStart;
  const end = addDays(start, month.days - 1);
  const todayIn = today >= start && today <= end;
  const todayBeforeRecord = todayIn && (firstRecordDay === null || today < firstRecordDay);
  const finishedDays = today > end ? month.days : todayIn ? Number(today.slice(8, 10)) - 1 : 0;
  const beforeHistory = Math.max(0, month.beforeHistoryDays - (todayBeforeRecord ? 1 : 0));
  const unrecorded = Math.max(0, month.unrecordedDays - (todayIn && !todayBeforeRecord ? 1 : 0));
  const monthClosed = Math.min(month.monthClosedDays, unrecorded);
  return {
    finishedDays,
    beforeHistory,
    unrecorded,
    monthClosed,
    complete: month.recordedDays > 0 && beforeHistory + unrecorded === 0,
  };
}

/**
 * Whether a period's figures cover every finished day: at least one day recorded and no day up to yesterday missing
 * (today, never recorded yet, does not count against it). Only then are the share of revenue and bought minus used,
 * whose revenue and purchases cover every day, comparable with the food cost.
 */
export function periodComplete(period: FoodCostPeriod, today: string): boolean {
  return period.recordedDays > 0 && period.unrecorded.every((u) => u.day >= today);
}

/** One ingredient's usual-price changes in a period (public.ingredient_price_moves). */
export type PriceMove = {
  ingredientId: string;
  name_ru: string;
  name_uz: string;
  name_uzc: string;
  unit: string;
  archived: boolean;
  changes: number;
  /** The price when the period began; null when it had none. */
  priceBefore: number | null;
  /** The price after the period's last change; null when it was cleared. */
  priceAfter: number | null;
  change: number | null;
  changePct: number | null;
  lastChangedAt: string;
  lastChangedByName: string;
  /** What priceBefore and priceAfter are per (migration 0039); null from a database without it: `unit`. */
  unitBefore: IngredientUnit | null;
  piecesPerUnitBefore: number | null;
  unitAfter: IngredientUnit | null;
  piecesPerUnitAfter: number | null;
  /** Both prices are known and per different units: no change, no percentage (10 000 per kg → 500 per piece). */
  unitChanged: boolean;
  /** A tech card line of a dish on an active level's menu uses it (0039: whether or not its unit converts). */
  onMenu: boolean;
  /** What the change adds to one ration-day at today's recipes and menu (the owner only); null when unknown. */
  rationEffect: number | null;
  /** Why an ingredient on the menu has no effect (0039); null when it has one or is not on the menu. */
  effectUnknownReason: PriceEffectUnknownReason | null;
};

export type PriceEffectUnknownReason = "unit_changed" | "no_price" | "unconvertible";
const EFFECT_UNKNOWN_REASONS: readonly string[] = ["unit_changed", "no_price", "unconvertible"];
const effectReason = (value: unknown): PriceEffectUnknownReason | null =>
  typeof value === "string" && EFFECT_UNKNOWN_REASONS.includes(value) ? (value as PriceEffectUnknownReason) : null;

export async function loadPriceMoves(supabase: SupabaseClient, from: string, to: string): Promise<PriceMove[]> {
  const { data, error } = await supabase.rpc("ingredient_price_moves", { p_from: from, p_to: to });
  if (error) throw new Error(`ingredient_price_moves: ${error.code} ${error.message}`);
  return list(record(data).moves).map((row) => ({
    ingredientId: str(row.ingredient_id),
    name_ru: str(row.name_ru),
    name_uz: str(row.name_uz),
    name_uzc: str(row.name_uzc),
    unit: str(row.unit),
    archived: row.archived === true,
    changes: count(row.changes),
    priceBefore: numOrNull(row.price_before),
    priceAfter: numOrNull(row.price_after),
    change: numOrNull(row.change),
    changePct: numOrNull(row.change_pct),
    lastChangedAt: str(row.last_changed_at),
    lastChangedByName: str(row.last_changed_by_name),
    unitBefore: isIngredientUnit(row.unit_before) ? row.unit_before : null,
    piecesPerUnitBefore: numOrNull(row.pieces_per_unit_before),
    unitAfter: isIngredientUnit(row.unit_after) ? row.unit_after : null,
    piecesPerUnitAfter: numOrNull(row.pieces_per_unit_after),
    unitChanged: row.unit_changed === true,
    onMenu: row.on_menu === true,
    rationEffect: numOrNull(row.ration_effect),
    effectUnknownReason: effectReason(row.effect_unknown_reason),
  }));
}

/** The latest stored day (what redo_cost_day would re-record), or null when nothing is stored. */
export type LatestCostDay = { day: string; foodCost: number | null; rations: number; rationsCosted: number; redone: boolean };

export async function loadLatestCostDay(supabase: SupabaseClient): Promise<LatestCostDay | null> {
  const { data, error } = await supabase
    .from("cost_days")
    .select("day, food_cost, rations, rations_costed, redone_at")
    .order("day", { ascending: false })
    .limit(1);
  if (error) throw new Error(`cost_days: ${error.code} ${error.message}`);
  const row = Array.isArray(data) && data.length > 0 ? record(data[0]) : null;
  if (!row || typeof row.day !== "string") return null;
  return {
    day: row.day,
    foodCost: numOrNull(row.food_cost),
    rations: count(row.rations),
    rationsCosted: count(row.rations_costed),
    redone: row.redone_at !== null && row.redone_at !== undefined,
  };
}

/** Consecutive calendar days ("YYYY-MM-DD", in order) as runs { from, to }. */
export function dayRuns(days: string[]): { from: string; to: string }[] {
  const runs: { from: string; to: string }[] = [];
  for (const day of days) {
    const last = runs.at(-1);
    if (last && addDays(last.to, 1) === day) last.to = day;
    else runs.push({ from: day, to: day });
  }
  return runs;
}
