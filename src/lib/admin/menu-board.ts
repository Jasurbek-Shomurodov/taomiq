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
/** `active`: the program is sold; only active programs are ticked by default in the picker's "also put in". */
export type BoardProgram = { id: string; name: string; color: string; active: boolean; levels: BoardLevel[] };

/** A menu_items row of the day as the board reads and saves it. */
export type BoardRow = { variant_id: string; slot: Slot; dish_id: string; weight_g: number };

/**
 * One meal of one program. `dish` is the dish of every level; when the levels hold different dishes (old data)
 * `dish` is null and `mixed` has each level's dish. `grams` per level as typed: "" means the level does not get the
 * meal.
 */
export type BoardCell = {
  dish: string | null;
  mixed: Record<string, string | null> | null;
  grams: Record<string, string>;
};

/** The day: per program id, per meal. */
export type Board = Record<string, Record<Slot, BoardCell>>;

/** The dish numbers the board needs. */
export type BoardDishFigures = { kcal: number; protein: number; fat: number; carbs: number; weight: number };

const emptyCell = (program: BoardProgram): BoardCell => ({
  dish: null,
  mixed: null,
  grams: Object.fromEntries(program.levels.map((level) => [level.id, ""])),
});

/** Five empty meals of a program. */
export function emptyCells(program: BoardProgram): Record<Slot, BoardCell> {
  return Object.fromEntries(SLOTS.map((slot) => [slot, emptyCell(program)])) as Record<Slot, BoardCell>;
}

/**
 * A program's meals on the board. A program or level that arrived after the board was built (a refresh keeps the
 * board's state) has no cells or grams yet: it reads as empty.
 */
export function programCells(board: Board, program: BoardProgram): Record<Slot, BoardCell> {
  return board[program.id] ?? emptyCells(program);
}

/** The board of a day from its menu_items rows. */
export function buildBoard(programs: BoardProgram[], rows: BoardRow[]): Board {
  const board: Board = {};
  for (const program of programs) {
    const cells = {} as Record<Slot, BoardCell>;
    for (const slot of SLOTS) {
      const cell = emptyCell(program);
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

/** Grams as typed ("250", "250,5"); NaN when it is not a number. */
export function gramsOf(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? Number.NaN : Number(trimmed.replace(",", "."));
}

/** Whether a level has a portion in a cell: a dish and grams typed. */
const hasPortion = (cell: BoardCell, levelId: string) => cellDish(cell, levelId) !== null && (cell.grams[levelId] ?? "").trim() !== "";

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

/** The meals a level of a program is served on the board (its count, and any slot it already has a portion in). */
export function levelSlots(cells: Record<Slot, BoardCell>, level: BoardLevel): Slot[] {
  return servedSlots(
    level.mealsPerDay,
    SLOTS.filter((slot) => hasPortion(cells[slot], level.id)),
  );
}

/**
 * Puts `dishId` in one meal of each of `programIds`. A level that already has this dish in the meal keeps its grams;
 * every other level that is served the meal gets its grams from the meal's share of its calories; a level that does
 * not get the meal stays without. A mixed cell becomes one dish.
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
    next[program.id] = { ...cells, [slot]: { dish: dishId, mixed: null, grams } };
  }
  return next;
}

/** Empties one meal of one program. */
export function clearDish(board: Board, program: BoardProgram, slot: Slot): Board {
  const cells = programCells(board, program);
  return { ...board, [program.id]: { ...cells, [slot]: emptyCell(program) } };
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

export type LevelTotals = { kcal: number; protein: number; fat: number; carbs: number; filled: number; meals: number };

/** The day of one level: calories and macros (each portion rounded, as the ration print adds them), meals filled. */
export function levelTotals(
  cells: Record<Slot, BoardCell>,
  level: BoardLevel,
  dishes: ReadonlyMap<string, BoardDishFigures>,
): LevelTotals {
  const totals: LevelTotals = { kcal: 0, protein: 0, fat: 0, carbs: 0, filled: 0, meals: servedSlots(level.mealsPerDay).length };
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
  /** Meals filled out of those needed, over the program's levels (each level up to the meals it is served). */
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

/** A program's 30 days from the menu rows (rows of other programs are ignored). */
export function buildCycle(program: BoardProgram, rows: readonly CycleRow[]): ProgramCycle {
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
  const needed = program.levels.reduce((sum, level) => sum + servedSlots(level.mealsPerDay).length, 0);

  const days: CycleDay[] = [];
  for (let day = 1; day <= CYCLE_DAYS; day++) {
    const meals = {} as Record<Slot, CycleMeal>;
    for (const slot of SLOTS) {
      const levels = program.levels.map((level) => ({ levelId: level.id, dish: byPair.get(`${level.id}|${day}|${slot}`)?.dish_id ?? null }));
      const distinct = new Set(levels.map((level) => level.dish).filter((dish): dish is string => dish !== null));
      meals[slot] = distinct.size === 0 ? { kind: "empty" } : distinct.size === 1 ? { kind: "dish", dish: [...distinct][0] } : { kind: "mixed", levels };
    }
    const filled = program.levels.reduce(
      (sum, level) => sum + Math.min(SLOTS.filter((slot) => byPair.has(`${level.id}|${day}|${slot}`)).length, servedSlots(level.mealsPerDay).length),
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
