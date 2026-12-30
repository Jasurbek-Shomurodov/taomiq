import type { Locale } from "@/i18n/config";
import { formatDate as formatDateOnly } from "@/lib/dates";
import { isIngredientIconKey, type IngredientIconKey } from "@/lib/ingredient-icons";
import { FINANCE_LIMITS } from "./finance/categories";

/*
 * The ingredient catalogue (docs/plans/zarkebab-feature-port.md, slice 6; migration 0022, public.ingredients and
 * public.ingredient_categories), with each ingredient's nutrition per 100 g and the weight of one piece
 * (docs/plans/nutrition-from-tech-cards.md, slice 1; migration 0033). Pure and not server-only: the editor and the
 * purchase form (client components) check with these rules, the actions check again, and the table's checks are the
 * authority. Keep the limits in step with the migrations.
 *
 * Icons and the "show on the site" switch (docs/plans/ingredient-catalogue-program-cards.md, slice 2; migration 0034):
 * a category has an icon key of src/lib/ingredient-icons.ts, an ingredient may have its own (null: the category's).
 *
 * Trimming loss (docs/plans/review-high-fixes.md, slice 7; migration 0058): the share of the purchased weight that
 * peeling and boning take away. Tech cards hold net grams; what is bought and what it costs is the gross weight, worked
 * out by the database (private.gross_qty). Nutrition keeps the net grams.
 */

/** How an ingredient is bought and priced. The table's unit check holds the same list. */
export const INGREDIENT_UNITS = ["kg", "l", "pcs", "pack"] as const;
export type IngredientUnit = (typeof INGREDIENT_UNITS)[number];

export function isIngredientUnit(value: unknown): value is IngredientUnit {
  return typeof value === "string" && (INGREDIENT_UNITS as readonly string[]).includes(value);
}

export const INGREDIENT_LIMITS = {
  nameMax: 120,
  categoryNameMax: 60,
  /** The largest usual price per unit, in UZS (the ledger's largest amount). */
  priceMax: FINANCE_LIMITS.amountMax,
  piecesMax: 100_000,
  /** Nutrition per 100 g (per 100 ml for what is bought by the litre), as the checks of 0033 hold it. */
  kcalMax: 900,
  /** Protein, fat or carbs per 100 g, each and all three together. */
  macroMax: 100,
  /** Each of the three per 100 ml (unit l): 100 ml of a dense liquid weighs more than 100 g. Their sum is not limited. */
  macroMaxPerMl: 150,
  /** The weight of one piece, grams. */
  pieceWeightMin: 0.1,
  pieceWeightMax: 100_000,
  /** The trimming loss in percent of the purchased weight: at least 0, below this (migration 0058). */
  lossBelow: 95,
} as const;

/** The four nutrition values of an ingredient: all set or all empty. */
export const NUTRITION_FIELDS = ["kcal_100", "protein_100", "fat_100", "carbs_100"] as const;
export type NutritionField = (typeof NUTRITION_FIELDS)[number];

/** Bought by the piece or the pack: a recipe counts it in pieces, so it carries the weight of one piece. */
export function countedInPieces(unit: string): boolean {
  return unit === "pcs" || unit === "pack";
}

/** What the nutrition values are per: 100 ml for what is bought by the litre, 100 g for everything else. */
export function nutritionBasis(unit: string): "g" | "ml" {
  return unit === "l" ? "ml" : "g";
}

/** The catalogue's two lists: in use (shown in the pickers) and archived (kept for old receipts). */
export const INGREDIENT_STATUSES = ["active", "archived"] as const;
export type IngredientStatus = (typeof INGREDIENT_STATUSES)[number];

export function isIngredientStatus(value: unknown): value is IngredientStatus {
  return typeof value === "string" && (INGREDIENT_STATUSES as readonly string[]).includes(value);
}

export type IngredientCategory = {
  id: string;
  name_ru: string;
  name_uz: string;
  name_en: string;
  sort: number;
  icon: IngredientIconKey;
  /**
   * Things that are eaten (migration 0035). False for packaging and supplies: their ingredients stay on the cards for
   * the cost but are never printed as a dish's composition (public.dish_compositions).
   */
  is_food: boolean;
};

export type Ingredient = {
  id: string;
  name_ru: string;
  name_uz: string;
  name_en: string;
  category_id: string;
  unit: IngredientUnit;
  /** Whole UZS per unit; null when not known. */
  usual_price: number | null;
  pieces_per_unit: number | null;
  /** Per 100 g of the product as bought (per 100 ml for unit l). All four null: no nutrition entered yet. */
  kcal_100: number | null;
  protein_100: number | null;
  fat_100: number | null;
  carbs_100: number | null;
  /** Grams in one piece, for units pcs and pack; null when not known. */
  piece_weight_g: number | null;
  /** Percent of the purchased weight lost in trimming; 0 when nothing is. */
  loss_pct: number;
  /** Its own icon; null shows the category's. */
  icon: IngredientIconKey | null;
  /** Whether the public site may name it among a program's ingredients (never its price). */
  show_on_site: boolean;
  archived_at: string | null;
  updated_at: string;
};

/** Whether the ingredient's nutrition has been entered (the four values are set together). */
export function hasNutrition(ingredient: Pick<Ingredient, "kcal_100">): boolean {
  return ingredient.kcal_100 !== null;
}

/** "nutrition" is the four values together: some filled and some empty, or protein + fat + carbs above 100. */
export type IngredientField =
  | "name_ru"
  | "name_uz"
  | "name_en"
  | "category"
  | "unit"
  | "usual_price"
  | "pieces_per_unit"
  | NutritionField
  | "nutrition"
  | "piece_weight_g"
  | "loss_pct"
  | "icon";
export type IngredientProblem = "required" | "too_long" | "invalid" | "duplicate" | "incomplete" | "sum";
export type IngredientErrors = Partial<Record<IngredientField, IngredientProblem>>;

export type IngredientInput = {
  name_ru: string;
  name_uz: string;
  name_en: string;
  category_id: string;
  unit: string;
  /** As typed ("12 500"); empty means unknown. */
  usual_price: string;
  /** As typed; empty means not counted in pieces. */
  pieces_per_unit: string;
  /** As typed ("12,5" or "12.5"); the four all empty mean no nutrition yet. */
  kcal_100: string;
  protein_100: string;
  fat_100: string;
  carbs_100: string;
  /** As typed, grams; kept only for units pcs and pack. */
  piece_weight_g: string;
  /** As typed, percent ("20" or "12,5"); empty means no loss. */
  loss_pct: string;
  /** An icon key, or empty for the category's icon. */
  icon: string;
  /** "1" on the site, "0" off. */
  show_on_site: string;
};

/**
 * What the purchase form's "not in the catalogue" asks for: nutrition, the trimming loss, the icon and the site switch
 * are set later, in the catalogue (until then: no loss, the category's icon, on the site).
 */
export type QuickIngredientInput = Omit<
  IngredientInput,
  NutritionField | "piece_weight_g" | "loss_pct" | "icon" | "show_on_site"
>;

/** Length as Postgres char_length counts it: code points, not UTF-16 units. */
const length = (value: string) => [...value].length;

/**
 * A whole number typed with spaces as thousands separators ("12 500", "12 500"): the number, null for an empty
 * field, or "invalid". No decimals, no signs: amounts are whole UZS.
 */
export function readWholeNumber(raw: string): number | null | "invalid" {
  const value = raw.replace(/[\s  ]/g, "");
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return "invalid";
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : "invalid";
}

/**
 * A number typed with at most one decimal, comma or point ("12,5", "12.5", "1 200"): the value in tenths (125), null
 * for an empty field, or "invalid". Tenths, so sums and limits are compared without floating point. The columns hold
 * one decimal; a second one is refused here instead of being rounded silently.
 */
export function readTenths(raw: string): number | null | "invalid" {
  const value = raw.replace(/\s/g, "");
  if (value === "") return null;
  const match = /^(\d{1,7})(?:[.,](\d))?$/.exec(value);
  if (!match) return "invalid";
  return Number(match[1]) * 10 + Number(match[2] ?? 0);
}

export function checkIngredient(input: IngredientInput, categoryIds: readonly string[] | null): IngredientErrors {
  const errors: IngredientErrors = {};
  for (const field of ["name_ru", "name_uz"] as const) {
    const value = input[field].trim();
    if (!value) errors[field] = "required";
    else if (length(value) > INGREDIENT_LIMITS.nameMax) errors[field] = "too_long";
  }
  if (length(input.name_en.trim()) > INGREDIENT_LIMITS.nameMax) errors.name_en = "too_long";
  if (!input.category_id || (categoryIds !== null && !categoryIds.includes(input.category_id))) errors.category = "required";
  if (!isIngredientUnit(input.unit)) errors.unit = "required";

  const price = readWholeNumber(input.usual_price);
  if (price === "invalid" || (price !== null && (price <= 0 || price > INGREDIENT_LIMITS.priceMax))) {
    errors.usual_price = "invalid";
  }
  const pieces = readWholeNumber(input.pieces_per_unit);
  if (pieces === "invalid" || (pieces !== null && (pieces < 1 || pieces > INGREDIENT_LIMITS.piecesMax))) {
    errors.pieces_per_unit = "invalid";
  }
  const loss = readTenths(input.loss_pct);
  if (loss === "invalid" || (loss !== null && loss >= INGREDIENT_LIMITS.lossBelow * 10)) errors.loss_pct = "invalid";

  // Nutrition: each value in its range, the four together or not at all, protein + fat + carbs at most 100 g in
  // 100 g. Per 100 ml (unit l) a dense liquid holds more (honey: about 116 g of carbs), so each of the three may reach
  // 150 there and their sum is not limited. The unit is read from the same input, so changing it rechecks the values.
  const perMl = nutritionBasis(input.unit) === "ml";
  const macroMax = perMl ? INGREDIENT_LIMITS.macroMaxPerMl : INGREDIENT_LIMITS.macroMax;
  const values = NUTRITION_FIELDS.map((field) => readTenths(input[field]));
  NUTRITION_FIELDS.forEach((field, index) => {
    const value = values[index];
    const max = (field === "kcal_100" ? INGREDIENT_LIMITS.kcalMax : macroMax) * 10;
    if (value === "invalid" || (value !== null && value > max)) errors[field] = "invalid";
  });
  const filled = values.filter((value) => value !== null).length;
  if (filled > 0 && filled < NUTRITION_FIELDS.length) {
    errors.nutrition = "incomplete";
  } else if (!perMl && values.every((value) => typeof value === "number")) {
    const [, protein, fat, carbs] = values as number[];
    if (protein + fat + carbs > INGREDIENT_LIMITS.macroMax * 10) errors.nutrition = "sum";
  }

  if (input.icon !== "" && !isIngredientIconKey(input.icon)) errors.icon = "invalid";

  // The weight of one piece: only for what is counted in pieces (the form hides it otherwise, ingredientRow drops it).
  if (countedInPieces(input.unit)) {
    const weight = readTenths(input.piece_weight_g);
    if (
      weight === "invalid" ||
      (weight !== null &&
        (weight < INGREDIENT_LIMITS.pieceWeightMin * 10 || weight > INGREDIENT_LIMITS.pieceWeightMax * 10))
    ) {
      errors.piece_weight_g = "invalid";
    }
  }
  return errors;
}

export function hasIngredientErrors(errors: IngredientErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** The row an insert or update writes, from a checked input. */
export function ingredientRow(input: IngredientInput) {
  const price = readWholeNumber(input.usual_price);
  const pieces = readWholeNumber(input.pieces_per_unit);
  const nutrition = NUTRITION_FIELDS.map((field) => readTenths(input[field]));
  const known = nutrition.every((value) => typeof value === "number");
  const [kcal, protein, fat, carbs] = nutrition.map((value) => (known && typeof value === "number" ? value / 10 : null));
  const weight = countedInPieces(input.unit) ? readTenths(input.piece_weight_g) : null;
  const loss = readTenths(input.loss_pct);
  return {
    name_ru: input.name_ru.trim(),
    name_uz: input.name_uz.trim(),
    // Optional: empty means the panel converts the Latin name (src/lib/data/localized.ts).
    name_en: input.name_en.trim(),
    category_id: input.category_id,
    unit: input.unit as IngredientUnit,
    usual_price: typeof price === "number" ? price : null,
    pieces_per_unit: typeof pieces === "number" ? pieces : null,
    kcal_100: kcal,
    protein_100: protein,
    fat_100: fat,
    carbs_100: carbs,
    // Meaningless for what is bought by the kilogram or the litre: cleared when the unit is changed to one of those.
    piece_weight_g: typeof weight === "number" ? weight / 10 : null,
    loss_pct: typeof loss === "number" ? loss / 10 : 0,
    icon: isIngredientIconKey(input.icon) ? input.icon : null,
    show_on_site: input.show_on_site !== "0",
  };
}

/** Category names: both required, at most 60 characters. */
export function checkCategoryName(name: string): IngredientProblem | null {
  const value = name.trim();
  if (!value) return "required";
  if (length(value) > INGREDIENT_LIMITS.categoryNameMax) return "too_long";
  return null;
}

/**
 * The price sheet (/ingredients/prices): at most this many changes per save, as public.ingredient_prices_save (0034)
 * takes them.
 */
export const PRICE_SHEET_MAX = 500;

/**
 * One change of an ingredient's usual price (public.ingredient_price_changes, migration 0037), newest first on the
 * form. opening: the price the ingredient already had when the history began, not a change.
 */
export type PriceHistoryItem = {
  id: string;
  oldPrice: number | null;
  newPrice: number | null;
  opening: boolean;
  changedAt: string;
  changedByName: string;
  /** What newPrice is per (migration 0039); null on a row without it: the ingredient's unit now. */
  unit: IngredientUnit | null;
  piecesPerUnit: number | null;
  /**
   * The price before is per another unit (old_unit, old_pieces_per_unit), so the two do not compare. With oldPrice null
   * it is a change of the unit alone: the price did not change, only what it is per (see priceBefore).
   */
  unitChanged: boolean;
  oldUnit: IngredientUnit | null;
  oldPiecesPerUnit: number | null;
};

/**
 * The price a history row changed from: its old price, or for a change of the unit alone (migration 0039: old_price is
 * null there, since it would equal new_price) the same price, then per the old unit.
 */
export function priceBefore(item: Pick<PriceHistoryItem, "oldPrice" | "newPrice" | "unitChanged">): number | null {
  return item.unitChanged && item.oldPrice === null ? item.newPrice : item.oldPrice;
}

/**
 * Whether two prices are per the same unit: the same unit, and for a pack the same number of pieces (for kg, l and pcs
 * the number of pieces does not change what the price is per). The rule of private.same_price_unit (migration 0039).
 */
export function samePriceUnit(
  a: IngredientUnit,
  piecesA: number | null,
  b: IngredientUnit,
  piecesB: number | null,
): boolean {
  return a === b && (a !== "pack" || piecesA === piecesB);
}

/**
 * The short label of what a price is per: "кг", or "уп (30 шт)" for a pack when `withPieces` (two packs of different
 * sizes side by side). `units` is the dictionary's ingredients.units.
 */
export function priceUnitLabel(
  units: Record<IngredientUnit, string>,
  unit: IngredientUnit,
  pieces: number | null,
  withPieces: boolean,
): string {
  return withPieces && unit === "pack" && pieces !== null ? `${units.pack} (${pieces} ${units.pcs})` : units[unit];
}

/** The day of a price change in Tashkent: "3 dek. 2026" (lib/dates.ts). "" when it does not parse. The price sheet uses it. */
export function formatChangeDay(iso: string, locale: Locale): string {
  return formatDateOnly(iso, locale);
}

/** How many changes the ingredient form shows; older ones are counted, not listed. */
export const PRICE_HISTORY_SHOWN = 30;

/** One change of the price sheet: a whole number of UZS per purchase unit, or null to clear the price. */
export type PriceChange = { id: string; price: number | null };

/**
 * A price typed on the sheet: the number, null for an empty field, or "invalid" (not a whole number, zero, or above
 * the largest price).
 */
export function readPrice(raw: string): number | null | "invalid" {
  const price = readWholeNumber(raw);
  if (price === "invalid") return price;
  if (price !== null && (price <= 0 || price > INGREDIENT_LIMITS.priceMax)) return "invalid";
  return price;
}
