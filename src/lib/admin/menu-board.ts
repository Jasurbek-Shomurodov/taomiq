import { CYCLE_DAYS, SLOTS, type Slot } from "@/lib/data/types";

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

/** Shares of the day's calories, in percent, of a five-meal day. */
const SHARES_FIVE: Record<Slot, number> = { breakfast: 25, snack1: 10, lunch: 30, snack2: 12, dinner: 23 };

/** A four-meal day (no second snack) has its own shares. */
const SHARES_FOUR: Partial<Record<Slot, number>> = { breakfast: 27, snack1: 13, lunch: 35, dinner: 25 };

/** Smallest and largest portion of a meal, in grams. */
export const PORTION_LIMITS: Record<Slot, readonly [number, number]> = {
  breakfast: [150, 450],
  snack1: [120, 450],
  lunch: [200, 650],
  snack2: [120, 450],
  dinner: [200, 650],
};

/** Breakfast, lunch and dinner are the same for every program by default; the snacks differ per program. */
export const SHARED_SLOTS: readonly Slot[] = ["breakfast", "lunch", "dinner"];

const inOrder = (slots: Iterable<Slot>): Slot[] => {
  const set = new Set(slots);
  return SLOTS.filter((slot) => set.has(slot));
};

/**
 * The meals a calorie level is served: five or more meals a day → all five; four → without the second snack; three or
 * fewer → without both snacks. A slot the level already has a dish in (`present`) is served whatever the count says.
 */
export function servedSlots(mealsPerDay: number, present: Iterable<Slot> = []): Slot[] {
  const base: Slot[] =
    mealsPerDay >= 5 ? [...SLOTS] : mealsPerDay === 4 ? ["breakfast", "snack1", "lunch", "dinner"] : ["breakfast", "lunch", "dinner"];
  return inOrder([...base, ...present]);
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

/** Each meal's share of the day, in percent, for the set of meals of a day (adds up to 100). */
export function mealShares(slots: Iterable<Slot>): Partial<Record<Slot, number>> {
  const set = inOrder(slots);
  if (set.length === 5) return { ...SHARES_FIVE };
  if (set.length === 4 && !set.includes("snack2")) return { ...SHARES_FOUR };
  const sum = set.reduce((total, slot) => total + SHARES_FIVE[slot], 0);
  return Object.fromEntries(set.map((slot) => [slot, sum > 0 ? (SHARES_FIVE[slot] * 100) / sum : 0]));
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

/** One meal of a day for fitDay: its slot, its dish's kcal per 100 g and its default portion. */
export type FitMeal = { slot: Slot; kcal100: number; defaultWeight: number };

/**
 * Grams for the filled meals of a day. `daySlots` are all the meals the day is served (default: the filled ones, a
 * full day); `targetKcal` is the whole day's target. The filled meals aim at their part of it: target × the filled
 * meals' shares ÷ the day's shares (the day's shares add up to 100), so a meal chosen later still fits without pushing
 * the day over. Each meal starts from its share of the whole day (sharePortion over `daySlots`), then single meals move
 * by 5 g, inside their limits, while a move brings the total closer to that part. The total ends within half a step of
 * it unless the limits stop it. Dishes without calories keep their default portion and are never moved.
 */
export function fitDay(targetKcal: number, meals: FitMeal[], daySlots: Iterable<Slot> = meals.map((meal) => meal.slot)): Partial<Record<Slot, number>> {
  const slots = inOrder([...daySlots, ...meals.map((meal) => meal.slot)]);
  const shares = mealShares(slots);
  const filledShare = meals.reduce((sum, meal) => sum + (shares[meal.slot] ?? 0), 0);
  const target = (targetKcal * filledShare) / 100;
  const grams = meals.map((meal) => sharePortion(meal.slot, slots, targetKcal, meal.kcal100, meal.defaultWeight));
  let total = meals.reduce((sum, meal, i) => sum + (Math.max(0, meal.kcal100) * grams[i]) / 100, 0);

  // At most one step per gram of the widest range: always ends, long before this.
  for (let guard = 0; guard < 2000; guard++) {
    const gap = Math.abs(total - target);
    let best: { i: number; step: number; gap: number } | null = null;
    meals.forEach((meal, i) => {
      if (!(meal.kcal100 > 0)) return;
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
 * Whether a dish served on `days` of the cycle is on the menu less than `within` days from `day` (the cycle wraps).
 * A dish that returns exactly 10 days later is allowed: the menu's rule (docs/plans/dietitian-menu.md).
 */
export function servedNear(days: readonly number[], day: number, within = 10): boolean {
  return days.some((other) => other !== day && cycleDistance(other, day) < within);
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

/** The dish numbers the board needs. */
export type BoardDishFigures = { kcal: number; protein: number; fat: number; carbs: number; weight: number };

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

/** The board of a day from its menu_items and menu_skips rows. */
export function buildBoard(programs: BoardProgram[], rows: BoardRow[], skips: readonly BoardSkip[] = []): Board {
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
      const dishes = new Set(Object.values(perLevel).filter((id): id is string => id !== null));
      if (dishes.size === 1) cell.dish = [...dishes][0];
      else if (dishes.size > 1) cell.mixed = perLevel;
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
 * Puts `dishId` in one meal of each of `programIds`, for every level. A level that already has this dish in the meal
 * keeps its grams; every other level that is served the meal gets its grams from the meal's share of its calories; a
 * level that does not get the meal stays without (its tick stays). A mixed cell becomes one dish.
 */
export function chooseDish(
  board: Board,
  programs: BoardProgram[],
  programIds: Iterable<string>,
  slot: Slot,
  dishId: string,
  dish: BoardDishFigures,
): Board {
  const next: Board = { ...board };
  const ids = new Set(programIds);
  for (const program of programs) {
    if (!ids.has(program.id)) continue;
    const cells = programCells(board, program);
    const grams: Record<string, string> = {};
    for (const level of program.levels) {
      if (cellDish(cells[slot], level.id) === dishId && hasPortion(cells[slot], level.id)) {
        grams[level.id] = cells[slot].grams[level.id];
        continue;
      }
      const served = levelSlots(cells, level);
      grams[level.id] = served.includes(slot) ? String(sharePortion(slot, served, level.kcal, dish.kcal, dish.weight)) : "";
    }
    next[program.id] = { ...cells, [slot]: { dish: dishId, mixed: null, grams, served: servedMap(cells[slot], program, slot) } };
  }
  return next;
}

/**
 * Puts `dishId` in one meal of one level only (slice 3 of calorie-levels: "a different dish" for a calorie level). The
 * level gets the meal; its grams stay when it already had this dish, else come from the meal's share of its calories.
 * The other levels keep their dish and grams. When every level then has the same dish, the meal is one dish again.
 */
export function chooseLevelDish(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  levelId: string,
  dishId: string,
  dish: BoardDishFigures,
): Board {
  const level = program.levels.find((l) => l.id === levelId);
  if (!level) return board;
  const cells = programCells(board, program);
  const cell = cells[slot];
  const served = { ...servedMap(cell, program, slot), [levelId]: true };
  const perLevel = Object.fromEntries(program.levels.map((l) => [l.id, l.id === levelId ? dishId : cellDish(cell, l.id)]));
  const keep = cellDish(cell, levelId) === dishId && hasPortion(cell, levelId);
  const slots = levelSlots({ ...cells, [slot]: { ...cell, served } }, level);
  const grams = { ...cell.grams, [levelId]: keep ? cell.grams[levelId] : String(sharePortion(slot, slots, level.kcal, dish.kcal, dish.weight)) };
  const distinct = new Set(Object.values(perLevel).filter((id): id is string => id !== null));
  // One dish again when every level that gets the meal has the same one (a level without one does not get it).
  const one = distinct.size === 1 && Object.entries(perLevel).every(([id, d]) => d !== null || !served[id]);
  const next: BoardCell = one ? { dish: dishId, mixed: null, grams, served } : { dish: null, mixed: perLevel, grams, served };
  return { ...board, [program.id]: { ...cells, [slot]: next } };
}

/**
 * Ticks or unticks one level's meal (slice 3 of calorie-levels). Off: the level's portion goes and the save writes a
 * skip (a meal its count serves) and removes its row. On: the skip goes; the level gets the meal's dish (its own, in a
 * mixed meal) with grams from the meal's share of its calories, and a level without a dish there waits for one (a meal
 * to fill). Other meals keep their grams: "Fit grams" re-fits the level's day.
 */
export function setServed(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  levelId: string,
  on: boolean,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): Board {
  const level = program.levels.find((l) => l.id === levelId);
  if (!level) return board;
  const cells = programCells(board, program);
  const cell = cells[slot];
  const served = { ...servedMap(cell, program, slot), [levelId]: on };
  let text = "";
  if (on) {
    const id = cellDish(cell, levelId);
    const dish = id ? dishes.get(id) : undefined;
    const slots = levelSlots({ ...cells, [slot]: { ...cell, served } }, level);
    if (dish) text = String(sharePortion(slot, slots, level.kcal, dish.kcal, dish.weight));
  }
  return { ...board, [program.id]: { ...cells, [slot]: { ...cell, served, grams: { ...cell.grams, [levelId]: text } } } };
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
export function missingPortion(programs: BoardProgram[], board: Board): { program: BoardProgram; level: BoardLevel; slot: Slot } | null {
  for (const program of programs) {
    const cells = programCells(board, program);
    for (const slot of SLOTS) {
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
 * level does not get stay without.
 */
export function fitProgram(board: Board, program: BoardProgram, dishes: ReadonlyMap<string, BoardDishFigures>): Board {
  const cells = programCells(board, program);
  const next = { ...cells };
  for (const level of program.levels) {
    const meals: FitMeal[] = [];
    for (const slot of SLOTS) {
      const id = cellDish(cells[slot], level.id);
      const dish = id ? dishes.get(id) : undefined;
      if (!dish || !hasPortion(cells[slot], level.id)) continue;
      meals.push({ slot, kcal100: dish.kcal, defaultWeight: dish.weight });
    }
    const grams = fitDay(level.kcal, meals, levelSlots(cells, level));
    for (const meal of meals) {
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
 * hand keeps them, and only the chosen meal gets grams (chooseDish: the meal's share of each level's calories).
 */
export function chooseCycleDish(
  board: Board,
  program: BoardProgram,
  slot: Slot,
  dishId: string,
  dish: BoardDishFigures,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): Board {
  const chosen = chooseDish(board, [program], [program.id], slot, dishId, dish);
  return isFitted(board, program, dishes) ? fitProgram(chosen, program, dishes) : chosen;
}

export type LevelTotals = { kcal: number; protein: number; fat: number; carbs: number; filled: number; meals: number };

/**
 * The day of one level: calories and macros (each portion rounded, as the ration print adds them), meals filled out of
 * the meals it gets.
 */
export function levelTotals(
  cells: Record<Slot, BoardCell>,
  level: BoardLevel,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): LevelTotals {
  const totals: LevelTotals = { kcal: 0, protein: 0, fat: 0, carbs: 0, filled: 0, meals: levelSlots(cells, level).length };
  for (const slot of SLOTS) {
    const portion = portionFigures(cells[slot], level.id, dishes);
    if (!portion) continue;
    totals.kcal += portion.kcal;
    totals.protein += portion.protein;
    totals.fat += portion.fat;
    totals.carbs += portion.carbs;
    totals.filled += 1;
  }
  return totals;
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
  | { kind: "dish"; dish: string }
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
  /** Per dish id, the cycle days this program serves it on (any level, any meal), in order. */
  daysOfDish: Map<string, number[]>;
  /** Distinct dishes on the program's 30 days. */
  dishes: number;
  /** Pairs of days that serve the same dish less than 10 days apart (around the cycle's end too). */
  repeats: number;
};

/** The address of a program's 30 days: its slug, or its id when it has none. */
export const cycleHref = (program: { id: string; slug?: string }) =>
  `/menu/cycle?program=${encodeURIComponent(program.slug || program.id)}`;

/** The cycle distance of two days: 1 and 30 are one day apart. */
export function cycleDistance(a: number, b: number): number {
  const apart = Math.abs(a - b) % CYCLE_DAYS;
  return Math.min(apart, CYCLE_DAYS - apart);
}

/** The other days less than `within` days from `day` among `days` (not the day itself), nearest first. */
export function nearDays(days: readonly number[], day: number, within = 10): number[] {
  return days
    .filter((other) => other !== day && cycleDistance(other, day) < within)
    .sort((a, b) => cycleDistance(a, day) - cycleDistance(b, day) || a - b);
}

/** A menu row with its cycle day. */
export type CycleRow = BoardRow & { cycle_day: number };

/** A menu_skips row with its cycle day. */
export type CycleSkip = BoardSkip & { cycle_day: number };

/** A program's 30 days from the menu rows and skips (those of other programs are ignored). */
export function buildCycle(program: BoardProgram, rows: readonly CycleRow[], skips: readonly CycleSkip[] = []): ProgramCycle {
  const skipped = new Set(skips.map((skip) => `${skip.variant_id}|${skip.cycle_day}|${skip.slot}`));
  const levelIds = new Set(program.levels.map((level) => level.id));
  const byPair = new Map<string, BoardRow>();
  const daysOfDish = new Map<string, Set<number>>();
  for (const row of rows) {
    if (!levelIds.has(row.variant_id) || !(row.cycle_day >= 1 && row.cycle_day <= CYCLE_DAYS)) continue;
    byPair.set(`${row.variant_id}|${row.cycle_day}|${row.slot}`, row);
    const set = daysOfDish.get(row.dish_id) ?? new Set<number>();
    set.add(row.cycle_day);
    daysOfDish.set(row.dish_id, set);
  }
  const days: CycleDay[] = [];
  for (let day = 1; day <= CYCLE_DAYS; day++) {
    const meals = {} as Record<Slot, CycleMeal>;
    for (const slot of SLOTS) {
      const levels = program.levels.map((level) => ({ levelId: level.id, dish: byPair.get(`${level.id}|${day}|${slot}`)?.dish_id ?? null }));
      const distinct = new Set(levels.map((level) => level.dish).filter((dish): dish is string => dish !== null));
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
  let repeats = 0;
  for (const list of sorted.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (cycleDistance(list[i], list[j]) < 10) repeats++;
  }
  return { days, daysOfDish: sorted, dishes: sorted.size, repeats };
}
