import { MAX_CYCLE_DAYS, SLOTS, type Slot } from "@/lib/data/types";
import {
  dayComplete,
  daySlots,
  dishKcal,
  fitDay,
  isFixedDish,
  levelDishOf,
  placedGrams,
  servedSlots,
  type BoardDishFigures,
  type FitMeal,
  type LevelRecipes,
} from "./menu-board";

// Every day a menu row may be on (1..MAX_CYCLE_DAYS, migrations 0049 and 0052), not only the cycle's current length:
// a level's refit or copy keeps the days a shortened cycle left out, so they come back as they were if the cycle is
// lengthened again.
const DAYS = MAX_CYCLE_DAYS;

/*
 * A calorie level's menu (every cycle day it has rows on) when the level is added or its calories or meals change (docs/plans/calorie-levels.md).
 * Plain module without server or client imports: the level actions (levels.ts), the Programs page (the "filled from"
 * line) and the plain tests (e2e/admin-levels.spec.ts) all read it. Built on the menu board's rules (menu-board.ts):
 * the meals a level is served (servedSlots) and the grams of a day (fitDay), so a level filled here reads on the board
 * exactly as one the chef filled and fitted there.
 */

/** One menu row of one level. */
export type LevelMenuRow = { cycle_day: number; slot: Slot; dish_id: string; weight_g: number };

/**
 * What fitting needs of a dish: kcal per 100 g, its default portion in grams and, on a calorie level's recipe copy
 * (migration 0050), its main dish (`base`). A copy's grams are its level's recipe from the kitchen PDF: fitting keeps
 * them (isFixedDish).
 */
export type LevelDish = Pick<BoardDishFigures, "kcal" | "weight" | "base">;

/** The levels by how near their calories are to `kcal`, the nearest first (on a tie, the lower one first). */
export function levelsByNearness<T extends { kcal: number }>(levels: readonly T[], kcal: number): T[] {
  return [...levels].sort((a, b) => Math.abs(a.kcal - kcal) - Math.abs(b.kcal - kcal) || a.kcal - b.kcal);
}

/**
 * The level a new one copies its menu from: the one with the nearest calories (on a tie, the lower one). `exclude` is
 * left out (the level itself). Null when there is none.
 */
export function nearestLevel<T extends { id: string; kcal: number }>(levels: readonly T[], kcal: number, exclude?: string): T | null {
  return levelsByNearness(levels.filter((level) => level.id !== exclude), kcal)[0] ?? null;
}

const key = (day: number, slot: Slot) => `${day}|${slot}`;

function byDaySlot(rows: readonly LevelMenuRow[]): Map<string, LevelMenuRow> {
  const map = new Map<string, LevelMenuRow>();
  for (const row of rows) {
    if (row.cycle_day >= 1 && row.cycle_day <= DAYS && (SLOTS as readonly string[]).includes(row.slot)) {
      map.set(key(row.cycle_day, row.slot), row);
    }
  }
  return map;
}

/**
 * fitDay's view of a row: an unknown dish (or one without calories) keeps the grams it has, and so does a level's recipe
 * copy (isFixedDish), its calories counted.
 */
function fitMeal(row: LevelMenuRow, dishes: ReadonlyMap<string, LevelDish>): FitMeal {
  const dish = dishes.get(row.dish_id);
  const meal: FitMeal = { slot: row.slot, kcal100: dish?.kcal ?? 0, defaultWeight: dish && dish.kcal > 0 ? dish.weight : row.weight_g };
  if (isFixedDish(dish)) meal.fixed = row.weight_g;
  return meal;
}

/**
 * Grams of every day of a level for `kcal` and `meals`. `skipped`: "day|slot" of the level's skips (menu_skips, the
 * board's per-level tick), the ones its count still serves.
 *
 * - `reslot` false (only the calories changed): each day keeps its meals, as the board's "Fit grams" does (daySlots: a
 *   meal the count would not serve but that has a dish stays, a skipped meal stays out).
 * - `reslot` true (a new level, or the meal count changed): each day gets the meals servedSlots(meals) gives less its
 *   skips, each with the level's own dish when it has one there, else `source`'s dish of that day and meal; a meal the
 *   count no longer serves is left out. A meal neither has stays empty, for the chef to fill on the board. A level that
 *   already has a menu (`own` not empty) only gets new meals on the days it serves: a day it left empty stays empty. The level's own dish in a
 *   meal the count serves always stays, skipped or not (a dish wins).
 *
 * Days without a dish stay empty. Rows come back by day and meal.
 */
export function fitLevelMenu(
  own: readonly LevelMenuRow[],
  source: readonly LevelMenuRow[],
  dishes: ReadonlyMap<string, LevelDish>,
  kcal: number,
  meals: number,
  reslot: boolean,
  skipped: ReadonlySet<string> = new Set(),
): LevelMenuRow[] {
  const mine = byDaySlot(own);
  const theirs = byDaySlot(source);
  const result: LevelMenuRow[] = [];
  for (let day = 1; day <= DAYS; day++) {
    const present = SLOTS.filter((slot) => mine.has(key(day, slot)));
    if (reslot && mine.size > 0 && present.length === 0) continue;
    const skips = SLOTS.filter((slot) => skipped.has(key(day, slot)));
    // A dish wins over a skip (0046): a meal the count serves keeps the level's own dish even where it is skipped.
    const served = servedSlots(meals);
    const slots = reslot
      ? daySlots(meals, present.filter((slot) => served.includes(slot)), skips)
      : daySlots(meals, present, skips);
    const rows = slots
      .map((slot) => mine.get(key(day, slot)) ?? (reslot ? theirs.get(key(day, slot)) : undefined))
      .filter((row): row is LevelMenuRow => row !== undefined);
    if (rows.length === 0) continue;
    // The dishes aim at the day's target less the drinks, as the board's "Fit grams" (dishKcal).
    const grams = fitDay(dishKcal(kcal), rows.map((row) => fitMeal(row, dishes)), slots);
    for (const row of rows) {
      result.push({ cycle_day: day, slot: row.slot, dish_id: row.dish_id, weight_g: grams[row.slot] ?? row.weight_g });
    }
  }
  return result;
}

/**
 * One menu out of several levels' menus, the nearest level's first: each day and meal from the first that has a dish
 * there. So a meal the nearest level is not served comes from the nearest one that is.
 */
export function firstWithDish(menus: readonly (readonly LevelMenuRow[])[]): LevelMenuRow[] {
  const merged = new Map<string, LevelMenuRow>();
  for (const menu of menus) {
    for (const [at, row] of byDaySlot(menu)) if (!merged.has(at)) merged.set(at, row);
  }
  return [...merged.values()];
}

/**
 * Whether a level of `meals` meals a day has a dish in every meal it needs (dayComplete) on every day of the current
 * cycle (`cycleDays`; days a shortened cycle left out do not count).
 */
export function menuComplete(rows: readonly LevelMenuRow[], skips: readonly LevelSkip[], meals: number, cycleDays: number): boolean {
  for (let day = 1; day <= cycleDays; day++) {
    const on = (list: readonly LevelSkip[]) => list.filter((item) => item.cycle_day === day).map((item) => item.slot);
    if (!dayComplete(meals, on(rows), on(skips))) return false;
  }
  return true;
}

/**
 * Another level's rows as `levelId` (of `kcal` and `meals`) may hold them, before they fill its menu: a level's recipe
 * copy goes only on its own level (check_menu_dish, dish_wrong_level), so each dish becomes this level's own copy of it,
 * else the main dish, as on the board (levelDishOf). A dish that changed starts at the grams the board gives it
 * (placedGrams: a copy its own portion, which fitting keeps; a main dish its share, which fitting then moves).
 */
export function rowsForLevel(
  source: readonly LevelMenuRow[],
  recipes: LevelRecipes,
  levelId: string,
  kcal: number,
  meals: number,
): LevelMenuRow[] {
  return source.map((row) => {
    const dish_id = levelDishOf(row.dish_id, levelId, recipes);
    const dish = recipes.dishes.get(dish_id);
    if (dish_id === row.dish_id || !dish) return { ...row, dish_id };
    return { ...row, dish_id, weight_g: Number(placedGrams(row.slot, servedSlots(meals), kcal, dish)) };
  });
}

/**
 * How much of a level's menu (`rows`: the days to count, the current cycle's) is its own recipes, whose portions a new calorie count does not move: "all" (nothing was
 * re-fitted), "some", or "none" (every dish is a main dish, or the menu is empty).
 */
export function ownRecipeShare(rows: readonly LevelMenuRow[], dishes: ReadonlyMap<string, LevelDish>): "all" | "some" | "none" {
  const own = rows.filter((row) => isFixedDish(dishes.get(row.dish_id))).length;
  if (own === 0) return "none";
  return own === rows.length ? "all" : "some";
}

/** A day and meal a level does not get (menu_skips). */
export type LevelSkip = { cycle_day: number; slot: Slot };

/** The skips of `skips` on meals a level of `meals` meals a day is served (the ones a meal count change keeps). */
export function skipsWithin(skips: readonly LevelSkip[], meals: number): LevelSkip[] {
  const byCount = servedSlots(meals);
  return skips.filter((skip) => skip.cycle_day >= 1 && skip.cycle_day <= DAYS && byCount.includes(skip.slot));
}

/**
 * A new level's 30 days, from the source level's dishes (same dish per day and meal; as the new level may hold them,
 * rowsForLevel), fitted to its calories, and the source's skips on the meals the new level is served (a meal the program
 * leaves out that day stays out for it too).
 */
export function menuForNewLevel(
  source: readonly LevelMenuRow[],
  dishes: ReadonlyMap<string, LevelDish>,
  kcal: number,
  meals: number,
  sourceSkips: readonly LevelSkip[] = [],
): { rows: LevelMenuRow[]; skips: LevelSkip[] } {
  const skips = skipsWithin(sourceSkips, meals);
  const rows = fitLevelMenu([], source, dishes, kcal, meals, true, new Set(skips.map((skip) => key(skip.cycle_day, skip.slot))));
  const filled = new Set(rows.map((row) => key(row.cycle_day, row.slot)));
  return { rows, skips: skips.filter((skip) => !filled.has(key(skip.cycle_day, skip.slot))) };
}

/**
 * A level's 30 days after its calories or meals changed. A changed meal count re-slots the days (new meals from
 * `source`, as this level may hold them: rowsForLevel; meals no longer served left out); calories alone only re-fit the
 * grams. The level's own recipe copies keep theirs either way. `skips`: the level's own; those on meals the count no
 * longer serves are ignored (the database drops them, 0046 program_variants_prune_skips).
 */
export function refitLevel(
  rows: readonly LevelMenuRow[],
  dishes: ReadonlyMap<string, LevelDish>,
  kcal: number,
  meals: number,
  {
    source = [],
    mealsChanged = false,
    skips = [],
  }: {
    source?: readonly LevelMenuRow[];
    mealsChanged?: boolean;
    skips?: readonly LevelSkip[];
  } = {},
): LevelMenuRow[] {
  const kept = skipsWithin(skips, meals);
  return fitLevelMenu(rows, source, dishes, kcal, meals, mealsChanged, new Set(kept.map((skip) => key(skip.cycle_day, skip.slot))));
}

/** What to write to go from `before` to `after`: the rows that are new or differ, and the rows that go. */
export function menuChanges(
  before: readonly LevelMenuRow[],
  after: readonly LevelMenuRow[],
): { upsert: LevelMenuRow[]; remove: LevelMenuRow[] } {
  const was = byDaySlot(before);
  const now = byDaySlot(after);
  const upsert = [...now.values()].filter((row) => {
    const old = was.get(key(row.cycle_day, row.slot));
    return !old || old.dish_id !== row.dish_id || old.weight_g !== row.weight_g;
  });
  const remove = [...was.values()].filter((row) => !now.has(key(row.cycle_day, row.slot)));
  return { upsert, remove };
}
