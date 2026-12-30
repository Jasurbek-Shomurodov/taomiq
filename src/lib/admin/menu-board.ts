import { DEFAULT_CYCLE_DAYS, DRINKS_KCAL_PER_DAY, SLOTS, withDrinks, type Slot } from "@/lib/data/types";

export { DRINKS_KCAL_PER_DAY };

/*
 * The menu day board (docs/plans/menu-day-board.md, slice 1): one dish per program and meal, grams per calorie level.
 * Plain module without server or client imports: the board (menu/DayBoard.tsx), its page and the plain tests
 * (e2e/admin-menu-board.spec.ts) all read it.
 *
 * The gram rule is the one the menu was built with (docs/plans/dietitian-menu.md): each meal takes a share of the
 * day's calories, a portion stays inside its meal's limits, and grams move in 5 g steps.
 */

/** Grams move in steps of this many. */
export const STEP_G = 5;

/** The calories a level's dishes aim at: its day's target less the drinks. */
export const dishKcal = (levelKcal: number): number => Math.max(0, levelKcal - DRINKS_KCAL_PER_DAY);

/** Shares of the day's calories, in percent, of a five-meal day. */
const SHARES_FIVE: Partial<Record<Slot, number>> = { breakfast: 25, snack1: 10, lunch: 30, snack2: 12, dinner: 23 };

/** A four-meal day (no second snack) has its own shares. */
const SHARES_FOUR: Partial<Record<Slot, number>> = { breakfast: 27, snack1: 13, lunch: 35, dinner: 25 };

/** Six, seven and eight meals a day (docs/plans/eight-meals.md): each count's day has its own shares. */
const SHARES_SIX: Partial<Record<Slot, number>> = { breakfast: 20, snack1: 10, lunch: 25, snack2: 12, dinner: 20, snack3: 13 };
const SHARES_SEVEN: Partial<Record<Slot, number>> = {
  breakfast: 17,
  breakfast2: 10,
  snack1: 9,
  lunch: 23,
  snack2: 11,
  dinner: 18,
  snack3: 12,
};
const SHARES_EIGHT: Record<Slot, number> = {
  breakfast: 15,
  breakfast2: 9,
  snack1: 8,
  lunch: 19,
  snack2: 9,
  lunch2: 15,
  dinner: 15,
  snack3: 10,
};

/** The days with shares of their own; any other set of meals scales one of them to 100 (mealShares). */
const SHARE_TABLES: readonly Partial<Record<Slot, number>>[] = [SHARES_EIGHT, SHARES_SEVEN, SHARES_SIX, SHARES_FIVE, SHARES_FOUR];

/** Smallest and largest portion of a meal, in grams. */
export const PORTION_LIMITS: Record<Slot, readonly [number, number]> = {
  breakfast: [150, 450],
  breakfast2: [120, 450],
  snack1: [120, 450],
  lunch: [200, 650],
  snack2: [120, 450],
  lunch2: [200, 650],
  dinner: [200, 650],
  snack3: [120, 450],
};

/** Breakfast, lunch and dinner are the same for every program by default; the snacks and the other meals differ per program. */
export const SHARED_SLOTS: readonly Slot[] = ["breakfast", "lunch", "dinner"];

/**
 * The five meals the board and a program's 30 days always show (a level that gets fewer shows them as not served).
 * The second breakfast, the second lunch and the evening snack show only where a level gets them (shownSlots).
 */
export const BASE_SLOTS: readonly Slot[] = ["breakfast", "snack1", "lunch", "snack2", "dinner"];

/** The meals past breakfast, lunch and dinner, in the order a growing meal count adds them: 4 → snack1 … 8 → lunch2. */
const ADDED_BY_COUNT: readonly Slot[] = ["snack1", "snack2", "snack3", "breakfast2", "lunch2"];

const inOrder = (slots: Iterable<Slot>): Slot[] => {
  const set = new Set(slots);
  return SLOTS.filter((slot) => set.has(slot));
};

/**
 * The meals a calorie level is served, by its meal count (private.served_slots, migration 0048, says the same): three
 * or fewer → breakfast, lunch and dinner; four → + the first snack; five → + the second snack; six → + the evening
 * snack; seven → + the second breakfast; eight or more → + the second lunch. A slot the level already has a dish in
 * (`present`) is served whatever the count says.
 */
export function servedSlots(mealsPerDay: number, present: Iterable<Slot> = []): Slot[] {
  const extra = Math.max(0, Math.min(ADDED_BY_COUNT.length, Math.floor(mealsPerDay) - 3));
  const base: Slot[] = ["breakfast", "lunch", "dinner", ...ADDED_BY_COUNT.slice(0, Number.isFinite(extra) ? extra : 0)];
  return inOrder([...base, ...present]);
}

/**
 * The meals to show for these levels, in time order: the five of BASE_SLOTS, and each other meal a level's count
 * serves or that has a dish (`present`). The board shows them for every program at once (its rows line up across the
 * cards), the 30 days for one program.
 */
export function shownSlots(levels: Iterable<{ mealsPerDay: number }>, present: Iterable<Slot> = []): Slot[] {
  const shown = new Set<Slot>([...BASE_SLOTS, ...present]);
  for (const level of levels) for (const slot of servedSlots(level.mealsPerDay)) shown.add(slot);
  return inOrder(shown);
}

/**
 * The meals a level needs on one day of the cycle (docs/plans/calorie-levels.md, slice 3): the meals its count serves
 * (servedSlots) less the ones `skipped` that day (menu_skips, migration 0046: the board's per-level tick), plus every meal
 * it has a dish in (`present`). A needed meal without a dish is a meal still to fill. The board, the day grid, the 30
 * days, a level's re-fit, the site's full day and the database (private.menu_day_full) all count a day's meals this way.
 */
export function daySlots(mealsPerDay: number, present: Iterable<Slot>, skipped: Iterable<Slot> = []): Slot[] {
  const have = new Set(present);
  const skip = new Set(skipped);
  const byCount = servedSlots(mealsPerDay);
  return SLOTS.filter((slot) => have.has(slot) || (!skip.has(slot) && byCount.includes(slot)));
}

/** Whether a level's day is complete: every meal it needs (daySlots) has a dish. */
export function dayComplete(mealsPerDay: number, present: Iterable<Slot>, skipped: Iterable<Slot> = []): boolean {
  const have = new Set(present);
  return daySlots(mealsPerDay, have, skipped).every((slot) => have.has(slot));
}

/**
 * Each meal's share of the day, in percent, for the set of meals of a day (adds up to 100). A day of four (without the
 * second snack), five, six, seven or eight meals as a count serves them has its own shares; any other set scales the
 * five-meal shares to 100 when all its meals are among those five (as before eight meals), else the eight-meal shares.
 */
export function mealShares(slots: Iterable<Slot>): Partial<Record<Slot, number>> {
  const set = inOrder(slots);
  const table = SHARE_TABLES.find((shares) => {
    const keys = Object.keys(shares);
    return keys.length === set.length && set.every((slot) => shares[slot] !== undefined);
  });
  if (table) return { ...table };
  const from = set.every((slot) => SHARES_FIVE[slot] !== undefined) ? SHARES_FIVE : SHARES_EIGHT;
  const sum = set.reduce((total, slot) => total + (from[slot] ?? 0), 0);
  return Object.fromEntries(set.map((slot) => [slot, sum > 0 ? ((from[slot] ?? 0) * 100) / sum : 0]));
}

const clamp = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, value));
const toStep = (grams: number) => Math.round(grams / STEP_G) * STEP_G;

/**
 * The grams of one meal from its share of the level's calories: `targetKcal` × share ÷ the dish's kcal per 100 g,
 * rounded to 5 g and kept inside the meal's limits. `slots` are the meals of the level's day (the meal itself is
 * counted in). A dish without calories keeps its default portion.
 */
export function sharePortion(slot: Slot, slots: Iterable<Slot>, targetKcal: number, kcal100: number, defaultWeight = 0): number {
  if (!(kcal100 > 0)) return Math.max(0, Math.round(defaultWeight));
  const share = mealShares([...slots, slot])[slot] ?? 0;
  return clamp(toStep((targetKcal * share) / kcal100), PORTION_LIMITS[slot]);
}

/**
 * One meal of a day for fitDay: its slot, its dish's kcal per 100 g and its default portion. `fixed`: the grams the
 * meal keeps (a level's recipe copy): counted in the day, never moved.
 */
export type FitMeal = { slot: Slot; kcal100: number; defaultWeight: number; fixed?: number };

/**
 * Grams for the filled meals of a day. `daySlots` are all the meals the day is served (default: the filled ones, a
 * full day); `targetKcal` is the whole day's target. The filled meals aim at their part of it: target × the filled
 * meals' shares ÷ the day's shares (the day's shares add up to 100), so a meal chosen later still fits without pushing
 * the day over. Each meal starts from its share of the whole day (sharePortion over `daySlots`), then single meals move
 * by 5 g, inside their limits, while a move brings the total closer to that part. The total ends within half a step of
 * it unless the limits stop it. Dishes without calories keep their default portion and are never moved; a meal with
 * `fixed` grams (a level's recipe copy) keeps them, its calories counted, and the other meals move around it.
 */
export function fitDay(targetKcal: number, meals: FitMeal[], daySlots: Iterable<Slot> = meals.map((meal) => meal.slot)): Partial<Record<Slot, number>> {
  const slots = inOrder([...daySlots, ...meals.map((meal) => meal.slot)]);
  const shares = mealShares(slots);
  const filledShare = meals.reduce((sum, meal) => sum + (shares[meal.slot] ?? 0), 0);
  const target = (targetKcal * filledShare) / 100;
  const grams = meals.map((meal) =>
    meal.fixed !== undefined ? meal.fixed : sharePortion(meal.slot, slots, targetKcal, meal.kcal100, meal.defaultWeight),
  );
  let total = meals.reduce((sum, meal, i) => sum + (Math.max(0, meal.kcal100) * grams[i]) / 100, 0);

  // At most one step per gram of the widest range: always ends, long before this.
  for (let guard = 0; guard < 2000; guard++) {
    const gap = Math.abs(total - target);
    let best: { i: number; step: number; gap: number } | null = null;
    meals.forEach((meal, i) => {
      if (!(meal.kcal100 > 0) || meal.fixed !== undefined) return;
      for (const step of [STEP_G, -STEP_G]) {
        const next = grams[i] + step;
        const [low, high] = PORTION_LIMITS[meal.slot];
        if (next < low || next > high) continue;
        const after = Math.abs(total + (meal.kcal100 * step) / 100 - target);
        if (after < gap - 1e-9 && (!best || after < best.gap - 1e-9)) best = { i, step, gap: after };
      }
    });
    if (!best) break;
    const { i, step } = best;
    grams[i] += step;
    total += (meals[i].kcal100 * step) / 100;
  }
  return Object.fromEntries(meals.map((meal, i) => [meal.slot, grams[i]]));
}

/**
 * How close two days serving the same dish may be before they count as a repeat, in a cycle of `length` days
 * (docs/plans/menu-cycle-length.md): 10 days, or half the cycle when that is shorter (in a 10-day cycle a dish may come
 * back 5 days later). A cycle of 3 days or fewer has no rule: 0, nothing is flagged.
 */
export function repeatWindow(length: number): number {
  return length <= 3 ? 0 : Math.min(10, Math.floor(length / 2));
}

/**
 * Whether a dish served on `days` of the cycle is on the menu less than `within` days from `day` (the cycle of `length`
 * days wraps). A dish that returns exactly `within` days later is allowed: the menu's rule (docs/plans/dietitian-menu.md).
 */
export function servedNear(
  days: readonly number[],
  day: number,
  length: number = DEFAULT_CYCLE_DAYS,
  within: number = repeatWindow(length),
): boolean {
  return days.some((other) => other !== day && cycleDistance(other, day, length) < within);
}

// ---------- the board's state ----------

export type BoardLevel = { id: string; kcal: number; mealsPerDay: number };
/**
 * `active`: the program is sold; only active programs are ticked by default in the picker's "also put in". `slug`: for
 * its links (cycleHref), when known.
 */
export type BoardProgram = { id: string; slug?: string; name: string; color: string; active: boolean; levels: BoardLevel[] };

/** A menu_items row of the day as the board reads and saves it. */
export type BoardRow = { variant_id: string; slot: Slot; dish_id: string; weight_g: number };

/** A menu_skips row of the day (migration 0046): a meal the level's count serves but the level does not get that day. */
export type BoardSkip = { variant_id: string; slot: Slot };

/**
 * One meal of one program. `dish` is the dish of every level; when a level takes its own dish (slice 3 of
 * calorie-levels, or old data) `dish` is null and `mixed` has each level's dish. `served` per level: whether the level
 * gets the meal (the board's tick; daySlots with the day's skips when the day is loaded). `grams` per level as typed:
 * always "" for a level that does not get the meal.
 */
export type BoardCell = {
  dish: string | null;
  mixed: Record<string, string | null> | null;
  grams: Record<string, string>;
  served: Record<string, boolean>;
};

/** The day: per program id, per meal. */
export type Board = Record<string, Record<Slot, BoardCell>>;

/**
 * The dish numbers the board needs. `base`: set on a calorie level's recipe copy (migration 0050), its main dish. A
 * copy's grams are its level's recipe from the kitchen PDF (its card's yield): fitting never moves them (isFixedDish).
 */
export type BoardDishFigures = { kcal: number; protein: number; fat: number; carbs: number; weight: number; base?: string | null };

/** Whether fitting leaves a dish's grams as they are: a level's recipe copy. Typing its grams by hand still works. */
export const isFixedDish = (dish: Pick<BoardDishFigures, "base"> | undefined): boolean => !!dish?.base;

/**
 * The calorie levels' own recipes (migration 0050): every dish's figures, a dish's main dish (`mainOf`: a copy's `base`,
 * else the dish itself) and the copy of a main dish that a level is given (`copyFor`; null: it has none, or its copy is
 * switched off or archived). Everything that places a dish on the board goes through it (levelDishOf), so a level that
 * has its own recipe of a dish never gets the main dish. The save checks the same (menu-actions.ts).
 */
export type LevelRecipes = {
  dishes: ReadonlyMap<string, BoardDishFigures>;
  mainOf: (id: string) => string;
  copyFor: (mainId: string, levelId: string) => string | null;
};

/** No level has a recipe of its own: every level gets the dish chosen. */
const NO_RECIPES: LevelRecipes = { dishes: new Map(), mainOf: (id) => id, copyFor: () => null };

/** LevelRecipes of the board's dishes. `level`: a copy's calorie level; `active`: switched on and not archived. */
export function levelRecipesOf(
  dishes: Iterable<BoardDishFigures & { id: string; level?: string | null; active: boolean }>,
): LevelRecipes {
  const list = [...dishes];
  const byId = new Map(list.map((dish) => [dish.id, dish]));
  const copies = new Map(list.filter((dish) => dish.base && dish.level && dish.active).map((dish) => [`${dish.base}|${dish.level}`, dish.id]));
  return {
    dishes: byId,
    mainOf: (id) => byId.get(id)?.base ?? id,
    copyFor: (mainId, levelId) => copies.get(`${mainId}|${levelId}`) ?? null,
  };
}

/**
 * The dish a level is given when `dishId` is put in its meal: its own copy of that dish (switched on, not archived), else
 * the main dish.
 */
export const levelDishOf = (dishId: string, levelId: string, { mainOf, copyFor }: LevelRecipes): string =>
  copyFor(mainOf(dishId), levelId) ?? mainOf(dishId);

/**
 * Saved rows as the board shows them: a row still on a main dish its level has its own copy of (saved before the copy was
 * there) reads as that copy at its own portion; every other row as it is. The next save of the day writes them so.
 */
export function levelRows(rows: readonly BoardRow[], recipes: LevelRecipes): BoardRow[] {
  return rows.map((row) => {
    if (recipes.mainOf(row.dish_id) !== row.dish_id) return row;
    const copy = recipes.copyFor(row.dish_id, row.variant_id);
    const figures = copy ? recipes.dishes.get(copy) : undefined;
    return copy && figures ? { ...row, dish_id: copy, weight_g: Math.round(figures.weight) } : row;
  });
}

/** A cell's dish and `mixed` from each level's dish: one dish when they are all the same one. */
function dishesOf(perLevel: Record<string, string | null>): Pick<BoardCell, "dish" | "mixed"> {
  const distinct = new Set(Object.values(perLevel));
  return distinct.size <= 1 ? { dish: [...distinct][0] ?? null, mixed: null } : { dish: null, mixed: perLevel };
}

/**
 * The grams a dish gets when it is put in a level's meal: a level's recipe copy its own portion (the kitchen PDF's, as
 * isFixedDish), any other dish the meal's share of the level's calories. `slots`: the meals of the level's day.
 */
export const placedGrams = (slot: Slot, slots: Iterable<Slot>, levelKcal: number, dish: BoardDishFigures): string =>
  String(isFixedDish(dish) ? Math.round(dish.weight) : sharePortion(slot, slots, levelKcal, dish.kcal, dish.weight));

/** An empty meal: no dish, no grams, and each level gets it as its meal count says. */
const emptyCell = (program: BoardProgram, slot: Slot): BoardCell => ({
  dish: null,
  mixed: null,
  grams: Object.fromEntries(program.levels.map((level) => [level.id, ""])),
  served: Object.fromEntries(program.levels.map((level) => [level.id, servedSlots(level.mealsPerDay).includes(slot)])),
});

/** Five empty meals of a program. */
export function emptyCells(program: BoardProgram): Record<Slot, BoardCell> {
  return Object.fromEntries(SLOTS.map((slot) => [slot, emptyCell(program, slot)])) as Record<Slot, BoardCell>;
}

/**
 * A program's meals on the board. A program or level that arrived after the board was built (a refresh keeps the
 * board's state) has no cells or grams yet: it reads as empty.
 */
export function programCells(board: Board, program: BoardProgram): Record<Slot, BoardCell> {
  return board[program.id] ?? emptyCells(program);
}

/**
 * The meals the board shows for the day, for every program at once so the rows line up across the cards: the five,
 * and each other meal a level's count serves or a program has a dish in (shownSlots).
 */
export function boardSlots(programs: readonly BoardProgram[], board: Board): Slot[] {
  const withDish = programs.flatMap((program) => {
    const cells = programCells(board, program);
    return SLOTS.filter((slot) => cells[slot].dish !== null || cells[slot].mixed !== null);
  });
  return shownSlots(programs.flatMap((program) => program.levels), withDish);
}

/**
 * The board of a day from its menu_items and menu_skips rows. A level without a row in a meal takes the meal's dish when
 * the others hold one dish: with `recipes`, its own copy of it, never another level's. A row on a main dish its level has
 * a copy of reads as the copy (levelRows).
 */
export function buildBoard(
  programs: BoardProgram[],
  savedRows: readonly BoardRow[],
  skips: readonly BoardSkip[] = [],
  recipes: LevelRecipes = NO_RECIPES,
): Board {
  const rows = levelRows(savedRows, recipes);
  const board: Board = {};
  for (const program of programs) {
    const cells = {} as Record<Slot, BoardCell>;
    const served = new Map(
      program.levels.map((level) => [
        level.id,
        daySlots(
          level.mealsPerDay,
          rows.filter((row) => row.variant_id === level.id).map((row) => row.slot),
          skips.filter((skip) => skip.variant_id === level.id).map((skip) => skip.slot),
        ),
      ]),
    );
    for (const slot of SLOTS) {
      const cell = emptyCell(program, slot);
      for (const level of program.levels) cell.served[level.id] = served.get(level.id)?.includes(slot) ?? false;
      const perLevel: Record<string, string | null> = {};
      for (const level of program.levels) {
        const row = rows.find((r) => r.variant_id === level.id && r.slot === slot);
        perLevel[level.id] = row?.dish_id ?? null;
        if (row) cell.grams[level.id] = String(row.weight_g);
      }
      const present = Object.values(perLevel).filter((id): id is string => id !== null);
      const mains = new Set(present.map(recipes.mainOf));
      if (mains.size === 1) {
        // Only a level without a row is given a dish here.
        const [main] = mains;
        for (const level of program.levels) perLevel[level.id] ??= levelDishOf(main, level.id, recipes);
        Object.assign(cell, dishesOf(perLevel));
      } else if (mains.size > 1) cell.mixed = perLevel;
      cells[slot] = cell;
    }
    board[program.id] = cells;
  }
  return board;
}

/** The dish a level gets in a cell (null: none). */
export function cellDish(cell: BoardCell, levelId: string): string | null {
  return cell.mixed ? (cell.mixed[levelId] ?? null) : cell.dish;
}

/**
 * The one dish a cell shows: its dish, or in a mixed cell the main dish (`mainOf`) every level's dish belongs to, when
 * there is one (each level's recipe copy of one dish, migration 0050); null when empty or truly different per level.
 * The cell keeps each level's own dish for the save: only what it shows is one dish.
 */
export function shownCellDish(cell: BoardCell, mainOf: (id: string) => string = (id) => id): string | null {
  if (!cell.mixed) return cell.dish;
  const mains = new Set(Object.values(cell.mixed).filter((id): id is string => id !== null).map(mainOf));
  return mains.size === 1 ? [...mains][0] : null;
}

/**
 * Whether a level gets a meal. A level the board was not built with (it arrived with a refresh; its rows and skips are
 * not known here) gets an empty meal as its count says, and no meal that already has a dish: the board then writes
 * neither a row nor a skip for it.
 */
export function isServed(cell: BoardCell, level: BoardLevel, slot: Slot): boolean {
  return cell.served?.[level.id] ?? (cell.dish === null && cell.mixed === null && servedSlots(level.mealsPerDay).includes(slot));
}

const servedMap = (cell: BoardCell, program: BoardProgram, slot: Slot): Record<string, boolean> =>
  Object.fromEntries(program.levels.map((level) => [level.id, isServed(cell, level, slot)]));

/** Grams as typed ("250", "250,5"); NaN when it is not a number. */
export function gramsOf(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? Number.NaN : Number(trimmed.replace(",", "."));
}

/** Whether a level has a portion in a cell: it gets the meal, a dish and grams typed. */
const hasPortion = (cell: BoardCell, levelId: string) =>
  cell.served?.[levelId] !== false && cellDish(cell, levelId) !== null && (cell.grams[levelId] ?? "").trim() !== "";

/**
 * The day's rows of every level of the board: a row wherever a level has a dish and grams. Grams are rounded to whole
 * grams (NaN stays NaN, for the server to refuse).
 */
export function boardRows(programs: BoardProgram[], board: Board): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const program of programs) {
    const cells = programCells(board, program);
    for (const slot of SLOTS) {
      const cell = cells[slot];
      for (const level of program.levels) {
        const dish = cellDish(cell, level.id);
        if (dish === null || !hasPortion(cell, level.id)) continue;
        const grams = gramsOf(cell.grams[level.id]);
        rows.push({ variant_id: level.id, slot, dish_id: dish, weight_g: Number.isFinite(grams) ? Math.round(grams) : Number.NaN });
      }
    }
  }
  return rows;
}

/**
 * The day's skips of every level of the board (menu_skips): a meal the level's count serves whose tick is off. A level
 * the board was not built with has none (isServed).
 */
export function boardSkips(programs: BoardProgram[], board: Board): BoardSkip[] {
  const skips: BoardSkip[] = [];
  for (const program of programs) {
    const cells = programCells(board, program);
    for (const level of program.levels) {
      const byCount = servedSlots(level.mealsPerDay);
      for (const slot of SLOTS) {
        if (byCount.includes(slot) && cells[slot].served?.[level.id] === false) skips.push({ variant_id: level.id, slot });
      }
    }
  }
  return skips;
}

/**
 * The saved skips that mean something on the board, as boardSkips gives them back: a level of the board, a meal its
 * count serves now, and no dish there (a dish wins). Others (a meal count changed since) change nothing.
 */
export function liveSkips(programs: BoardProgram[], rows: readonly BoardRow[], skips: readonly BoardSkip[]): BoardSkip[] {
  const meals = new Map(programs.flatMap((program) => program.levels.map((level) => [level.id, level.mealsPerDay] as const)));
  const filled = new Set(rows.map((row) => `${row.variant_id}|${row.slot}`));
  return skips.filter((skip) => {
    const count = meals.get(skip.variant_id);
    return count !== undefined && servedSlots(count).includes(skip.slot) && !filled.has(`${skip.variant_id}|${skip.slot}`);
  });
}

/** The meals a level of a program is served on the board: its ticks (daySlots when the day was loaded). */
export function levelSlots(cells: Record<Slot, BoardCell>, level: BoardLevel): Slot[] {
  return SLOTS.filter((slot) => isServed(cells[slot], level, slot));
}

/**
 * Puts `dishId` in one meal of each of `programIds`, for every level: with `recipes`, a level that has its own recipe
 * copy of the dish gets that copy, the others the main dish (the cell still shows one dish: shownCellDish). A level that
 * already has its dish in the meal keeps its grams; every other level that is served the meal gets its copy's own portion,
 * or with the main dish the meal's share of its calories (placedGrams); a level that does not get the meal stays without
 * (its tick stays). A mixed cell becomes one dish.
 */
export function chooseDish(
  board: Board,
  programs: BoardProgram[],
  programIds: Iterable<string>,
  slot: Slot,
  dishId: string,
  dish: BoardDishFigures,
  recipes: LevelRecipes = NO_RECIPES,
): Board {
  const next: Board = { ...board };
  const ids = new Set(programIds);
  for (const program of programs) {
    if (!ids.has(program.id)) continue;
    const cells = programCells(board, program);
    const perLevel: Record<string, string | null> = {};
    const grams: Record<string, string> = {};
    for (const level of program.levels) {
      const own = levelDishOf(dishId, level.id, recipes);
      const figures = recipes.dishes.get(own) ?? dish;
      perLevel[level.id] = own;
      if (cellDish(cells[slot], level.id) === own && hasPortion(cells[slot], level.id)) {
        grams[level.id] = cells[slot].grams[level.id];
        continue;
      }
      const served = levelSlots(cells, level);
      grams[level.id] = served.includes(slot) ? placedGrams(slot, served, level.kcal, figures) : "";
    }
    next[program.id] = { ...cells, [slot]: { ...dishesOf(perLevel), grams, served: servedMap(cells[slot], program, slot) } };
  }
  return next;
}

/**
 * Puts `dishId` in one meal of one level only (slice 3 of calorie-levels: "a different dish" for a calorie level): the
 * level's own recipe copy of it when it has one (`recipes`). The level gets the meal; its grams stay when it already had this dish, else are placedGrams.
 * The other levels keep their dish and grams. When every level then has the same dish, the meal is one dish again.
 */
export function chooseLevelDish(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  levelId: string,
  dishId: string,
  dish: BoardDishFigures,
  recipes: LevelRecipes = NO_RECIPES,
): Board {
  const level = program.levels.find((l) => l.id === levelId);
  if (!level) return board;
  const cells = programCells(board, program);
  const cell = cells[slot];
  const served = { ...servedMap(cell, program, slot), [levelId]: true };
  const own = levelDishOf(dishId, levelId, recipes);
  const figures = recipes.dishes.get(own) ?? dish;
  const perLevel: Record<string, string | null> = Object.fromEntries(
    program.levels.map((l) => [l.id, l.id === levelId ? own : cellDish(cell, l.id)]),
  );
  const keep = cellDish(cell, levelId) === own && hasPortion(cell, levelId);
  const slots = levelSlots({ ...cells, [slot]: { ...cell, served } }, level);
  const grams = {
    ...cell.grams,
    [levelId]: keep ? cell.grams[levelId] : placedGrams(slot, slots, level.kcal, figures),
  };
  const mains = new Set(Object.values(perLevel).filter((id): id is string => id !== null).map(recipes.mainOf));
  // One dish again when every level that gets the meal has the same one: a level that does not get it is given it too.
  if (mains.size === 1 && Object.entries(perLevel).every(([id, d]) => d !== null || !served[id])) {
    for (const l of program.levels) perLevel[l.id] ??= levelDishOf(own, l.id, recipes);
  }
  return { ...board, [program.id]: { ...cells, [slot]: { ...dishesOf(perLevel), grams, served } } };
}

/**
 * Ticks or unticks one level's meal (slice 3 of calorie-levels). Off: the level's portion goes and the save writes a
 * skip (a meal its count serves) and removes its row. On: the skip goes; the level gets the meal's dish (its own, in a
 * mixed meal; its recipe copy of that dish when it has one) with grams from the meal's share of its calories, and a level without a dish there waits for one (a meal
 * to fill). Other meals keep their grams: "Fit grams" re-fits the level's day.
 */
export function setServed(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  levelId: string,
  on: boolean,
  dishes: ReadonlyMap<string, BoardDishFigures>,
  recipes: LevelRecipes = NO_RECIPES,
): Board {
  const level = program.levels.find((l) => l.id === levelId);
  if (!level) return board;
  const cells = programCells(board, program);
  const cell = cells[slot];
  const served = { ...servedMap(cell, program, slot), [levelId]: on };
  let text = "";
  let placed: Pick<BoardCell, "dish" | "mixed"> = { dish: cell.dish, mixed: cell.mixed };
  if (on) {
    const now = cellDish(cell, levelId);
    const id = now ? levelDishOf(now, levelId, recipes) : null;
    if (id !== now) placed = dishesOf(Object.fromEntries(program.levels.map((l) => [l.id, l.id === levelId ? id : cellDish(cell, l.id)])));
    const dish = id ? dishes.get(id) : undefined;
    const slots = levelSlots({ ...cells, [slot]: { ...cell, served } }, level);
    if (dish) text = placedGrams(slot, slots, level.kcal, dish);
  }
  return { ...board, [program.id]: { ...cells, [slot]: { ...placed, served, grams: { ...cell.grams, [levelId]: text } } } };
}

/** Empties one meal of one program: the dish and grams go; which levels get the meal (the ticks) stays. */
export function clearDish(board: Board, program: BoardProgram, slot: Slot): Board {
  const cells = programCells(board, program);
  const cell = cells[slot];
  return { ...board, [program.id]: { ...cells, [slot]: { ...emptyCell(program, slot), served: servedMap(cell, program, slot) } } };
}

/**
 * The first level of the board that gets a meal with a dish but has no portion there (no grams, or no dish of its own in
 * a mixed meal): the board refuses to save it, so a level is never left without its portion of a meal the others have.
 * Null when there is none. A meal with no dish at all is a meal still to fill, not missing.
 */
export function missingPortion(
  programs: BoardProgram[],
  board: Board,
  slots: readonly Slot[] = SLOTS,
): { program: BoardProgram; level: BoardLevel; slot: Slot } | null {
  for (const program of programs) {
    const cells = programCells(board, program);
    for (const slot of slots) {
      const cell = cells[slot];
      if (cell.dish === null && cell.mixed === null) continue;
      for (const level of program.levels) {
        if (isServed(cell, level, slot) && !hasPortion(cell, level.id)) return { program, level, slot };
      }
    }
  }
  return null;
}

/** Sets the grams of one level in one meal, as typed. */
export function setGrams(board: Board, program: BoardProgram, slot: Slot, levelId: string, text: string): Board {
  const cells = programCells(board, program);
  const cell = cells[slot];
  return { ...board, [program.id]: { ...cells, [slot]: { ...cell, grams: { ...cell.grams, [levelId]: text } } } };
}

/**
 * "Fit grams" on a program: each level's meals that have a portion get grams from fitDay over the meals the level is
 * served, so a full day lands on its calorie target and a partly filled day on its filled meals' part of it. Meals a
 * level does not get stay without. The dishes aim at the target less the drinks (dishKcal); a level's recipe copy keeps
 * its grams (isFixedDish) and the other meals of its day fit around it.
 */
export function fitProgram(board: Board, program: BoardProgram, dishes: ReadonlyMap<string, BoardDishFigures>): Board {
  const cells = programCells(board, program);
  const next = { ...cells };
  for (const level of program.levels) {
    const meals = levelMeals(cells, level.id, dishes);
    const grams = fitDay(dishKcal(level.kcal), meals, levelSlots(cells, level));
    for (const meal of meals) {
      if (meal.fixed !== undefined) continue;
      const cell = next[meal.slot];
      next[meal.slot] = { ...cell, grams: { ...cell.grams, [level.id]: String(grams[meal.slot]) } };
    }
  }
  return { ...board, [program.id]: next };
}

/** Whether a program's grams on this board are what fitProgram gives them, so nobody has tuned a portion by hand. */
export function isFitted(board: Board, program: BoardProgram, dishes: ReadonlyMap<string, BoardDishFigures>): boolean {
  const cells = programCells(board, program);
  const fitted = programCells(fitProgram(board, program, dishes), program);
  return SLOTS.every((slot) => program.levels.every((level) => (cells[slot].grams[level.id] ?? "") === (fitted[slot].grams[level.id] ?? "")));
}

/**
 * A dish chosen for one meal of a program in the 30 days (docs/plans/menu-board-ux.md, item 9), where nobody sees the
 * grams. A day whose grams are still fitProgram's own is fitted again whole with the new dish; a day with grams tuned by
 * hand keeps them, and only the chosen meal gets grams (chooseDish: the meal's share of each level's calories). Each
 * level gets its own recipe copy of the dish when it has one (`recipes`), as on the board. `stored`: the day as saved,
 * built without recipes: whether it is fitted is asked of the grams somebody saved, not of the copies buildBoard shows in
 * place of old main-dish rows (levelRows).
 */
export function chooseCycleDish(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  dishId: string,
  dish: BoardDishFigures,
  dishes: ReadonlyMap<string, BoardDishFigures>,
  recipes: LevelRecipes = NO_RECIPES,
  stored: Board = board,
): Board {
  const chosen = chooseDish(board, [program], [program.id], slot, dishId, dish, recipes);
  return isFitted(stored, program, dishes) ? fitProgram(chosen, program, dishes) : chosen;
}

/** `drinks`: the drinks' kcal counted in `kcal` (DRINKS_KCAL_PER_DAY on a day with a dish, else 0). */
export type LevelTotals = { kcal: number; protein: number; fat: number; carbs: number; filled: number; meals: number; drinks: number };

/**
 * The day of one level: calories and macros (each portion rounded, as the ration print adds them), meals filled out of
 * the meals it gets. A day with a dish counts the day's drinks too (DRINKS_KCAL_PER_DAY), so its kcal compares with the
 * level's target as the kitchen PDF's days do.
 */
export function levelTotals(
  cells: Record<Slot, BoardCell>,
  level: BoardLevel,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): LevelTotals {
  const totals: LevelTotals = { kcal: 0, protein: 0, fat: 0, carbs: 0, filled: 0, meals: levelSlots(cells, level).length, drinks: 0 };
  for (const slot of SLOTS) {
    const portion = portionFigures(cells[slot], level.id, dishes);
    if (!portion) continue;
    totals.kcal += portion.kcal;
    totals.protein += portion.protein;
    totals.fat += portion.fat;
    totals.carbs += portion.carbs;
    totals.filled += 1;
  }
  // The same rule as the site's day total (dayNutrition): the drinks count on a day with a dish.
  return { ...totals, ...withDrinks(totals, totals.filled > 0) };
}

/** One level's portion in a cell: rounded calories and macros, or null when it has none (or the grams are not a number). */
export function portionFigures(
  cell: BoardCell,
  levelId: string,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): { kcal: number; protein: number; fat: number; carbs: number } | null {
  const id = cellDish(cell, levelId);
  const dish = id ? dishes.get(id) : undefined;
  const grams = gramsOf(cell.grams[levelId] ?? "");
  if (!dish || !Number.isFinite(grams) || grams <= 0) return null;
  const k = grams / 100;
  return {
    kcal: Math.round(dish.kcal * k),
    protein: Math.round(dish.protein * k),
    fat: Math.round(dish.fat * k),
    carbs: Math.round(dish.carbs * k),
  };
}

/** A stable key of the day's skips, to tell whether the board's ticks differ from what is saved. */
export function skipsKey(skips: readonly BoardSkip[]): string {
  return JSON.stringify(skips.map((s) => `${s.variant_id}|${s.slot}`).sort());
}

/** A stable key of the day's rows, to tell whether the board differs from what is saved. */
export function rowsKey(rows: BoardRow[]): string {
  return JSON.stringify(
    [...rows]
      .map((r) => [r.variant_id, r.slot, r.dish_id, Number.isFinite(r.weight_g) ? r.weight_g : "x"])
      .sort((a, b) => String(a).localeCompare(String(b))),
  );
}

// ---------- a program's 30 days (slice 3) ----------

/**
 * One meal of a program on one cycle day: empty, one dish (whatever levels get it; a meal only some levels get is a
 * normal meal), or different dishes per level (old data, the board's "mixed").
 */
export type CycleMeal =
  | { kind: "empty" }
  | { kind: "dish"; dish: string } // the main dish when the levels hold its recipe copies
  | { kind: "mixed"; levels: { levelId: string; dish: string | null }[] };

export type CycleDay = {
  day: number;
  meals: Record<Slot, CycleMeal>;
  /** Meals filled out of those needed, over the program's levels (each level's meals of the day: daySlots, skips counted). */
  filled: number;
  needed: number;
};

export type ProgramCycle = {
  days: CycleDay[];
  /** The meals the cycle's days show (shownSlots): the five, and each other meal a level's count serves or a day has a dish in. */
  slots: Slot[];
  /** Per dish id (a recipe copy's main dish), the cycle days this program serves it on (any level, any meal), in order. */
  daysOfDish: Map<string, number[]>;
  /** Distinct dishes on the program's days of the cycle. */
  dishes: number;
  /** Pairs of days that serve the same dish less than `window` days apart (around the cycle's end too). */
  repeats: number;
  /** repeatWindow of the cycle's length: 0 when repeats are not counted. */
  window: number;
};

/** The address of a program's 30 days: its slug, or its id when it has none. */
export const cycleHref = (program: { id: string; slug?: string }) =>
  `/menu/cycle?program=${encodeURIComponent(program.slug || program.id)}`;

/** The distance of two days in a cycle of `length` days: in a 30-day cycle, 1 and 30 are one day apart. */
export function cycleDistance(a: number, b: number, length: number = DEFAULT_CYCLE_DAYS): number {
  const apart = Math.abs(a - b) % length;
  return Math.min(apart, length - apart);
}

/** The other days less than `within` days from `day` among `days` (not the day itself), nearest first. */
export function nearDays(
  days: readonly number[],
  day: number,
  length: number = DEFAULT_CYCLE_DAYS,
  within: number = repeatWindow(length),
): number[] {
  return days
    .filter((other) => other !== day && cycleDistance(other, day, length) < within)
    .sort((a, b) => cycleDistance(a, day, length) - cycleDistance(b, day, length) || a - b);
}

/** A menu row with its cycle day. */
export type CycleRow = BoardRow & { cycle_day: number };

/** A menu_skips row with its cycle day. */
export type CycleSkip = BoardSkip & { cycle_day: number };

/**
 * A program's days 1..`length` of the menu cycle from the menu rows and skips (those of other programs, and days kept
 * past the cycle's length, are ignored).
 */
export function buildCycle(
  program: BoardProgram,
  rows: readonly CycleRow[],
  skips: readonly CycleSkip[] = [],
  length: number = DEFAULT_CYCLE_DAYS,
  /** A dish's main dish (level-copies.ts mainDishOf): meals, days and repeats count a recipe copy as its main dish. */
  mainOf: (id: string) => string = (id) => id,
): ProgramCycle {
  const skipped = new Set(skips.map((skip) => `${skip.variant_id}|${skip.cycle_day}|${skip.slot}`));
  const levelIds = new Set(program.levels.map((level) => level.id));
  const byPair = new Map<string, BoardRow>();
  const daysOfDish = new Map<string, Set<number>>();
  const withDish = new Set<Slot>();
  for (const row of rows) {
    if (!levelIds.has(row.variant_id) || !(row.cycle_day >= 1 && row.cycle_day <= length)) continue;
    byPair.set(`${row.variant_id}|${row.cycle_day}|${row.slot}`, row);
    withDish.add(row.slot);
    const set = daysOfDish.get(mainOf(row.dish_id)) ?? new Set<number>();
    set.add(row.cycle_day);
    daysOfDish.set(mainOf(row.dish_id), set);
  }
  const days: CycleDay[] = [];
  for (let day = 1; day <= length; day++) {
    const meals = {} as Record<Slot, CycleMeal>;
    for (const slot of SLOTS) {
      const levels = program.levels.map((level) => ({ levelId: level.id, dish: byPair.get(`${level.id}|${day}|${slot}`)?.dish_id ?? null }));
      const distinct = new Set(levels.map((level) => level.dish).filter((dish): dish is string => dish !== null).map(mainOf));
      meals[slot] = distinct.size === 0 ? { kind: "empty" } : distinct.size === 1 ? { kind: "dish", dish: [...distinct][0] } : { kind: "mixed", levels };
    }
    const present = (levelId: string) => SLOTS.filter((slot) => byPair.has(`${levelId}|${day}|${slot}`));
    const skippedOf = (levelId: string) => SLOTS.filter((slot) => skipped.has(`${levelId}|${day}|${slot}`));
    // Every meal a level has a dish in is one it needs (daySlots), so filled never exceeds needed.
    const filled = program.levels.reduce((sum, level) => sum + present(level.id).length, 0);
    const needed = program.levels.reduce(
      (sum, level) => sum + daySlots(level.mealsPerDay, present(level.id), skippedOf(level.id)).length,
      0,
    );
    days.push({ day, meals, filled, needed });
  }

  const sorted = new Map([...daysOfDish].map(([dish, set]) => [dish, [...set].sort((a, b) => a - b)]));
  const window = repeatWindow(length);
  let repeats = 0;
  for (const list of sorted.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) if (cycleDistance(list[i], list[j], length) < window) repeats++;
    }
  }
  return { days, slots: shownSlots(program.levels, withDish), daysOfDish: sorted, dishes: sorted.size, repeats, window };
}

// ---------- easier editing (docs/plans/menu-editing-ease.md) ----------

/** The grams the board saves: a whole number in this range (menu-actions.ts saveMenuBoardDay checks it too). */
export const BOARD_GRAMS: readonly [number, number] = [1, 2000];

/**
 * The grams after one press of − / + (or ↑ / ↓) on a field showing `text`: `delta` grams (5, or 25 with Shift) from the
 * nearest 5 g mark in its direction, so 212 goes to 215 or 210, inside 5 g … the board's largest. An empty field: −
 * leaves it empty, + starts at `fromEmpty` (the meal's share portion, on a 5 g mark; 5 g without one). An unreadable
 * field counts as 0.
 */
export function stepGrams(text: string, delta: number, high: number = BOARD_GRAMS[1], fromEmpty?: number): string {
  if (text.trim() === "") {
    if (delta < 0) return "";
    if (fromEmpty !== undefined && fromEmpty > 0) return String(Math.min(high, Math.max(STEP_G, toStep(fromEmpty))));
  }
  const now = gramsOf(text);
  const base = Number.isFinite(now) ? Math.max(0, now) : 0;
  const mark = delta > 0 ? Math.floor(base / STEP_G) * STEP_G : Math.ceil(base / STEP_G) * STEP_G;
  return String(Math.min(high, Math.max(STEP_G, mark + delta)));
}

/**
 * One press of − / + on a level's grams in a meal: stepGrams from the board's latest value; an empty field's + starts
 * at the meal's share of the level's calories for its dish (as choosing the dish would).
 */
export function stepPortion(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  levelId: string,
  delta: number,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): Board {
  const cells = programCells(board, program);
  const cell = cells[slot];
  const text = cell.grams[levelId] ?? "";
  let share: number | undefined;
  const level = program.levels.find((one) => one.id === levelId);
  const id = cellDish(cell, levelId);
  const dish = id ? dishes.get(id) : undefined;
  if (text.trim() === "" && level && dish) {
    share = isFixedDish(dish) ? dish.weight : sharePortion(slot, levelSlots(cells, level), level.kcal, dish.kcal, dish.weight);
  }
  const next = stepGrams(text, delta, BOARD_GRAMS[1], share);
  return next === text ? board : setGrams(board, program, slot, levelId, next);
}

/**
 * A level's meals with a portion, for fitDay: the slot, the dish's kcal per 100 g and its default portion; a level's
 * recipe copy (isFixedDish) with its grams as `fixed` (unreadable grams count as 0).
 */
function levelMeals(cells: Record<Slot, BoardCell>, levelId: string, dishes: ReadonlyMap<string, BoardDishFigures>): FitMeal[] {
  const meals: FitMeal[] = [];
  for (const slot of SLOTS) {
    const id = cellDish(cells[slot], levelId);
    const dish = id ? dishes.get(id) : undefined;
    if (!dish || !hasPortion(cells[slot], levelId)) continue;
    const meal: FitMeal = { slot, kcal100: dish.kcal, defaultWeight: dish.weight };
    if (isFixedDish(dish)) {
      const grams = gramsOf(cells[slot].grams[levelId] ?? "");
      meal.fixed = Number.isFinite(grams) ? Math.max(0, grams) : 0;
    }
    meals.push(meal);
  }
  return meals;
}

/** "Fit grams" for one calorie level of a program (its "…" menu): as fitProgram, the other levels untouched. */
export function fitLevel(board: Board, program: BoardProgram, levelId: string, dishes: ReadonlyMap<string, BoardDishFigures>): Board {
  const level = program.levels.find((l) => l.id === levelId);
  if (!level) return board;
  const cells = programCells(board, program);
  const meals = levelMeals(cells, levelId, dishes);
  if (meals.every((meal) => meal.fixed !== undefined)) return board;
  const grams = fitDay(dishKcal(level.kcal), meals, levelSlots(cells, level));
  const next = { ...cells };
  for (const meal of meals) {
    if (meal.fixed !== undefined) continue;
    const cell = next[meal.slot];
    next[meal.slot] = { ...cell, grams: { ...cell.grams, [levelId]: String(grams[meal.slot]) } };
  }
  return { ...board, [program.id]: next };
}

/**
 * Fits one meal of one level (its "…" menu): only this portion moves, so that the level's day lands as near its target
 * as 5 g steps and the meal's limits allow, the other meals keeping their grams. As fitDay, a partly filled day aims at
 * its filled meals' part of the target (dishKcal: the target less the drinks). A dish without calories, a level's
 * recipe copy (isFixedDish: its grams are the kitchen PDF's) or a level without a portion here changes nothing.
 */
export function fitMeal(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  levelId: string,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): Board {
  const level = program.levels.find((l) => l.id === levelId);
  if (!level) return board;
  const cells = programCells(board, program);
  const cell = cells[slot];
  const id = cellDish(cell, levelId);
  const dish = id ? dishes.get(id) : undefined;
  if (!dish || isFixedDish(dish) || !(dish.kcal > 0) || !hasPortion(cell, levelId)) return board;
  const shares = mealShares(levelSlots(cells, level));
  let filledShare = 0;
  let others = 0;
  for (const meal of levelMeals(cells, levelId, dishes)) {
    filledShare += shares[meal.slot] ?? 0;
    if (meal.slot === slot) continue;
    const grams = gramsOf(cells[meal.slot].grams[levelId] ?? "");
    if (Number.isFinite(grams)) others += (Math.max(0, meal.kcal100) * grams) / 100;
  }
  const target = (dishKcal(level.kcal) * filledShare) / 100;
  const grams = clamp(toStep(((target - others) * 100) / dish.kcal), PORTION_LIMITS[slot]);
  return setGrams(board, program, slot, levelId, String(grams));
}

/** Fits one meal for every level of a program that has a portion there (the meal's menu). */
export function fitMealAll(board: Board, program: BoardProgram, slot: Slot, dishes: ReadonlyMap<string, BoardDishFigures>): Board {
  return program.levels.reduce((next, level) => fitMeal(next, program, slot, level.id, dishes), board);
}

/**
 * What one meal of one program saves as: per level its row (dish and whole grams) or none, and whether it is a skip.
 * Two cells with the same key save the same.
 */
function cellSaveKey(program: BoardProgram, cell: BoardCell, slot: Slot): string {
  return program.levels
    .map((level) => {
      const dish = cellDish(cell, level.id);
      const grams = gramsOf(cell.grams[level.id] ?? "");
      const row = dish !== null && hasPortion(cell, level.id) ? `${dish}:${Number.isFinite(grams) ? Math.round(grams) : "x"}` : "-";
      const skip = servedSlots(level.mealsPerDay).includes(slot) && cell.served?.[level.id] === false ? "s" : "";
      return `${level.id}=${row}${skip}`;
    })
    .join(";");
}

/** The meals ("program id|slot") whose save differs between two boards of a day: the board and the saved day. */
export function changedCells(programs: readonly BoardProgram[], board: Board, saved: Board): Set<string> {
  const changed = new Set<string>();
  for (const program of programs) {
    const now = programCells(board, program);
    const before = programCells(saved, program);
    for (const slot of SLOTS) {
      if (cellSaveKey(program, now[slot], slot) !== cellSaveKey(program, before[slot], slot)) changed.add(`${program.id}|${slot}`);
    }
  }
  return changed;
}

const cellFilled = (cell: BoardCell) => cell.dish !== null || cell.mixed !== null;

/** One meal a copy changes on a target day: its program and meal, and the dishes it held there (none: it was empty). */
export type CopyChange = { program: string; slot: Slot; replaced: string[] };

/**
 * A copy into one target day (docs/plans/menu-editing-ease.md, item 5): the `slots` of each of `programs` on the target
 * take the source board's meals as they are (dish, grams and ticks per level; a level's recipe copy stays on its own
 * level, as the programs are the same; with `recipes`, a level on a main dish it has a copy of gets the copy, and one
 * on a copy that is switched off the main dish: levelDishOf, placedGrams), the target's other meals stay. `target` is the target day as saved, rows and
 * skips of these programs' levels. Gives the rows and skips to save (saveMenuBoardDay with `start` as the day it
 * starts from, so its check finds a change made meanwhile) and the meals that change, with the dishes they replace.
 */
export function copyIntoDay(
  programs: readonly BoardProgram[],
  source: Board,
  target: { rows: readonly BoardRow[]; skips: readonly BoardSkip[] },
  slots: readonly Slot[],
  recipes: LevelRecipes = NO_RECIPES,
): { start: { rows: BoardRow[]; skips: BoardSkip[] }; rows: BoardRow[]; skips: BoardSkip[]; changes: CopyChange[] } {
  const list = [...programs];
  const levelIds = new Set(list.flatMap((program) => program.levels.map((level) => level.id)));
  const startRows = target.rows.filter((row) => levelIds.has(row.variant_id));
  const startSkips = liveSkips(list, startRows, target.skips.filter((skip) => levelIds.has(skip.variant_id)));
  // As saved (no recipes): the meals not copied are neither changed nor written.
  const before = buildBoard(list, startRows, startSkips);
  const next: Board = { ...before };
  const changes: CopyChange[] = [];
  for (const program of list) {
    const from = programCells(source, program);
    const cells = { ...programCells(before, program) };
    for (const slot of slots) {
      const perLevel: Record<string, string | null> = {};
      const grams = { ...from[slot].grams };
      for (const level of program.levels) {
        const held = cellDish(from[slot], level.id);
        const own = held ? levelDishOf(held, level.id, recipes) : null;
        const figures = own ? recipes.dishes.get(own) : undefined;
        perLevel[level.id] = own;
        if (own !== held && figures && hasPortion(from[slot], level.id)) {
          grams[level.id] = placedGrams(slot, levelSlots(from, level), level.kcal, figures);
        }
      }
      const copied: BoardCell = {
        ...dishesOf(perLevel),
        grams,
        // Only the source's own ticks: a level it has no entry for (added since the board was built) keeps the target's.
        served: Object.fromEntries(
          program.levels.flatMap((level) => {
            const own = from[slot].served?.[level.id] ?? cells[slot].served?.[level.id];
            return own === undefined ? [] : [[level.id, own]];
          }),
        ),
      };
      if (cellSaveKey(program, copied, slot) === cellSaveKey(program, cells[slot], slot)) continue;
      const was = cells[slot];
      const replaced = cellFilled(was)
        ? [...new Set(program.levels.filter((level) => hasPortion(was, level.id)).map((level) => cellDish(was, level.id)).filter((id): id is string => id !== null))]
        : [];
      changes.push({ program: program.id, slot, replaced });
      cells[slot] = copied;
    }
    next[program.id] = cells;
  }
  return { start: { rows: startRows, skips: startSkips }, rows: boardRows(list, next), skips: boardSkips(list, next), changes };
}

/**
 * "Copy from another program" for one meal (item 5): `to` takes `from`'s meal. Each level of `to` that gets the meal
 * (its ticks stay) takes the dish of `from`'s level with the same kcal, else the meal's dish; a calorie level's recipe
 * copy (migration 0050) goes only on its own level, so the main dish is put through `copyFor` (the level's own copy
 * of it, if there is one). Grams: as they are when the level takes the very same dish, a copy's own portion (its
 * default weight: its level's recipe), else the meal's share of the level's calories (as chooseDish). An empty meal of
 * `from` changes nothing.
 */
export function copyFromProgram(
  board: Board,
  from: BoardProgram,
  to: BoardProgram,
  slot: Slot,
  dishes: ReadonlyMap<string, BoardDishFigures>,
  mainOf: (id: string) => string = (id) => id,
  copyFor: (mainId: string, levelId: string) => string | null = () => null,
): Board {
  const source = programCells(board, from)[slot];
  if (!cellFilled(source)) return board;
  const anyDish = Object.values(source.mixed ?? {}).find((id): id is string => id !== null) ?? source.dish;
  const fallback = shownCellDish(source, mainOf) ?? (anyDish ? mainOf(anyDish) : null);
  if (!fallback) return board;
  const cells = programCells(board, to);
  const cell = cells[slot];
  const served = servedMap(cell, to, slot);
  const perLevel: Record<string, string | null> = {};
  const grams: Record<string, string> = {};
  for (const level of to.levels) {
    perLevel[level.id] = null;
    grams[level.id] = "";
    if (!served[level.id]) continue;
    const twin = from.levels.find((l) => l.kcal === level.kcal);
    const twinDish = twin && isServed(source, twin, slot) ? cellDish(source, twin.id) : null;
    const main = twinDish ? mainOf(twinDish) : fallback;
    const dishId = copyFor(main, level.id) ?? main;
    const figures = dishes.get(dishId);
    perLevel[level.id] = dishId;
    if (twin && twinDish === dishId && hasPortion(source, twin.id)) grams[level.id] = source.grams[twin.id];
    else if (dishId !== main && figures) grams[level.id] = String(Math.round(figures.weight));
    else if (figures) grams[level.id] = String(sharePortion(slot, levelSlots(cells, level), level.kcal, figures.kcal, figures.weight));
  }
  const distinct = new Set(Object.values(perLevel).filter((id): id is string => id !== null));
  if (distinct.size === 0) return board;
  const next: BoardCell = distinct.size === 1 ? { dish: [...distinct][0], mixed: null, grams, served } : { dish: null, mixed: perLevel, grams, served };
  return { ...board, [to.id]: { ...cells, [slot]: next } };
}
