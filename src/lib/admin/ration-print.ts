import { storedLocale, type Locale } from "@/i18n/config";
import { MAX_CYCLE_DAYS, portionNutrition, SLOTS, type Dish, type MenuItem, type Nutrition, type Slot } from "@/lib/data/types";
import type { CardNutritionState, DishNutrition } from "./nutrition";
import type { Names } from "./tech-cards";

/*
 * The ration print (docs/plans/ingredient-catalogue-program-cards.md, slice 4; /menu/print): one calorie level's menu
 * for a cycle day, or seven days from it, as a day sheet for the kitchen or as container labels for customers. Pure and
 * not server-only, so the rules are the same wherever they are read.
 *
 * Every number is the dish's stored value per 100 g × the slot's grams, rounded as the menu editor and the public site
 * round them (portionNutrition and the day's sum of src/lib/data/types.ts), so the paper says what the site says. A dish
 * on "from the card" whose card cannot be calculated has no numbers ("—" and the reason, never 0); one still typed by
 * hand is marked so. No money anywhere: every staff role may print it.
 */

export const PRINT_VIEWS = ["sheet", "labels"] as const;
export type PrintView = (typeof PRINT_VIEWS)[number];

/** One day, or a week from the chosen cycle day. */
export const PRINT_RANGES = [1, 7] as const;
export type PrintRange = (typeof PRINT_RANGES)[number];

/** A dish's composition (public.dish_compositions, migration 0035): food ingredients only, heaviest first. */
export type DishComposition = {
  /** none: no tech card; empty: a card without a line of food; ok: items. */
  state: "none" | "empty" | "ok";
  items: (Names & { ingredientId: string })[];
  /** Items in pieces without a piece weight: placed last, so the order is approximate. */
  unordered: number;
};

export type PrintParams = { variantId: string | null; day: number; days: PrintRange; view: PrintView; lang: Locale };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * The address's choices, each with its default: day 1, one day, the day sheet, the panel's language for labels.
 * `cycleDays`: the menu cycle's length (a day past it is day 1); MAX_CYCLE_DAYS when it is not known yet.
 */
export function parsePrintParams(
  query: Record<string, string | string[] | undefined>,
  panelLocale: Locale,
  cycleDays: number = MAX_CYCLE_DAYS,
): PrintParams {
  const day = Number(one(query.day));
  const days = Number(one(query.days));
  const view = one(query.view);
  const lang = one(query.lang);
  return {
    variantId: one(query.variant) ?? null,
    day: Number.isInteger(day) && day >= 1 && day <= cycleDays ? day : 1,
    days: days === 7 ? 7 : 1,
    view: view === "labels" ? "labels" : "sheet",
    lang: storedLocale(lang) ?? panelLocale,
  };
}

/** The address of the print with some choices changed. */
export function printHref(params: PrintParams & { variantId: string }, change: Partial<PrintParams> = {}): string {
  const p = { ...params, ...change };
  const search = new URLSearchParams({ variant: p.variantId ?? "", day: String(p.day) });
  if (p.days !== 1) search.set("days", String(p.days));
  if (p.view !== "sheet") search.set("view", p.view);
  search.set("lang", p.lang);
  return `/menu/print?${search.toString()}`;
}

/** The cycle days printed: `count` days from `day`, round a cycle of `length` days (28, 29, 30, 1, … for 30). */
export function cycleDays(day: number, count: number, length: number): number[] {
  return Array.from({ length: count }, (_, i) => ((day - 1 + i) % length) + 1);
}

/** Why a meal has no numbers: the card's state and its counts, for nutritionReason. */
export type UnknownNutrition = { state: CardNutritionState; missingNutrition: number; missingPiece: number };

export type PrintMeal = {
  slot: Slot;
  dish: Dish;
  weightG: number;
  /** Per portion, as the site shows it; null when unknown (never 0). */
  nutrition: Nutrition | null;
  /** Set when `nutrition` is null. */
  unknown: UnknownNutrition | null;
  /** The numbers are typed in the dish form, not calculated from the card. */
  byHand: boolean;
  composition: DishComposition;
};

export type PrintDay = {
  day: number;
  meals: PrintMeal[];
  /** The day's sum, or null while any meal's numbers are unknown. */
  total: Nutrition | null;
  unknownMeals: number;
};

const NO_COMPOSITION: DishComposition = { state: "none", items: [], unordered: 0 };

/**
 * One meal's figures. A dish typed by hand prints its stored numbers. A dish on "from the card" prints them while its
 * card can be calculated (the database keeps them equal to the card's then); otherwise it has none.
 */
export function mealNutrition(
  dish: Dish,
  weightG: number,
  card: DishNutrition | undefined,
): { nutrition: Nutrition | null; unknown: UnknownNutrition | null; byHand: boolean } {
  if (dish.nutrition_from_card !== true) return { nutrition: portionNutrition(dish, weightG), unknown: null, byHand: true };
  if (card?.state === "ok") return { nutrition: portionNutrition(dish, weightG), unknown: null, byHand: false };
  return {
    nutrition: null,
    unknown: { state: card?.state ?? "none", missingNutrition: card?.missingNutrition ?? 0, missingPiece: card?.missingPiece ?? 0 },
    byHand: false,
  };
}

/** The printed days: each day's meals in slot order (breakfast … dinner) with their figures and composition. */
export function buildPrintDays(input: {
  days: number[];
  menu: MenuItem[];
  dishes: Map<string, Dish>;
  nutrition: Map<string, DishNutrition>;
  compositions: Map<string, DishComposition>;
}): { days: PrintDay[]; missingDishes: number } {
  let missingDishes = 0;
  const days = input.days.map((day): PrintDay => {
    const meals: PrintMeal[] = [];
    for (const slot of SLOTS) {
      const item = input.menu.find((m) => m.cycle_day === day && m.slot === slot);
      if (!item) continue;
      const dish = input.dishes.get(item.dish_id);
      if (!dish) {
        missingDishes += 1;
        continue;
      }
      meals.push({
        slot,
        dish,
        weightG: item.weight_g,
        ...mealNutrition(dish, item.weight_g, input.nutrition.get(dish.id)),
        composition: input.compositions.get(dish.id) ?? NO_COMPOSITION,
      });
    }
    const unknownMeals = meals.filter((meal) => meal.nutrition === null).length;
    const total =
      meals.length === 0 || unknownMeals > 0
        ? null
        : meals.reduce<Nutrition>(
            (sum, meal) => ({
              kcal: sum.kcal + meal.nutrition!.kcal,
              protein: sum.protein + meal.nutrition!.protein,
              fat: sum.fat + meal.nutrition!.fat,
              carbs: sum.carbs + meal.nutrition!.carbs,
            }),
            { kcal: 0, protein: 0, fat: 0, carbs: 0 },
          );
    return { day, meals, total, unknownMeals };
  });
  return { days, missingDishes };
}

/** Within ±5 % of the level's target, as the menu editor judges a day. */
export function withinTarget(kcal: number, target: number): boolean {
  return Math.abs(kcal - target) <= target * 0.05;
}
