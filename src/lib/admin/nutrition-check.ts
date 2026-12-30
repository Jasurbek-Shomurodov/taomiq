import { MACRO_KEYS, formatMacro, type Macros } from "./nutrition";
import type { Names } from "./tech-cards";

/*
 * The nutrition check (docs/plans/review-high-fixes.md, slice 8): dishes whose kcal, protein, fat and carbs per 100 g
 * were typed by hand and are not what their tech card gives. Pure and not server-only: the page, the action and the list
 * (a client component) use the same rules. The card's values and whether they differ are the database's
 * (public.dish_nutrition, migration 0033); only the percentage, the filter and the order are worked out here.
 */

/** One dish whose stored values are not its card's. */
export type NutritionDiff = Names & {
  id: string;
  /** The kitchen's code (З-31), when the dish has one. */
  code: string | null;
  /** A calorie level's recipe copy; false for a main dish. */
  copy: boolean;
  /** The copy's program and kcal ("Balans 1200"); null on a main dish. */
  level: string | null;
  /** Switched on for the site. */
  active: boolean;
  /** Per 100 g, as the dish stores them (what customers see). */
  stored: Macros;
  /** Per 100 g, as the card gives them. */
  card: Macros;
};

/** A dish as the owner saw it when they pressed the switch: it is switched only while both sets of values still hold. */
export type SeenNutrition = Pick<NutritionDiff, "id" | "stored" | "card">;

/** The filter: only dishes whose kcal change by more than this many percent. Null (no key) is any difference. */
export const DIFF_THRESHOLDS = ["5", "10", "20"] as const;
export type DiffThreshold = (typeof DIFF_THRESHOLDS)[number];
export const DEFAULT_THRESHOLD: DiffThreshold = "5";
/** ?min= in the address for "any difference"; without the parameter the default holds. */
export const ANY_DIFFERENCE = "any";

export function parseThreshold(value: string | null): DiffThreshold | null {
  if (value === ANY_DIFFERENCE) return null;
  return DIFF_THRESHOLDS.find((key) => key === value) ?? DEFAULT_THRESHOLD;
}

/** Values are stored with one decimal: whole tenths compare exactly. */
const tenths = (value: number) => Math.round(value * 10);

/**
 * How much the kcal customers see would change, in percent of the stored value: 120 → 141,3 is +17,75. Null when the
 * dish stores 0 kcal and the card gives more (no percentage of nothing).
 */
export function kcalChange({ stored, card }: Pick<NutritionDiff, "stored" | "card">): number | null {
  const from = tenths(stored.kcal);
  const to = tenths(card.kcal);
  if (from === 0) return to === 0 ? 0 : null;
  return ((to - from) * 100) / from;
}

/** Whether the kcal change is more than the threshold (exactly 5 % is not more than 5 %). A stored 0 always is. */
export function overThreshold(diff: Pick<NutritionDiff, "stored" | "card">, threshold: DiffThreshold | null): boolean {
  if (threshold === null) return true;
  const from = tenths(diff.stored.kcal);
  const to = tenths(diff.card.kcal);
  return Math.abs(to - from) * 100 > Number(threshold) * from;
}

/** The largest change among protein, fat and carbs, in tenths of a gram: orders dishes whose kcal change alike. */
const macroGap = ({ stored, card }: NutritionDiff) =>
  Math.max(...MACRO_KEYS.filter((key) => key !== "kcal").map((key) => Math.abs(tenths(card[key]) - tenths(stored[key]))));

/** Worst first: by the kcal change in percent, either way (a stored 0 before everything), then by the largest macro change. */
export function worstFirst(a: NutritionDiff, b: NutritionDiff): number {
  const size = (diff: NutritionDiff) => Math.abs(kcalChange(diff) ?? Infinity);
  const [x, y] = [size(a), size(b)];
  return x === y ? macroGap(b) - macroGap(a) : y - x;
}

/** "+17,8" or "−4,2", one decimal; "0" when it rounds to nothing. */
export function signedPercent(change: number): string {
  const rounded = Math.round(Math.abs(change) * 10) / 10;
  if (rounded === 0) return "0";
  return `${change > 0 ? "+" : "−"}${formatMacro(rounded)}`;
}
