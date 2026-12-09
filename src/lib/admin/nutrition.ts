import { formatSum } from "@/i18n/config";
import type { TechUnit } from "./tech-cards";

/*
 * A dish's nutrition from its tech card (docs/plans/nutrition-from-tech-cards.md, slice 2; the rule and the functions
 * are migration 0033). Pure and not server-only: the tech card editor (a client component) works the figures out live
 * with previewNutrition while someone types, the same way the database does:
 *
 *   a line's grams      g and ml as written (values per 100 ml for what is bought by the litre), pieces × the weight of
 *                       one piece
 *   per 100 g           Σ (grams × the ingredient's value per 100) ÷ the batch's cooked weight, to one decimal
 *   per portion         the values per 100 g × portion ÷ 100, to one decimal
 *   unknown (never 0)   no lines, a line not filled in, an ingredient without nutrition, a piece line without a piece
 *                       weight, no batch output, or a result no food can have (above 900 kcal, or more than 100 g of
 *                       protein, fat and carbs together, per 100 g)
 *
 * The SQL (private.tech_card_nutrition, public.tech_card_nutrition_preview) is the authority and what the dish stores;
 * this mirror is exact (integer arithmetic, rounding half away from zero as Postgres rounds numeric), so the figure the
 * editor shows is the figure the database will calculate. Nutrition is not money: every staff role may read it.
 */

export const MACRO_KEYS = ["kcal", "protein", "fat", "carbs"] as const;
export type MacroKey = (typeof MACRO_KEYS)[number];
/** kcal, protein, fat and carbs, one decimal. */
export type Macros = Record<MacroKey, number>;

/** A saved card's state (public.dish_nutrition). */
export const CARD_NUTRITION_STATES = ["none", "empty", "nutrition", "piece", "range", "ok"] as const;
export type CardNutritionState = (typeof CARD_NUTRITION_STATES)[number];

export function isCardNutritionState(value: unknown): value is CardNutritionState {
  return typeof value === "string" && (CARD_NUTRITION_STATES as readonly string[]).includes(value);
}

/** A recipe being edited (public.tech_card_nutrition_preview): also a line not filled in and a missing batch output. */
export const PREVIEW_NUTRITION_STATES = ["empty", "invalid", "nutrition", "piece", "batch", "range", "ok"] as const;
export type PreviewNutritionState = (typeof PREVIEW_NUTRITION_STATES)[number];

export function isPreviewNutritionState(value: unknown): value is PreviewNutritionState {
  return typeof value === "string" && (PREVIEW_NUTRITION_STATES as readonly string[]).includes(value);
}

/** Any state a screen names the reason of. */
export type NutritionState = CardNutritionState | PreviewNutritionState;

export const NUTRITION_LINE_PROBLEMS = ["ingredient", "quantity", "unit", "nutrition", "piece"] as const;
export type NutritionLineProblem = (typeof NUTRITION_LINE_PROBLEMS)[number];

export function isNutritionLineProblem(value: unknown): value is NutritionLineProblem {
  return typeof value === "string" && (NUTRITION_LINE_PROBLEMS as readonly string[]).includes(value);
}

/** One dish as public.dish_nutrition returns it. `per100` only when the state is "ok". */
export type DishNutrition = {
  state: CardNutritionState;
  lines: number;
  batchOutputG: number | null;
  per100: Macros | null;
  missingNutrition: number;
  missingPiece: number;
  /** The dish is switched to "Calculate from the tech card". */
  fromCard: boolean;
  /** The card's values are not the ones the dish stores; null while they are unknown. */
  differs: boolean | null;
};

/** The nutrition of a recipe (a saved one, or one being edited). Values only when the state is "ok". */
export type NutritionPreview = {
  state: PreviewNutritionState;
  per100: Macros | null;
  /** Per typical portion; null also for a portion outside 1..100 000 g. */
  portion: Macros | null;
  /** In the order of the lines given. */
  lines: { problem: NutritionLineProblem | null }[];
  missingNutrition: number;
  missingPiece: number;
};

/** What the rule needs of an ingredient: its values per 100 (all four or none) and the weight of one piece. */
export type NutritionIngredient = {
  kcal100: number | null;
  protein100: number | null;
  fat100: number | null;
  carbs100: number | null;
  pieceWeightG: number | null;
};

export type NutritionLineInput = {
  /** Null: no ingredient picked, or not one of the catalogue. */
  ingredient: NutritionIngredient | null;
  /** Thousandths; null when the quantity is not a valid one. */
  milli: number | null;
  unit: TechUnit | null;
};

const QUANTITY_MAX_MILLI = 1_000_000_000;
const BATCH_MAX = 1_000_000;
const PORTION_MAX = 100_000;
const KCAL_MAX_TENTHS = 9000;
const MACROS_MAX_TENTHS = 1000;

/** A value stored with one decimal (numeric(…, 1)), in tenths. */
const tenths = (value: number) => Math.round(value * 10);

/** n ÷ d rounded half away from zero, for n ≥ 0 and d > 0. */
function roundDiv(n: bigint, d: bigint): bigint {
  return (n * BigInt(2) + d) / (d * BigInt(2));
}

/** The values per 100 g × portion ÷ 100, one decimal, as the preview and the print work out a portion. */
export function portionMacros(per100: Macros, portionG: number): Macros | null {
  if (!Number.isSafeInteger(portionG) || portionG < 1 || portionG > PORTION_MAX) return null;
  const one = (value: number) => Number(roundDiv(BigInt(tenths(value) * portionG), BigInt(100))) / 10;
  return { kcal: one(per100.kcal), protein: one(per100.protein), fat: one(per100.fat), carbs: one(per100.carbs) };
}

/**
 * The nutrition rule over a recipe, as public.tech_card_nutrition_preview works it out: per line its problem, in order;
 * the state of the first problem kind found (a line not filled in, then nutrition, then a piece weight, then the batch
 * output, then a result out of range); the values per 100 g and per portion when the state is "ok".
 */
export function previewNutrition(input: {
  batchOutputG: number | null;
  portionG: number | null;
  lines: readonly NutritionLineInput[];
}): NutritionPreview {
  const batch =
    input.batchOutputG !== null && Number.isSafeInteger(input.batchOutputG) && input.batchOutputG >= 1 && input.batchOutputG <= BATCH_MAX
      ? input.batchOutputG
      : null;
  // Σ grams × value per 100, with grams in ten-thousandths and the values in tenths: whole numbers, so exact.
  const sums = { kcal: BigInt(0), protein: BigInt(0), fat: BigInt(0), carbs: BigInt(0) };
  let invalid = 0;
  let missingNutrition = 0;
  let missingPiece = 0;

  const lines = input.lines.map((line): { problem: NutritionLineProblem | null } => {
    const { ingredient, milli, unit } = line;
    if (!ingredient) return (invalid++, { problem: "ingredient" });
    if (milli === null || !Number.isSafeInteger(milli) || milli <= 0 || milli > QUANTITY_MAX_MILLI) {
      return (invalid++, { problem: "quantity" });
    }
    if (unit !== "g" && unit !== "ml" && unit !== "pcs") return (invalid++, { problem: "unit" });
    const { kcal100, protein100, fat100, carbs100, pieceWeightG } = ingredient;
    if (kcal100 === null || protein100 === null || fat100 === null || carbs100 === null) {
      return (missingNutrition++, { problem: "nutrition" });
    }
    let grams: bigint;
    if (unit === "pcs") {
      if (pieceWeightG === null) return (missingPiece++, { problem: "piece" });
      grams = BigInt(milli) * BigInt(tenths(pieceWeightG));
    } else {
      grams = BigInt(milli) * BigInt(10);
    }
    sums.kcal += grams * BigInt(tenths(kcal100));
    sums.protein += grams * BigInt(tenths(protein100));
    sums.fat += grams * BigInt(tenths(fat100));
    sums.carbs += grams * BigInt(tenths(carbs100));
    return { problem: null };
  });

  const result = (state: PreviewNutritionState, per100: Macros | null = null): NutritionPreview => ({
    state,
    per100,
    portion: per100 && input.portionG !== null ? portionMacros(per100, input.portionG) : null,
    lines,
    missingNutrition,
    missingPiece,
  });

  if (lines.length === 0) return result("empty");
  if (invalid > 0) return result("invalid");
  if (missingNutrition > 0) return result("nutrition");
  if (missingPiece > 0) return result("piece");
  if (batch === null) return result("batch");

  // Σ (grams × 10⁴) × (value × 10) ÷ batch = the value per 100 g × 10⁵; one decimal is that ÷ 10⁴.
  const divisor = BigInt(batch) * BigInt(10_000);
  const per100Tenths = {
    kcal: Number(roundDiv(sums.kcal, divisor)),
    protein: Number(roundDiv(sums.protein, divisor)),
    fat: Number(roundDiv(sums.fat, divisor)),
    carbs: Number(roundDiv(sums.carbs, divisor)),
  };
  if (per100Tenths.kcal > KCAL_MAX_TENTHS || per100Tenths.protein + per100Tenths.fat + per100Tenths.carbs > MACROS_MAX_TENTHS) {
    return result("range");
  }
  return result("ok", {
    kcal: per100Tenths.kcal / 10,
    protein: per100Tenths.protein / 10,
    fat: per100Tenths.fat / 10,
    carbs: per100Tenths.carbs / 10,
  });
}

/**
 * A value as a person reads it: one decimal at most, with the decimal comma Russian and Uzbek write ("141,3", "12").
 * Written by hand rather than with Intl, so a server render and the browser always agree.
 */
export function formatMacro(value: number): string {
  const t = Math.round(value * 10);
  const whole = Math.trunc(t / 10);
  const fraction = Math.abs(t % 10);
  return fraction ? `${formatSum(whole)},${fraction}` : formatSum(whole);
}

/** Whether two sets of values are the same to one decimal (the dish form's "differs from the card"). */
export function sameMacros(a: Macros, b: Macros): boolean {
  return MACRO_KEYS.every((key) => tenths(a[key]) === tenths(b[key]));
}
