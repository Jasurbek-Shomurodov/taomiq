import type { Locator, Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import {
  BASE_SLOTS,
  PORTION_LIMITS,
  STEP_G,
  boardRows,
  boardSkips,
  buildBoard,
  buildCycle,
  chooseCycleDish,
  chooseDish,
  chooseLevelDish,
  copyIntoDay,
  clearDish,
  cycleDistance,
  dayComplete,
  daySlots,
  dishKcal,
  DRINKS_KCAL_PER_DAY,
  fitDay,
  fitProgram,
  isFitted,
  levelRecipesOf,
  levelTotals,
  liveSkips,
  mealShares,
  missingPortion,
  nearDays,
  programCells,
  servedNear,
  servedSlots,
  setGrams,
  setServed,
  sharePortion,
  shownCellDish,
  skipsKey,
  type BoardProgram,
  type BoardRow,
  type FitMeal,
} from "../src/lib/admin/menu-board";
import { refitLevel } from "../src/lib/admin/level-menu";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { inspectFit } from "./admin-fit";
import { expect, test } from "./fixtures";
import { entranceSettled } from "./iphone-checks";

/**
 * The menu day board (docs/plans/menu-day-board.md, slice 1): per program the dish of each meal, grams per calorie
 * level from the meal's share of the level's calories, "Fit grams", one save for the whole day.
 *
 * First the gram rule as plain checks (no page). Then the board on admin.localhost against the local Supabase mock,
 * whose "-board-" staff sessions see two programs and a menu of their own (scripts/e2e-mock-supabase.mjs):
 *   BALANCE  1800 (5 meals), 2200 (5 meals)     LIGHT  1200 (4 meals), 1500 (5 meals)
 *   day 1  breakfast Омлет (150 kcal/100 g), lunch Куриное филе на пару (120), dinner Курица с морковью (150), every level
 *   day 2  BALANCE lunch: the fillet for 1800, the chicken for 2200 (a "mixed" cell: each level its own dish)
 *   other days empty.
 * Per calorie level (docs/plans/calorie-levels.md, slice 3): a level may take its own dish in a meal, and its meals of
 * the day are ticked (which of the five it gets): an unticked meal its count serves is a skip (menu_skips, migration
 * 0046), kept per session by the mock; a meal it needs with no dish is still to fill (daySlots).
 * Runs only in the `account` projects (Desktop Chrome and Pixel 7).
 */
const t = getAdminDictionary("ru");
const m = t.menu;
/** The five meals of a five-meal day (these checks predate six to eight meals: e2e/admin-eight-meals.spec.ts). */
const SLOTS = BASE_SLOTS;

// ---------- the gram rule ----------

const kcalOf = (meals: FitMeal[], grams: Partial<Record<string, number>>) =>
  meals.reduce((sum, meal) => sum + (meal.kcal100 * (grams[meal.slot] ?? 0)) / 100, 0);

test("served meals: five, four without the second snack, three without both, and a meal already there counts", () => {
  expect(servedSlots(5)).toEqual([...SLOTS]);
  expect(servedSlots(6)).toEqual([...SLOTS, "snack3"]);
  expect(servedSlots(4)).toEqual(["breakfast", "snack1", "lunch", "dinner"]);
  expect(servedSlots(3)).toEqual(["breakfast", "lunch", "dinner"]);
  expect(servedSlots(4, ["snack2"])).toEqual([...SLOTS]);
  expect(servedSlots(3, ["snack1"])).toEqual(["breakfast", "snack1", "lunch", "dinner"]);
});

test("shares of the day: 25/10/30/12/23, 27/13/35/25 for four meals, else scaled to 100", () => {
  expect(mealShares(SLOTS)).toEqual({ breakfast: 25, snack1: 10, lunch: 30, snack2: 12, dinner: 23 });
  expect(mealShares(servedSlots(4))).toEqual({ breakfast: 27, snack1: 13, lunch: 35, dinner: 25 });
  const three = mealShares(servedSlots(3));
  expect(Object.values(three).reduce((a, b) => a + (b ?? 0), 0)).toBeCloseTo(100, 6);
  expect(three.lunch!).toBeCloseTo((30 * 100) / 78, 6);
});

test("one meal's grams: its share of the level's calories, 5 g steps, inside the meal's limits", () => {
  // 1800 × 30 % ÷ 150 kcal per 100 g = 360 g.
  expect(sharePortion("lunch", SLOTS, 1800, 150)).toBe(360);
  // 2200 × 25 % ÷ 150 = 366.7 → 365.
  expect(sharePortion("breakfast", SLOTS, 2200, 150)).toBe(365);
  // Four meals: 1200 × 27 % ÷ 150 = 216 → 215.
  expect(sharePortion("breakfast", servedSlots(4), 1200, 150)).toBe(215);
  // A light snack would need 1000 g: the snack's upper limit.
  expect(sharePortion("snack1", SLOTS, 2000, 20)).toBe(PORTION_LIMITS.snack1[1]);
  // A rich dinner would need 92 g: the dinner's lower limit.
  expect(sharePortion("dinner", SLOTS, 1200, 300)).toBe(PORTION_LIMITS.dinner[0]);
  // A dish without calories keeps its default portion.
  expect(sharePortion("snack2", SLOTS, 1800, 0, 230)).toBe(230);
});

test("fit a day: the total lands within half a step of the target, every portion in 5 g steps inside its limits", () => {
  const five: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "snack1", kcal100: 120, defaultWeight: 180 },
    { slot: "lunch", kcal100: 150, defaultWeight: 350 },
    { slot: "snack2", kcal100: 105, defaultWeight: 200 },
    { slot: "dinner", kcal100: 105, defaultWeight: 300 },
  ];
  for (const target of [1500, 1800, 2000, 2200, 2500]) {
    const grams = fitDay(target, five);
    const halfStep = Math.min(...five.map((meal) => (meal.kcal100 * STEP_G) / 100)) / 2;
    expect(Math.abs(kcalOf(five, grams) - target), `${target}`).toBeLessThanOrEqual(halfStep + 1e-9);
    for (const meal of five) {
      const g = grams[meal.slot]!;
      expect(g % STEP_G, `${target} ${meal.slot}`).toBe(0);
      expect(g).toBeGreaterThanOrEqual(PORTION_LIMITS[meal.slot][0]);
      expect(g).toBeLessThanOrEqual(PORTION_LIMITS[meal.slot][1]);
    }
  }
});

test("fit a four-meal day: no second snack, the total on target, the shares kept roughly", () => {
  const four: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "snack1", kcal100: 120, defaultWeight: 180 },
    { slot: "lunch", kcal100: 120, defaultWeight: 350 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  const grams = fitDay(1200, four);
  expect(Object.keys(grams).sort()).toEqual(["breakfast", "dinner", "lunch", "snack1"]);
  expect(Math.abs(kcalOf(four, grams) - 1200)).toBeLessThanOrEqual(3);
  // Lunch keeps the biggest share (35 %): 1200 × 0.35 ÷ 120 = 350 g, give or take a step.
  expect(Math.abs(grams.lunch! - 350)).toBeLessThanOrEqual(STEP_G);
});

test("fit keeps the limits when the target cannot be reached, and a dish without calories keeps its portion", () => {
  const thin: FitMeal[] = [
    { slot: "breakfast", kcal100: 30, defaultWeight: 300 },
    { slot: "lunch", kcal100: 30, defaultWeight: 350 },
    { slot: "snack2", kcal100: 0, defaultWeight: 230 },
    { slot: "dinner", kcal100: 30, defaultWeight: 300 },
  ];
  const grams = fitDay(2500, thin);
  expect(grams).toEqual({ breakfast: 450, lunch: 650, snack2: 230, dinner: 650 });
});

test("fit a partly filled day: the filled meals aim at their part of the target, so the day is not pushed over later", () => {
  const filled: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 350 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  // Five meals served, three filled: 25 + 30 + 23 = 78 % of 1800 = 1404 kcal.
  const grams = fitDay(1800, filled, SLOTS);
  expect(Math.abs(kcalOf(filled, grams) - 1404)).toBeLessThanOrEqual(3);
  // Each meal stays on its share of the whole day (not stretched over three meals).
  expect(grams).toEqual({ breakfast: 300, lunch: 450, dinner: 275 });
  // Four meals served (27/13/35/25), breakfast and lunch filled: 62 % of 1200 = 744 kcal.
  const four = fitDay(1200, filled.slice(0, 2), servedSlots(4));
  expect(Math.abs(kcalOf(filled.slice(0, 2), four) - 744)).toBeLessThanOrEqual(3);
  // A full day is fitted as before: the default day is the filled meals.
  expect(fitDay(1800, filled, ["breakfast", "lunch", "dinner"])).toEqual(fitDay(1800, filled));
  expect(Math.abs(kcalOf(filled, fitDay(1800, filled)) - 1800)).toBeLessThanOrEqual(3);
});

test("a dish less than 10 days from the day, around the cycle's end too, but not the day itself", () => {
  expect(servedNear([14], 5)).toBe(true);
  expect(servedNear([16], 5)).toBe(false);
  // Exactly 10 days later is allowed (the menu's rule).
  expect(servedNear([15], 5)).toBe(false);
  expect(servedNear([28], 5)).toBe(true);
  expect(servedNear([5], 5)).toBe(false);
  expect(servedNear([], 5)).toBe(false);
});

test("the board from rows and back: one dish per program and meal, a mixed cell for old data, grams per level", () => {
  const programs: BoardProgram[] = [
    { id: "b", name: "BALANCE", color: "#000", active: true, levels: [{ id: "b18", kcal: 1800, mealsPerDay: 5 }, { id: "b22", kcal: 2200, mealsPerDay: 5 }] },
    { id: "l", name: "LIGHT", color: "#000", active: true, levels: [{ id: "l12", kcal: 1200, mealsPerDay: 4 }, { id: "l15", kcal: 1500, mealsPerDay: 5 }] },
  ];
  const rows: BoardRow[] = [
    { variant_id: "b18", slot: "lunch", dish_id: "fillet", weight_g: 300 },
    { variant_id: "b22", slot: "lunch", dish_id: "chicken", weight_g: 360 },
    { variant_id: "l12", slot: "dinner", dish_id: "fish", weight_g: 200 },
    { variant_id: "l15", slot: "dinner", dish_id: "fish", weight_g: 250 },
  ];
  const board = buildBoard(programs, rows);
  expect(board.b.lunch.mixed).toEqual({ b18: "fillet", b22: "chicken" });
  expect(board.b.lunch.dish).toBeNull();
  expect(board.l.dinner).toEqual({ dish: "fish", mixed: null, grams: { l12: "200", l15: "250" }, served: { l12: true, l15: true } });
  expect(boardRows(programs, board)).toEqual(expect.arrayContaining(rows));
  expect(boardRows(programs, board)).toHaveLength(rows.length);

  // A dish for the second snack in both programs: the four-meal level does not get that meal.
  const dish = { kcal: 120, protein: 10, fat: 5, carbs: 12, weight: 180 };
  const next = chooseDish(board, programs, ["b", "l"], "snack2", "yogurt", dish);
  expect(next.l.snack2.grams).toEqual({ l12: "", l15: String(sharePortion("snack2", SLOTS, 1500, 120)) });
  expect(next.b.snack2.grams.b22).toBe(String(sharePortion("snack2", SLOTS, 2200, 120)));
  // Choosing in a mixed cell makes it one dish; the other meals stay as they were.
  // The 1800 level already had the fillet: its 300 g stay; the 2200 level changes dish and gets its share.
  const one = chooseDish(next, programs, ["b"], "lunch", "fillet", dish);
  expect(one.b.lunch.mixed).toBeNull();
  expect(one.b.lunch.dish).toBe("fillet");
  expect(one.b.lunch.grams).toEqual({ b18: "300", b22: String(sharePortion("lunch", SLOTS, 2200, 120)) });
  expect(one.l.dinner).toEqual(board.l.dinner);
  // The same dish again in both programs keeps every level's grams, also typed ones.
  const typed = setGrams(one, programs[1], "dinner", "l15", "260");
  const again = chooseDish(typed, programs, ["b", "l"], "dinner", "fish", dish);
  expect(again.l.dinner.grams).toEqual({ l12: "200", l15: "260" });
  // BALANCE had no dinner: its levels get the share.
  expect(again.b.dinner.grams.b18).toBe(String(sharePortion("dinner", SLOTS, 1800, 120)));
});

test("a program or level the board was not built with reads as empty, and edits to it work", () => {
  const programs: BoardProgram[] = [{ id: "b", name: "BALANCE", color: "#000", active: true, levels: [{ id: "b18", kcal: 1800, mealsPerDay: 5 }] }];
  const board = buildBoard(programs, [{ variant_id: "b18", slot: "lunch", dish_id: "fillet", weight_g: 300 }]);
  // After a refresh: a new level of BALANCE and a new program.
  const later: BoardProgram[] = [
    { ...programs[0], levels: [...programs[0].levels, { id: "b25", kcal: 2500, mealsPerDay: 5 }] },
    { id: "n", name: "NEW", color: "#000", active: false, levels: [{ id: "n14", kcal: 1400, mealsPerDay: 5 }] },
  ];
  expect(programCells(board, later[1]).lunch).toEqual({ dish: null, mixed: null, grams: { n14: "" }, served: { n14: true } });
  expect(boardRows(later, board)).toEqual([{ variant_id: "b18", slot: "lunch", dish_id: "fillet", weight_g: 300 }]);
  const dish = { kcal: 120, protein: 10, fat: 5, carbs: 12, weight: 300 };
  const next = fitProgram(chooseDish(board, later, ["n"], "dinner", "fish", dish), later[0], new Map([["fillet", dish]]));
  expect(next.n.dinner.grams.n14).toBe(String(sharePortion("dinner", SLOTS, 1400, 120)));
  // The new level has no lunch until someone gives it grams.
  expect(boardRows(later, next).filter((row) => row.variant_id === "b25")).toEqual([]);
  expect(next.b.lunch.grams.b18).toBe(String(fitDay(dishKcal(1800), [{ slot: "lunch", kcal100: 120, defaultWeight: 300 }], SLOTS).lunch));
});

// ---------- per calorie level (docs/plans/calorie-levels.md, slice 3) ----------

const LEVELS: BoardProgram = {
  id: "b",
  name: "BALANCE",
  color: "#000",
  active: true,
  levels: [{ id: "b18", kcal: 1800, mealsPerDay: 5 }, { id: "b22", kcal: 2200, mealsPerDay: 5 }],
};
const DISHES = new Map([
  ["oats", { kcal: 150, protein: 6, fat: 5, carbs: 20, weight: 300 }],
  ["yogurt", { kcal: 120, protein: 8, fat: 4, carbs: 12, weight: 180 }],
  ["fillet", { kcal: 120, protein: 20, fat: 3, carbs: 0, weight: 300 }],
  ["soup", { kcal: 60, protein: 3, fat: 2, carbs: 8, weight: 350 }],
  ["fish", { kcal: 150, protein: 18, fat: 6, carbs: 2, weight: 300 }],
]);
const fullDay = (levels: string[]): BoardRow[] =>
  levels.flatMap((variant_id) => [
    { variant_id, slot: "breakfast" as const, dish_id: "oats", weight_g: 300 },
    { variant_id, slot: "snack1" as const, dish_id: "yogurt", weight_g: 150 },
    { variant_id, slot: "lunch" as const, dish_id: "fillet", weight_g: 350 },
    { variant_id, slot: "snack2" as const, dish_id: "yogurt", weight_g: 150 },
    { variant_id, slot: "dinner" as const, dish_id: "fish", weight_g: 300 },
  ]);

test("a level's meals of a day: its count's meals less its skips, plus any it has a dish in", () => {
  // Nothing skipped: the count says.
  expect(daySlots(5, [], [])).toEqual([...SLOTS]);
  expect(daySlots(4, [], [])).toEqual(servedSlots(4));
  // The second snack skipped: it is not needed that day, filled or not.
  expect(daySlots(5, ["breakfast", "lunch"], ["snack2"])).toEqual(["breakfast", "snack1", "lunch", "dinner"]);
  // A meal it has a dish in counts whatever the count or a skip says.
  expect(daySlots(3, ["snack1"], [])).toEqual(["breakfast", "snack1", "lunch", "dinner"]);
  // Complete only when every needed meal has a dish: a missing row is a meal to fill, never a skip.
  expect(dayComplete(5, ["breakfast", "snack1", "lunch", "dinner"], ["snack2"])).toBe(true);
  expect(dayComplete(5, ["breakfast", "snack1", "lunch", "dinner"], [])).toBe(false);
  expect(dayComplete(3, ["breakfast", "lunch", "dinner"])).toBe(true);
  expect(dayComplete(5, [], [...SLOTS])).toBe(true);
});

test("the board reads a level's meals from its skips: a skipped meal is unticked, a missing row is still to fill", () => {
  const rows = fullDay(["b18", "b22"]).filter((row) => !(row.variant_id === "b22" && row.slot === "snack2"));
  // Without a skip, 2200's missing second snack is a meal it still needs.
  const unsaved = buildBoard([LEVELS], rows);
  expect(unsaved.b.snack2.served).toEqual({ b18: true, b22: true });
  expect(levelTotals(unsaved.b, LEVELS.levels[1], DISHES)).toMatchObject({ filled: 4, meals: 5 });
  // With it, 2200 gets four meals that day, all filled.
  const board = buildBoard([LEVELS], rows, [{ variant_id: "b22", slot: "snack2" }]);
  expect(board.b.snack2.served).toEqual({ b18: true, b22: false });
  expect(board.b.snack2.grams.b22).toBe("");
  expect(levelTotals(board.b, LEVELS.levels[1], DISHES)).toMatchObject({ filled: 4, meals: 4 });
  expect(boardSkips([LEVELS], board)).toEqual([{ variant_id: "b22", slot: "snack2" }]);
  // Fit grams fits its four meals to its whole target (a four-meal day without the second snack: 27/13/35/25), the
  // dishes to the target less the drinks, which the day's total counts.
  const fitted = fitProgram(board, LEVELS, DISHES);
  const four = ["breakfast", "snack1", "lunch", "dinner"] as const;
  const meals = four.map((slot) => ({ slot, kcal100: DISHES.get(rows.find((r) => r.slot === slot)!.dish_id)!.kcal, defaultWeight: 300 }));
  const want = fitDay(dishKcal(2200), meals, four);
  for (const slot of four) expect(fitted.b[slot].grams.b22).toBe(String(want[slot]));
  expect(Math.abs(levelTotals(fitted.b, LEVELS.levels[1], DISHES).kcal - 2200)).toBeLessThanOrEqual(5);
  expect(fitted.b.snack2.grams.b22).toBe("");
  // Saved and read back, the level still does not get the meal.
  expect(buildBoard([LEVELS], boardRows([LEVELS], fitted), boardSkips([LEVELS], fitted)).b.snack2.served).toEqual({ b18: true, b22: false });
  // A four-meal level's second snack is not served by its count: no skip is written for it.
  const four4: BoardProgram = { ...LEVELS, levels: [{ id: "l12", kcal: 1200, mealsPerDay: 4 }] };
  expect(boardSkips([four4], buildBoard([four4], []))).toEqual([]);
  // Saved skips the board would not write back (outside the count now, under a dish, another level) do not count.
  const stale = [
    { variant_id: "l12", slot: "snack2" as const },
    { variant_id: "l12", slot: "lunch" as const },
    { variant_id: "l12", slot: "dinner" as const },
    { variant_id: "x", slot: "lunch" as const },
  ];
  expect(liveSkips([four4], [{ variant_id: "l12", slot: "lunch", dish_id: "fillet", weight_g: 300 }], stale)).toEqual([
    { variant_id: "l12", slot: "dinner" },
  ]);
});

test("a tick takes a level's portion off (a skip) or gives it the meal's share; any level may be unticked", () => {
  const board = buildBoard([LEVELS], fullDay(["b18", "b22"]));
  const off = setServed(board, LEVELS, "snack2", "b22", false, DISHES);
  expect(off.b.snack2.served.b22).toBe(false);
  expect(off.b.snack2.grams.b22).toBe("");
  expect(boardRows([LEVELS], off).some((row) => row.variant_id === "b22" && row.slot === "snack2")).toBe(false);
  expect(boardSkips([LEVELS], off)).toEqual([{ variant_id: "b22", slot: "snack2" }]);
  // The last level too: the meal then is on no level's day.
  const none = setServed(off, LEVELS, "snack2", "b18", false, DISHES);
  expect(boardRows([LEVELS], none).some((row) => row.slot === "snack2")).toBe(false);
  expect(boardSkips([LEVELS], none)).toHaveLength(2);
  expect(missingPortion([LEVELS], none)).toBeNull();
  // On again: the skip goes, the snack's share of 2200 over its five meals.
  const on = setServed(off, LEVELS, "snack2", "b22", true, DISHES);
  expect(on.b.snack2.grams.b22).toBe(String(sharePortion("snack2", SLOTS, 2200, 120)));
  expect(boardSkips([LEVELS], on)).toEqual([]);
  // Removing the dish keeps the ticks: 2200 still skips the meal, 1800 still needs it (to fill).
  expect(clearDish(off, LEVELS, "snack2").b.snack2).toMatchObject({ dish: null, served: { b18: true, b22: false } });
  // An empty meal is unticked the same way.
  const empty = buildBoard([LEVELS], []);
  expect(boardSkips([LEVELS], setServed(empty, LEVELS, "dinner", "b18", false, DISHES))).toEqual([{ variant_id: "b18", slot: "dinner" }]);
  // A choice for the program keeps the untick.
  const chosen = chooseDish(off, [LEVELS], ["b"], "snack2", "oats", DISHES.get("oats")!);
  expect(chosen.b.snack2).toMatchObject({ dish: "oats", served: { b18: true, b22: false } });
  expect(chosen.b.snack2.grams.b22).toBe("");
  // Keys of the day's skips do not depend on their order.
  expect(skipsKey([{ variant_id: "a", slot: "lunch" }, { variant_id: "b", slot: "dinner" }])).toBe(
    skipsKey([{ variant_id: "b", slot: "dinner" }, { variant_id: "a", slot: "lunch" }]),
  );
});

test("a level's own dish: the meal shows each level's dish, the same dish again makes it one, a program choice sets all", () => {
  const board = buildBoard([LEVELS], fullDay(["b18", "b22"]));
  const own = chooseLevelDish(board, LEVELS, "lunch", "b22", "soup", DISHES.get("soup")!);
  expect(own.b.lunch.dish).toBeNull();
  expect(own.b.lunch.mixed).toEqual({ b18: "fillet", b22: "soup" });
  // 1800 keeps its fillet and grams; 2200 gets the soup's share of its day.
  expect(own.b.lunch.grams).toEqual({ b18: "350", b22: String(sharePortion("lunch", SLOTS, 2200, 60, 350)) });
  // Saved and read back: still each level's own dish.
  expect(buildBoard([LEVELS], boardRows([LEVELS], own)).b.lunch.mixed).toEqual({ b18: "fillet", b22: "soup" });
  // The fillet for 2200 again: one dish for the meal.
  const back = chooseLevelDish(own, LEVELS, "lunch", "b22", "fillet", DISHES.get("fillet")!);
  expect(back.b.lunch).toMatchObject({ dish: "fillet", mixed: null });
  // The program's choice gives every level the same dish.
  const all = chooseDish(own, [LEVELS], ["b"], "lunch", "fish", DISHES.get("fish")!);
  expect(all.b.lunch).toMatchObject({ dish: "fish", mixed: null });
  // A level's own dish in a meal it did not get ticks it.
  const unticked = setServed(board, LEVELS, "snack1", "b22", false, DISHES);
  const ticked = chooseLevelDish(unticked, LEVELS, "snack1", "b22", "oats", DISHES.get("oats")!);
  expect(ticked.b.snack1.served.b22).toBe(true);
  expect(ticked.b.snack1.mixed).toEqual({ b18: "yogurt", b22: "oats" });
});

// The levels' own recipes (migration 0050): 1800 and 2200 each have a copy of the plov, 2500 has none, and 2200's copy of
// the fish is switched off.
const OWN: BoardProgram = {
  id: "o",
  name: "O",
  color: "#000",
  active: true,
  levels: [
    { id: "o18", kcal: 1800, mealsPerDay: 5 },
    { id: "o22", kcal: 2200, mealsPerDay: 5 },
    { id: "o25", kcal: 2500, mealsPerDay: 5 },
  ],
};
const ownDish = (id: string, kcal: number, weight: number, base: string | null = null, level: string | null = null, active = true) => ({
  id, kcal, protein: 8, fat: 6, carbs: 20, weight, base, level, active,
});
const OWN_DISHES = [
  ownDish("plov", 160, 320),
  ownDish("plov@o18", 140, 330, "plov", "o18"),
  ownDish("plov@o22", 175, 340, "plov", "o22"),
  ownDish("fish", 150, 300),
  ownDish("fish@o18", 130, 310, "fish", "o18"),
  ownDish("fish@o22", 120, 310, "fish", "o22", false),
];
const RECIPES = levelRecipesOf(OWN_DISHES);
const plov = OWN_DISHES[0];
const lunchShare = (kcal: number, kcal100: number) => String(sharePortion("lunch", SLOTS, kcal, kcal100));

test("a dish with copies for some levels: each level gets its own copy at its own portion, the others the main dish at their share", () => {
  const empty = buildBoard([OWN], [], [], RECIPES);
  const board = chooseDish(empty, [OWN], ["o"], "lunch", "plov", plov, RECIPES);
  const lunch = board.o.lunch;
  expect(boardRows([OWN], board).map((row) => row.dish_id)).toEqual(["plov@o18", "plov@o22", "plov"]);
  // A copy's own portion (the kitchen PDF's), the meal's share for the level on the main dish.
  expect(lunch.grams).toEqual({ o18: "330", o22: "340", o25: lunchShare(2500, 160) });
  // The meal still reads as one dish, and reads back the same.
  expect(shownCellDish(lunch, RECIPES.mainOf)).toBe("plov");
  expect(buildBoard([OWN], boardRows([OWN], board), [], RECIPES).o.lunch.mixed).toEqual(lunch.mixed);

  // An old row on the main dish reads as the level's copy at its own portion; a copy keeps its grams, also when chosen again.
  const old = buildBoard(
    [OWN],
    [
      { variant_id: "o18", slot: "lunch", dish_id: "plov@o18", weight_g: 333 },
      { variant_id: "o22", slot: "lunch", dish_id: "plov", weight_g: 444 },
      { variant_id: "o25", slot: "lunch", dish_id: "plov", weight_g: 555 },
    ],
    [],
    RECIPES,
  );
  expect(old.o.lunch.mixed).toEqual({ o18: "plov@o18", o22: "plov@o22", o25: "plov" });
  expect(old.o.lunch.grams).toEqual({ o18: "333", o22: "340", o25: "555" });
  const again = chooseDish(old, [OWN], ["o"], "lunch", "plov", plov, RECIPES).o.lunch;
  expect(again.mixed).toEqual({ o18: "plov@o18", o22: "plov@o22", o25: "plov" });
  expect(again.grams).toEqual({ o18: "333", o22: "340", o25: "555" });

  // A copy that is switched off is not given: the main dish.
  const fish = chooseDish(empty, [OWN], ["o"], "lunch", "fish", OWN_DISHES[3], RECIPES).o.lunch;
  expect(fish.mixed).toEqual({ o18: "fish@o18", o22: "fish", o25: "fish" });

  // In the 30 days too.
  const cycle = chooseCycleDish(empty, OWN, "lunch", "plov", plov, RECIPES.dishes, RECIPES);
  expect(cycle.o.lunch.mixed).toEqual(lunch.mixed);
  expect(cycle.o.lunch.grams).toMatchObject({ o18: "330", o22: "340" });
});

test("in the 30 days a fitted day with an old row on the main dish is fitted again around the level's copy; a tuned one is not", () => {
  const program: BoardProgram = { ...OWN, levels: [OWN.levels[0]] };
  const soup = ownDish("soup", 60, 350);
  const oats = ownDish("oats", 150, 300);
  const recipes = levelRecipesOf([...OWN_DISHES, soup, oats]);
  const pick = (rows: BoardRow[]) =>
    chooseCycleDish(buildBoard([program], rows, [], recipes), program, "dinner", "soup", soup, recipes.dishes, recipes, buildBoard([program], rows));
  const total = (board: ReturnType<typeof buildBoard>) => levelTotals(programCells(board, program), program.levels[0], recipes.dishes).kcal;

  // A full day fitted to 1800 with the plov itself at lunch, saved before 1800 had its own copy (330 g of 140 kcal).
  const slots = { breakfast: "oats", snack1: "soup", lunch: "plov", snack2: "soup", dinner: "plov" } as const;
  const rows = SLOTS.map((slot) => ({ variant_id: "o18", slot, dish_id: slots[slot as keyof typeof slots], weight_g: 300 }));
  // Fitted while 1800 had no copies.
  const fitted = boardRows([program], fitProgram(buildBoard([program], rows), program, recipes.dishes));
  const again = pick(fitted);
  expect(again.o.lunch).toMatchObject({ dish: "plov@o18", grams: { o18: "330" } });
  expect(again).toEqual(
    fitProgram(chooseDish(buildBoard([program], fitted, [], recipes), [program], ["o"], "dinner", "soup", soup, recipes), program, recipes.dishes),
  );
  // Without the re-fit the day stays further from its 1800 kcal.
  const unfitted = chooseDish(buildBoard([program], fitted, [], recipes), [program], ["o"], "dinner", "soup", soup, recipes);
  expect(Math.abs(total(again) - 1800)).toBeLessThanOrEqual(10);
  expect(Math.abs(total(unfitted) - 1800)).toBeGreaterThan(50);

  // Breakfast tuned by hand: it keeps its grams.
  const tuned = fitted.map((row) => (row.slot === "breakfast" ? { ...row, weight_g: 222 } : row));
  expect(pick(tuned).o.breakfast.grams.o18).toBe("222");
});

test("one level's own dish, a tick and a level without a row take that level's own copy, never another level's", () => {
  const empty = buildBoard([OWN], [], [], RECIPES);
  const fish = chooseDish(empty, [OWN], ["o"], "lunch", "fish", OWN_DISHES[3], RECIPES);
  const own = chooseLevelDish(fish, OWN, "lunch", "o22", "plov", plov, RECIPES).o.lunch;
  expect(own.mixed).toEqual({ o18: "fish@o18", o22: "plov@o22", o25: "fish" });
  expect(own.grams.o22).toBe("340");

  // Only 1800 has the meal saved, the others are skipped: ticking them gives 2200 its copy and 2500 the main dish.
  const one = buildBoard(
    [OWN],
    [{ variant_id: "o18", slot: "lunch", dish_id: "plov@o18", weight_g: 330 }],
    [{ variant_id: "o22", slot: "lunch" }, { variant_id: "o25", slot: "lunch" }],
    RECIPES,
  );
  expect(boardRows([OWN], one)).toHaveLength(1);
  const ticked = setServed(setServed(one, OWN, "lunch", "o22", true, RECIPES.dishes, RECIPES), OWN, "lunch", "o25", true, RECIPES.dishes, RECIPES);
  expect(boardRows([OWN], ticked).map((row) => row.dish_id)).toEqual(["plov@o18", "plov@o22", "plov"]);

  // A level whose copy was switched off since, unticked and ticked again, comes back with the main dish at its share.
  const off = buildBoard([OWN], [{ variant_id: "o22", slot: "lunch", dish_id: "fish@o22", weight_g: 310 }], [], RECIPES);
  expect(boardRows([OWN], off)).toEqual([{ variant_id: "o22", slot: "lunch", dish_id: "fish@o22", weight_g: 310 }]);
  const back = setServed(setServed(off, OWN, "lunch", "o22", false, RECIPES.dishes, RECIPES), OWN, "lunch", "o22", true, RECIPES.dishes, RECIPES);
  expect(boardRows([OWN], back)).toEqual([{ variant_id: "o22", slot: "lunch", dish_id: "fish", weight_g: Number(lunchShare(2200, 150)) }]);
});

test("a day copied to another: each level's own copy in use, else the main dish; the meals not copied stay as they are", () => {
  const source = buildBoard(
    [OWN],
    [
      { variant_id: "o18", slot: "lunch", dish_id: "plov", weight_g: 400 },
      { variant_id: "o22", slot: "lunch", dish_id: "plov@o22", weight_g: 333 },
      { variant_id: "o25", slot: "lunch", dish_id: "plov", weight_g: 555 },
      // 2200's copy of the fish is switched off now: the main dish is copied, at the level's share.
      { variant_id: "o22", slot: "dinner", dish_id: "fish@o22", weight_g: 310 },
    ],
    [],
    RECIPES,
  );
  const copied = copyIntoDay([OWN], source, { rows: [], skips: [] }, ["lunch", "dinner"], RECIPES);
  expect(copied.rows).toEqual([
    { variant_id: "o18", slot: "lunch", dish_id: "plov@o18", weight_g: 330 },
    { variant_id: "o22", slot: "lunch", dish_id: "plov@o22", weight_g: 333 },
    { variant_id: "o25", slot: "lunch", dish_id: "plov", weight_g: 555 },
    { variant_id: "o22", slot: "dinner", dish_id: "fish", weight_g: sharePortion("dinner", SLOTS, 2200, 150) },
  ]);
  // The target's other meals are not written, an old row on the main dish either.
  const target: BoardRow[] = [{ variant_id: "o18", slot: "dinner", dish_id: "plov", weight_g: 410 }];
  const lunch = copyIntoDay([OWN], source, { rows: target, skips: [] }, ["lunch"], RECIPES);
  expect(lunch.rows.filter((row) => row.slot === "dinner")).toEqual(target);
  // Copied again: nothing changes.
  expect(copyIntoDay([OWN], source, { rows: copied.rows, skips: [] }, ["lunch", "dinner"], RECIPES).changes).toEqual([]);
});

test("a ticked level without a portion is caught before saving; an empty meal is still to fill, not missing", () => {
  const board = buildBoard(
    [LEVELS],
    fullDay(["b18"]).filter((row) => row.slot !== "dinner"),
    (["breakfast", "snack1", "lunch", "snack2"] as const).map((slot) => ({ variant_id: "b22", slot })),
  );
  // 2200 skips the meals 1800 has, and the empty dinner is still to fill for both. Nothing is missing.
  expect(missingPortion([LEVELS], board)).toBeNull();
  const typed = setGrams(board, LEVELS, "lunch", "b18", "");
  expect(missingPortion([LEVELS], typed)).toMatchObject({ level: { id: "b18" }, slot: "lunch" });
  const ticked = setServed(board, LEVELS, "lunch", "b22", true, DISHES);
  expect(missingPortion([LEVELS], ticked)).toBeNull();
  expect(ticked.b.lunch.grams.b22).not.toBe("");
  // A level with no row and no skip where the others have a dish needs its portion.
  expect(missingPortion([LEVELS], buildBoard([LEVELS], fullDay(["b18"])))).toMatchObject({ level: { id: "b22" } });
});

test("the 30 days and a level's re-fit count a day's meals per level with its skips, as the board does", () => {
  const program: BoardProgram = { ...LEVELS };
  const rows = fullDay(["b18", "b22"])
    .filter((row) => !(row.variant_id === "b22" && row.slot === "snack2"))
    .map((row) => ({ ...row, cycle_day: 1 }));
  // Without the skip, 2200's second snack is a meal to fill: nine of ten.
  expect(buildCycle(program, rows).days[0]).toMatchObject({ filled: 9, needed: 10 });
  // With it, 2200 gets four meals on day 1: the day is complete with nine of nine.
  const skips = [{ variant_id: "b22", slot: "snack2" as const, cycle_day: 1 }];
  expect(buildCycle(program, rows, skips).days[0]).toMatchObject({ filled: 9, needed: 9 });
  // Day 2 has nothing: every meal of both levels is still to fill.
  expect(buildCycle(program, rows, skips).days[1]).toMatchObject({ filled: 0, needed: 10 });

  // 2200's calories change: its four meals are fitted to the whole new target (less the drinks), not to four fifths of it.
  const own = rows.filter((row) => row.variant_id === "b22");
  const dishes = new Map([...DISHES].map(([id, d]) => [id, { kcal: d.kcal, weight: d.weight }]));
  const next = refitLevel(own, dishes, 2400, 5, { skips });
  const kcal = next.reduce((sum, row) => sum + (dishes.get(row.dish_id)!.kcal * row.weight_g) / 100, 0);
  expect(next.map((row) => row.slot)).toEqual(["breakfast", "snack1", "lunch", "dinner"]);
  expect(Math.abs(kcal + DRINKS_KCAL_PER_DAY - 2400)).toBeLessThanOrEqual(5);
});

// ---------- the board in the browser ----------

/** `role`: "manager" opens the board as a manager (the mock's "staff-manager-" sessions); the owner otherwise. */
async function openBoard(
  page: Page,
  adminURL: (path?: string) => string,
  title: string,
  project: string,
  path = "/menu?day=3",
  role: "owner" | "manager" = "owner",
) {
  const who = role === "manager" ? "staff-manager" : "staff";
  const session = `${who}-${project}-board-${title.replace(/\W+/g, "-").slice(0, 40)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL(path));
  expect(response?.status()).toBe(200);
  // Hydrated: the top bar's slots fill only then, so Save there means the board takes clicks (on the 30 days: the
  // view tabs, the current one marked).
  if (path.startsWith("/menu/cycle")) await expect(viewTab(page, "cycle")).toHaveAttribute("aria-current", "page");
  else await expect(saveButton(page)).toBeVisible();
  // The program cards, the days and the tiles rise in one after another (docs/plans/warm-wide-motion.md, slice 9):
  // measured boxes are where they stay once that is over.
  await entranceSettled(page);
}

const saveButton = (page: Page) => page.locator(".adm-topbar").getByRole("button", { name: m.saveDay });
/** Kitchen → Menu's view tabs in the top bar: the day board and the 30 days. */
const viewTab = (page: Page, tab: "day" | "cycle") =>
  page.locator(".adm-topbar").getByRole("navigation", { name: m.tabsAria }).getByRole("link", { name: m.tabs[tab], exact: true });
/** On a phone the board shows one program at a time: put `program` on screen (nothing to do on a wide window). */
async function onScreen(page: Page, program: string) {
  const programs = page.getByRole("group", { name: m.programsSwitchAria }).filter({ visible: true });
  if ((await programs.count()) === 0) return;
  const button = programs.getByRole("button", { name: program, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}
const card = async (page: Page, program: string) => {
  await onScreen(page, program);
  return page.getByRole("region", { name: program, exact: true }).filter({ visible: true });
};
const cell = async (page: Page, program: string, slot: (typeof SLOTS)[number], dish: string | null = null) => {
  await onScreen(page, program);
  return page.getByRole("button", { name: m.cellAria(program, m.slots[slot], dish), exact: true }).filter({ visible: true });
};
const grams = async (page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) => {
  await onScreen(page, program);
  return page.getByRole("textbox", { name: m.gramsAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true });
};
const dialog = (page: Page) => page.getByRole("dialog");
const option = (box: Locator, name: string) => box.getByRole("button", { name: new RegExp(name) });
/**
 * A dish button (on the board or in the 30 days) opens the quick dish search in place (docs/plans/menu-editing-ease.md,
 * item 2); its "All dishes" opens the full picker, which these checks use (macros, menu days, the other programs' ticks).
 */
async function openFull(page: Page, button: Locator) {
  await button.click();
  const quick = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
  await quick.getByRole("button", { name: m.edit.quickAll }).click();
  await expect(quick).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
}

test("choose a dish: the grams of every level come from the meal's share; breakfast goes to every program, a snack only to this one", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);

  await openFull(page, await cell(page, "BALANCE", "breakfast"));
  const picker = dialog(page);
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("heading")).toHaveText(m.pickerTitle(m.slots.breakfast, "BALANCE"));
  // Breakfast is shared: the other program is ticked.
  await expect(picker.getByRole("checkbox", { name: "LIGHT" })).toBeChecked();
  // The omelette is on day 1, two days before day 3.
  const omelette = option(picker, "Омлет");
  await expect(omelette).toContainText(m.servedOn("1"));
  await expect(omelette).toContainText(m.recent(10));
  await omelette.click();
  await expect(picker).toBeHidden();
  // Focus is back on the meal's button.
  await expect(await cell(page, "BALANCE", "breakfast", "Омлет")).toBeFocused();

  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1800, 150)));
  await expect(await grams(page, "BALANCE", 2200, "breakfast")).toHaveValue("365");
  await expect(await grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("215");
  await expect(await grams(page, "LIGHT", 1500, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1500, 150)));
  await expect(await cell(page, "LIGHT", "breakfast", "Омлет")).toBeVisible();

  // A snack is the program's own: the ticks start off.
  await openFull(page, await cell(page, "BALANCE", "snack1"));
  await expect(dialog(page).getByRole("checkbox", { name: "LIGHT" })).not.toBeChecked();
  await option(dialog(page), "Куриное филе").click();
  await expect(await cell(page, "BALANCE", "snack1", "Куриное филе на пару")).toBeVisible();
  await expect(await cell(page, "LIGHT", "snack1")).toBeVisible();

  // The second snack for LIGHT: the four-meal level does not get it.
  await openFull(page, await cell(page, "LIGHT", "snack2"));
  await option(dialog(page), "Курица с морковью").click();
  await expectNotServedRow(page, "LIGHT", 1200, "snack2");
  await expect(await grams(page, "LIGHT", 1500, "snack2")).toHaveValue(String(sharePortion("snack2", SLOTS, 1500, 150)));

  // Saved in one go, and read back after a reload.
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toBeVisible();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toHaveCount(0);
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(await grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("215");
  await expect(await grams(page, "BALANCE", 1800, "snack1")).toHaveValue(String(sharePortion("snack1", SLOTS, 1800, 120)));
  await expectNotServedRow(page, "LIGHT", 1200, "snack2");
});

test("fit grams: three of five meals get their part of the day, a full day lands on target, and the print opens per level", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = () => card(page, "BALANCE");
  // Day 1 as saved: 200 / 350 / 300 g for 1800 is 1170 kcal, 1232 with the drinks, off the target.
  await expect(await balance()).toContainText(m.offTarget("-568"));
  await (await balance()).getByRole("button", { name: m.fitAria("BALANCE") }).click();

  // Three of five meals: each keeps its share of the whole day's dishes (78 % of the target less the drinks), the
  // snacks' part stays free.
  const three: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 300 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  for (const kcal of [1800, 2200]) {
    const fitted = fitDay(dishKcal(kcal), three, SLOTS);
    for (const meal of three) await expect(await grams(page, "BALANCE", kcal, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  }
  await expect((await balance()).getByText(m.withinTarget)).toHaveCount(0);
  // LIGHT was not touched.
  await expect(await grams(page, "LIGHT", 1200, "lunch")).toHaveValue("250");

  // Both snacks in: the full day lands on target.
  await openFull(page, await cell(page, "BALANCE", "snack1"));
  await option(dialog(page), "Куриное филе").click();
  await openFull(page, await cell(page, "BALANCE", "snack2"));
  await option(dialog(page), "Курица с морковью").click();
  await (await balance()).getByRole("button", { name: m.fitAria("BALANCE") }).click();
  const five: FitMeal[] = [
    three[0],
    { slot: "snack1", kcal100: 120, defaultWeight: 300 },
    three[1],
    { slot: "snack2", kcal100: 150, defaultWeight: 300 },
    three[2],
  ];
  for (const kcal of [1800, 2200]) {
    const fitted = fitDay(dishKcal(kcal), five);
    for (const meal of five) await expect(await grams(page, "BALANCE", kcal, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  }
  await expect((await balance()).getByText(m.withinTarget)).toHaveCount(2);

  // Each level prints its own day (with unsaved changes the page asks first).
  const print = (await balance()).getByRole("link", { name: m.printLevel("BALANCE", 2200) });
  await expect(print).toHaveAttribute("href", "/menu/print?variant=e2e-balance-2200&day=1");
  await print.click();
  await expect(page.getByRole("alertdialog")).toContainText(m.leaveTitle(1));
  await page.getByRole("button", { name: m.stay }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page).toHaveURL(/\/menu\?day=1$/);
});

test("the same dish again keeps its grams, in every ticked program; a new dish gets its share", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("210");
  await openFull(page, await cell(page, "BALANCE", "breakfast", "Омлет"));
  await expect(dialog(page).getByRole("checkbox", { name: "LIGHT" })).toBeChecked();
  await option(dialog(page), "Омлет").click();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("210");
  await expect(await grams(page, "BALANCE", 2200, "breakfast")).toHaveValue("250");
  await expect(await grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("150");
  await expect(await grams(page, "LIGHT", 1500, "breakfast")).toHaveValue("180");

  // Another dish, for BALANCE only: its grams come from the share; LIGHT keeps the omelette.
  await openFull(page, await cell(page, "BALANCE", "breakfast", "Омлет"));
  await dialog(page).getByRole("checkbox", { name: "LIGHT" }).uncheck();
  await option(dialog(page), "Куриное филе").click();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1800, 120)));
  await expect(await cell(page, "LIGHT", "breakfast", "Омлет")).toBeVisible();
  await expect(await grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("150");
});

/** A second tab of the same person (same session, so the same mock menu): "someone else" on the same day. */
async function secondTab(page: Page, adminURL: (path?: string) => string, path = "/menu?day=1") {
  const other = await page.context().newPage();
  await other.goto(adminURL(path));
  await expect(saveButton(other)).toBeVisible();
  return other;
}

test("a save that would change a meal someone else changed meanwhile is refused, and writes nothing", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const other = await secondTab(page, adminURL);
  await (await grams(other, "LIGHT", 1500, "lunch")).fill("320");
  await saveButton(other).click();
  await expect(other.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();

  // The first tab still shows 300 g and changes the same meal, and another one.
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("330");
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("210");
  await saveButton(page).click();
  await expect(page.getByText(m.changedElsewhere).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(m.unsaved, { exact: true }).filter({ visible: true })).toBeVisible();

  const check = await secondTab(page, adminURL);
  await expect(await grams(check, "LIGHT", 1500, "lunch")).toHaveValue("320");
  await expect(await grams(check, "BALANCE", 1800, "breakfast")).toHaveValue("200");
});

test("a save writes only the meals changed on this board, and keeps what someone else changed elsewhere", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const other = await secondTab(page, adminURL);
  await (await grams(other, "LIGHT", 1500, "lunch")).fill("320");
  await saveButton(other).click();
  await expect(other.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();

  // The first tab (still showing 300 g there) changes other meals: a portion, and a dish taken off.
  await (await grams(page, "BALANCE", 1800, "dinner")).fill("310");
  await openFull(page, await cell(page, "LIGHT", "breakfast", "Омлет"));
  await dialog(page).getByRole("button", { name: m.removeDish }).click();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  // The board reloads its day after the save: the other tab's 320 g show here too.
  await expect(await grams(page, "LIGHT", 1500, "lunch")).toHaveValue("320");
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toHaveCount(0);

  const check = await secondTab(page, adminURL);
  await expect(await grams(check, "LIGHT", 1500, "lunch")).toHaveValue("320");
  await expect(await grams(check, "BALANCE", 1800, "dinner")).toHaveValue("310");
  await expect(await grams(check, "BALANCE", 2200, "dinner")).toHaveValue("370");
  await expect(await cell(check, "LIGHT", "breakfast")).toBeVisible();
  await expect(await cell(check, "BALANCE", "breakfast", "Омлет")).toBeVisible();
});

test("a meal with different dishes per level says so, and one choice makes it one dish", async ({ page, adminURL }, info) => {
  // An old link with ?variant= opens the day of the board.
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?variant=e2e-balance-1800&day=2");
  const balance = () => card(page, "BALANCE");
  await expect((await balance()).getByText(m.mixed)).toBeVisible();
  await expect(await balance()).toContainText("Куриное филе на пару");
  await expect(await balance()).toContainText("Курица с морковью");
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("300");
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("360");

  await openFull(page, await cell(page, "BALANCE", "lunch"));
  // Search in Uzbek finds the fillet.
  await dialog(page).getByRole("searchbox", { name: m.search }).fill("bugʻda");
  await expect(dialog(page).getByRole("listitem")).toHaveCount(1);
  await option(dialog(page), "Куриное филе").click();
  await expect((await balance()).getByText(m.mixed)).toHaveCount(0);
  await expect(await cell(page, "BALANCE", "lunch", "Куриное филе на пару")).toBeVisible();
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 120)));
});

test("the picker: nothing found says so, Escape closes it and gives focus back, a dish comes off the meal", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=20");
  await openFull(page, await cell(page, "LIGHT", "dinner"));
  const search = dialog(page).getByRole("searchbox", { name: m.search });
  await search.fill("пицца");
  await expect(dialog(page).getByText(m.noMatches)).toBeVisible();
  await search.fill("omlet");
  // Day 20 is 11 days from day 1 around the cycle: not recent.
  const omelette = option(dialog(page), "Омлет");
  await expect(omelette).toContainText(m.servedOn("1"));
  await expect(omelette).not.toContainText(m.recent(10));
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(await cell(page, "LIGHT", "dinner")).toBeFocused();

  // Dinner is shared by default: untick BALANCE, so only LIGHT gets it.
  await openFull(page, await cell(page, "LIGHT", "dinner"));
  await dialog(page).getByRole("checkbox", { name: "BALANCE" }).uncheck();
  await option(dialog(page), "Омлет").click();
  await expect(await cell(page, "BALANCE", "dinner")).toBeVisible();
  await expect(await grams(page, "LIGHT", 1200, "dinner")).toHaveValue(String(sharePortion("dinner", servedSlots(4), 1200, 150)));
  await openFull(page, await cell(page, "LIGHT", "dinner", "Омлет"));
  await dialog(page).getByRole("button", { name: m.removeDish }).click();
  await expect(await cell(page, "LIGHT", "dinner")).toBeVisible();
  await expect(await grams(page, "LIGHT", 1200, "dinner")).toHaveCount(0);
  // Back to the saved (empty) day: nothing unsaved.
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toHaveCount(0);
});

test("grams out of range are refused before anything is sent", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("0");
  await saveButton(page).click();
  await expect(page.getByText(m.weightRange(1, 2000)).filter({ visible: true })).toBeVisible();
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("320");
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
});

/** Opens one level's menu in one meal ("…", named for the level and meal). */
async function levelMenu(page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) {
  await onScreen(page, program);
  await page.getByRole("button", { name: m.levelActionsAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}
/** Whether a level gets a meal: its menu's "serve" item is ticked. The menu is closed again. */
async function expectServed(page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number], on: boolean) {
  const item = (await levelMenu(page, program, kcal, slot)).getByRole("menuitemcheckbox", { name: m.serveItem(kcal), exact: true });
  if (on) await expect(item).toBeChecked();
  else await expect(item).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}
/** Serves a level a meal or stops serving it, through its menu (which closes); the board's own setServed is tested above. */
async function serveVia(page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number], on: boolean) {
  const item = (await levelMenu(page, program, kcal, slot)).getByRole("menuitemcheckbox", { name: m.serveItem(kcal), exact: true });
  if (on) await expect(item).not.toBeChecked();
  else await expect(item).toBeChecked();
  await item.click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}
/** A level that does not get a meal shows "not served" in its row, with no grams. */
async function expectNotServedRow(page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) {
  await expect(await grams(page, program, kcal, slot)).toHaveCount(0);
  await expectServed(page, program, kcal, slot, false);
}

test("one calorie level takes its own dish in a meal; the meal shows each level's dish, and a choice for the program sets all", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = () => card(page, "BALANCE");

  await (await levelMenu(page, "BALANCE", 2200, "lunch")).getByRole("menuitem", { name: m.levelDishItem(2200), exact: true }).click();
  const picker = dialog(page);
  await expect(picker.getByRole("heading")).toHaveText(m.pickerTitle(m.slots.lunch, "BALANCE 2200"));
  await expect(picker.getByText(m.levelPickerLead(1, 2200))).toBeVisible();
  // One level only: no other programs to tick, nothing to remove.
  await expect(picker.getByRole("checkbox")).toHaveCount(0);
  await expect(picker.getByRole("button", { name: m.removeDish })).toHaveCount(0);
  await option(picker, "Курица с морковью").click();
  await expect(picker).toBeHidden();

  await expect((await balance()).getByText(m.mixed)).toBeVisible();
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("350");
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 150)));
  // LIGHT keeps its lunch.
  await expect(await cell(page, "LIGHT", "lunch", "Куриное филе на пару")).toBeVisible();

  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect((await card(page, "BALANCE")).getByText(m.mixed)).toBeVisible();
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 150)));

  // The program's dish again for every level.
  await openFull(page, await cell(page, "BALANCE", "lunch"));
  await dialog(page).getByRole("checkbox", { name: "LIGHT" }).uncheck();
  await option(dialog(page), "Куриное филе").click();
  await expect((await card(page, "BALANCE")).getByText(m.mixed)).toHaveCount(0);
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("350");
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 120)));
});

test("a level's meals are ticked per day: an unticked meal leaves its day, Fit grams fits the rest to its target, and it is kept", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = () => card(page, "BALANCE");
  // Both snacks for BALANCE (snacks are the program's own: LIGHT is not ticked).
  await openFull(page, await cell(page, "BALANCE", "snack1"));
  await option(dialog(page), "Куриное филе").click();
  await openFull(page, await cell(page, "BALANCE", "snack2"));
  await option(dialog(page), "Курица с морковью").click();

  // 2200 does not get the second snack today.
  await serveVia(page, "BALANCE", 2200, "snack2", false);
  // Its row says so: no grams, "not served".
  await expect(await grams(page, "BALANCE", 2200, "snack2")).toHaveCount(0);
  await expect((await balance()).getByText(m.notServed, { exact: true })).toHaveCount(1);
  // Any level may be unticked, the last one too.
  await expectServed(page, "BALANCE", 1800, "snack2", true);
  await expect(await balance()).toContainText(m.meals(4, 4));

  // Fit grams: 2200's four meals reach its whole target, 1800's five reach its own.
  await (await balance()).getByRole("button", { name: m.fitAria("BALANCE") }).click();
  const four: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "snack1", kcal100: 120, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 300 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  const fitted = fitDay(dishKcal(2200), four, four.map((meal) => meal.slot));
  for (const meal of four) await expect(await grams(page, "BALANCE", 2200, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  await expect((await balance()).getByText(m.withinTarget)).toHaveCount(2);

  // Saved and read back: 2200 still does not get the second snack.
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expectNotServedRow(page, "BALANCE", 2200, "snack2");
  await expectServed(page, "BALANCE", 1800, "snack2", true);
  await expect((await card(page, "BALANCE")).getByText(m.withinTarget)).toHaveCount(2);

  // Ticked again: the meal's share of 2200's five-meal day.
  await serveVia(page, "BALANCE", 2200, "snack2", true);
  await expect(await grams(page, "BALANCE", 2200, "snack2")).toHaveValue(String(sharePortion("snack2", SLOTS, 2200, 150)));
});

test("a ticked level without grams is refused before anything is sent", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("");
  await saveButton(page).click();
  await expect(page.getByText(m.missingPortion("BALANCE", 1800, m.slots.breakfast)).filter({ visible: true })).toBeVisible();
  // Unticked instead, it saves.
  await serveVia(page, "BALANCE", 1800, "breakfast", false);
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
});

test("an empty meal is still to fill for every level that needs it, until a level is unticked there, and that is kept", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = () => card(page, "BALANCE");
  // Day 1 has breakfast, lunch and dinner: both snacks are still to fill for BALANCE's five-meal levels.
  await expect((await balance()).getByText(m.meals(3, 5))).toHaveCount(2);
  for (const kcal of [1800, 2200]) {
    for (const slot of ["snack1", "snack2"] as const) {
      await serveVia(page, "BALANCE", kcal, slot, false);
    }
  }
  await expect((await balance()).getByText(m.meals(3, 3))).toHaveCount(2);
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expectServed(page, "BALANCE", 2200, "snack1", false);
  await expect((await card(page, "BALANCE")).getByText(m.meals(3, 3))).toHaveCount(2);
  // LIGHT was not touched: its snacks are still to fill.
  await expectServed(page, "LIGHT", 1500, "snack2", true);
});

// ---------- layout ----------

/** The tops of each card's rows (head, five meals, totals). */
async function rowTops(page: Page, program: string) {
  return (await card(page, program)).evaluate((node) => Array.from(node.children).map((child) => Math.round(child.getBoundingClientRect().top)));
}

async function expectFits(page: Page, where: string) {
  await page.evaluate(() => document.fonts.ready);
  const sideways = await page.evaluate(() => {
    const main = document.querySelector("main")!;
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, main.scrollWidth - main.clientWidth);
  });
  expect.soft(sideways, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(0);
  const fit = await page.evaluate(inspectFit);
  expect.soft(fit.cut, `${where}: words cut sideways`).toEqual([]);
  expect.soft(fit.clamped, `${where}: words cut by a clamp`).toEqual([]);
  expect.soft(fit.scrollers, `${where}: sideways scrollers inside <main>`).toEqual([]);
  expect.soft(fit.offCentre, `${where}: controls of one row off its centre line`).toEqual([]);
  expect.soft(fit.fieldRows, `${where}: fields of one row that do not start level`).toEqual([]);
  expect.soft(fit.insets, `${where}: a card's head and rows start at different insets`).toEqual([]);
}

/** Every button and link of the board (and the top bar) has a name a screen reader can say. */
async function unnamedControls(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main button, main a[href], .adm-topbar button, .adm-topbar a[href], [role=menu] [role^=menuitem]"))
      .filter((el) => el.getClientRects().length > 0)
      .filter((el) => !(el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").trim())
      .map((el) => el.outerHTML.slice(0, 120)),
  );
}

test("every button of the board has a name, the level menus' too", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=2");
  expect(await unnamedControls(page)).toEqual([]);
  await levelMenu(page, "BALANCE", 1800, "lunch");
  expect(await unnamedControls(page)).toEqual([]);
  await page.keyboard.press("Escape");
});

test("on a phone one program is on screen at a time, edits are kept across the switch, and nothing scrolls sideways", async ({ page, adminURL }, info) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const programs = page.getByRole("group", { name: m.programsSwitchAria });
  await expect(programs).toBeVisible();
  const regions = page.locator("main").getByRole("region").filter({ visible: true });
  await expect(regions).toHaveCount(1);
  await expect(regions).toHaveAccessibleName("BALANCE");
  const balance = (await regions.boundingBox())!;
  expect(balance.x + balance.width).toBeLessThanOrEqual(393);
  await expectFits(page, "phone");

  // An edit in BALANCE, a look at LIGHT, and back: the edit is still there.
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("310");
  await programs.getByRole("button", { name: "LIGHT", exact: true }).click();
  await expect(regions).toHaveCount(1);
  await expect(regions).toHaveAccessibleName("LIGHT");
  await expectFits(page, "phone, LIGHT");
  await programs.getByRole("button", { name: "BALANCE", exact: true }).click();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("310");
  // The choice stays across a day switch.
  await programs.getByRole("button", { name: "LIGHT", exact: true }).click();
  await page.getByRole("link", { name: m.nextDay(2) }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("button", { name: m.leaveButton }).click();
  await expect(page).toHaveURL(/\/menu\?day=2$/);
  await expect(page.getByRole("heading", { name: m.day(2), exact: true })).toBeVisible();
  await expect(regions).toHaveAccessibleName("LIGHT");

  // The day bar stays on screen while the board scrolls.
  await page.locator("main").evaluate((node) => node.scrollTo({ top: 1200 }));
  const heading = (await page.getByRole("heading", { name: m.day(2), exact: true }).boundingBox())!;
  expect(heading.y, "the day bar is sticky").toBeGreaterThanOrEqual(0);
  expect(heading.y).toBeLessThan(200);

  await openFull(page, await cell(page, "LIGHT", "breakfast"));
  const box = (await dialog(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(393);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(660);
  expect(await dialog(page).evaluate((node) => node.scrollWidth - node.clientWidth), "the picker does not scroll sideways").toBeLessThanOrEqual(0);
});

test("the day bar: previous and next day around the cycle, the arrow keys, and the day's state", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  // Day 1 has three of five meals: partly filled. (While a page streams in, a hidden copy of the board may still be
  // in the document: only the visible state counts.)
  await expect(page.locator("#menu-board-form").getByText(m.legend.partial, { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("link", { name: m.prevDay(30) })).toHaveAttribute("href", "/menu?day=30");
  await page.getByRole("link", { name: m.nextDay(2) }).click();
  await expect(page).toHaveURL(/\/menu\?day=2$/);
  await expect(page.getByRole("heading", { name: m.day(2), exact: true })).toBeVisible();
  // The keys, outside a field. Under load the day bar's key listener is attached a moment after day 2 shows: press
  // until the day changes, and never again once it has (a late first press must not go on to day 30).
  await expect(async () => {
    if (!/\/menu\?day=1$/.test(page.url())) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("ArrowLeft");
    }
    await expect(page).toHaveURL(/\/menu\?day=1$/, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: m.day(1), exact: true })).toBeVisible();
  // In a grams field the arrows move the caret, not the day.
  const field = await grams(page, "BALANCE", 1800, "lunch");
  await field.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/menu\?day=1$/);
  // Day 3 is empty.
  await page.goto(adminURL("/menu?day=3"));
  await expect(saveButton(page)).toBeVisible();
  await expect(page.locator("#menu-board-form").getByText(m.legend.empty, { exact: true }).filter({ visible: true })).toBeVisible();
});

for (const window of [
  { width: 1440, height: 900 },
  { width: 2494, height: 1289 },
]) {
  test(`at ${window.width} the programs sit side by side and their meal rows line up`, async ({ page, adminURL, isMobile }, info) => {
    test.skip(isMobile, "desktop windows only");
    await page.setViewportSize(window);
    await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=2");
    const balance = (await (await card(page, "BALANCE")).boundingBox())!;
    const light = (await (await card(page, "LIGHT")).boundingBox())!;
    expect(Math.abs(balance.y - light.y), "side by side").toBeLessThanOrEqual(1);
    expect(light.x).toBeGreaterThan(balance.x + balance.width);
    // Day 2's mixed lunch makes BALANCE's lunch taller: the rows still line up across the cards.
    expect(await rowTops(page, "LIGHT")).toEqual(await rowTops(page, "BALANCE"));
    await expectFits(page, `${window.width}`);
  });
}

// ---------- a program's 30 days (slice 3) ----------

const c = m.cycle;
const cycleTable = (page: Page, program: string) => page.getByRole("table", { name: c.tableAria(program) });
// The router may keep a hidden copy of a page it left (cache components): only what is visible counts.
const dayRow = (page: Page, day: number) => page.getByTestId(`cycle-day-${day}`).filter({ visible: true });
const tile = (page: Page, label: string) => page.locator(".adm-stat-tile").filter({ hasText: label, visible: true });

test("cycle distance and near days wrap around the cycle's end", () => {
  expect(cycleDistance(1, 30)).toBe(1);
  expect(cycleDistance(5, 15)).toBe(10);
  expect(nearDays([1, 2, 12, 25, 28], 1)).toEqual([2, 28, 25]);
  expect(nearDays([1, 12], 1)).toEqual([]);
  expect(nearDays([11, 21], 1)).toEqual([]);
});

test("a program's 30 days from the rows: mixed and empty meals, complete days, dishes and repeats", () => {
  const program: BoardProgram = {
    id: "b",
    name: "BALANCE",
    color: "#000",
    active: true,
    levels: [{ id: "b18", kcal: 1800, mealsPerDay: 3 }, { id: "b22", kcal: 2200, mealsPerDay: 3 }],
  };
  const row = (variant_id: string, cycle_day: number, slot: (typeof SLOTS)[number], dish_id: string) => ({ variant_id, cycle_day, slot, dish_id, weight_g: 300 });
  const rows = [
    ...["b18", "b22"].flatMap((level) => [row(level, 1, "breakfast", "oats"), row(level, 1, "lunch", "soup"), row(level, 1, "dinner", "fish")]),
    row("b18", 2, "lunch", "soup"),
    row("b22", 2, "lunch", "plov"),
    row("b18", 30, "dinner", "fish"),
    row("other", 3, "lunch", "soup"),
  ];
  const cycle = buildCycle(program, rows);
  expect(cycle.days).toHaveLength(30);
  expect(cycle.days[0]).toMatchObject({ filled: 6, needed: 6 });
  expect(cycle.days[0].meals.lunch).toEqual({ kind: "dish", dish: "soup" });
  expect(cycle.days[1].meals.lunch).toEqual({ kind: "mixed", levels: [{ levelId: "b18", dish: "soup" }, { levelId: "b22", dish: "plov" }] });
  expect(cycle.days[1].meals.breakfast).toEqual({ kind: "empty" });
  // Only one level gets dinner on day 30: a normal meal.
  expect(cycle.days[29].meals.dinner).toEqual({ kind: "dish", dish: "fish" });
  expect(cycle.dishes).toBe(4);
  // soup on 1 and 2, fish on 1 and 30; another program's row does not count.
  expect(cycle.repeats).toBe(2);
  expect(cycle.daysOfDish.get("soup")).toEqual([1, 2]);
});

test("the cycle page shows the program's 30 days with mixed meals, repeats and a link into each day", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  const table = cycleTable(page, "BALANCE");
  await expect(table).toBeVisible();
  // The 30 days are a tab of Kitchen → Menu, beside the day board.
  await expect(viewTab(page, "cycle")).toHaveAttribute("aria-current", "page");
  await expect(viewTab(page, "day")).toHaveAttribute("href", "/menu?program=balance");

  // The figures: no day complete (three of five meals), three dishes, two repeats (fillet and chicken on days 1 and 2).
  await expect(tile(page, c.complete)).toContainText(c.completeValue(0, 30));
  await expect(tile(page, c.dishes)).toContainText("3");
  await expect(tile(page, c.repeats(10))).toContainText("2");

  const one = dayRow(page, 1);
  await expect(one).toContainText("Омлет");
  await expect(one).toContainText("Куриное филе на пару");
  await expect(one).toContainText(m.legend.partial);
  // The fillet and the chicken come back on day 2; the omelette does not.
  await expect(one.getByText(c.repeat([2]), { exact: true })).toHaveCount(2);
  const two = dayRow(page, 2);
  await expect(two.getByText(m.mixed)).toBeVisible();
  await expect(two.getByText(c.repeat([1]), { exact: true })).toHaveCount(2);
  await expect(dayRow(page, 3)).toContainText(m.legend.empty);
  await expect(dayRow(page, 3).getByText("—", { exact: true })).toHaveCount(5);

  // The day opens the board.
  await two.getByRole("link", { name: m.day(2) }).click();
  await expect(page).toHaveURL(/\/menu\?day=2&program=balance$/);
  await expect(page.getByRole("heading", { name: m.day(2), exact: true })).toBeVisible();
});

test("the cycle page switches programs, marks a hidden one, and an unknown program shows the first", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=nope");
  await expect(cycleTable(page, "BALANCE")).toBeVisible();
  const programs = page.getByRole("navigation", { name: c.programsAria });
  await expect(programs.getByRole("link", { name: "BALANCE" })).toHaveAttribute("aria-current", "page");
  await programs.getByRole("link", { name: "LIGHT" }).click();
  await expect(page).toHaveURL(/\/menu\/cycle\?program=light$/);
  await expect(cycleTable(page, "LIGHT")).toBeVisible();
  // LIGHT serves each dish once: no repeats.
  await expect(tile(page, c.repeats(10))).toContainText("0");
  await expect(page.getByText(c.repeat([2]), { exact: true }).filter({ visible: true })).toHaveCount(0);
  // The day tab returns to the board, with LIGHT on a phone's screen.
  await expect(viewTab(page, "day")).toHaveAttribute("href", "/menu?program=light");
  await viewTab(page, "day").click();
  await expect(page).toHaveURL(/\/menu\?program=light$/);
  await expect(viewTab(page, "day")).toHaveAttribute("aria-current", "page");
  await expect(viewTab(page, "cycle")).toHaveAttribute("href", "/menu/cycle?program=light");
});

test("the board's cards and Programs and prices open each program's 30 days", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await (await card(page, "LIGHT")).getByRole("link", { name: m.allDaysAria("LIGHT") }).click();
  await expect(page).toHaveURL(/\/menu\/cycle\?program=light$/);
  await expect(cycleTable(page, "LIGHT")).toBeVisible();

  await page.goto(adminURL("/programs"));
  const menuLink = page.getByRole("link", { name: t.programs.menuAria("BALANCE") });
  await expect(menuLink).toHaveAttribute("href", "/menu/cycle?program=balance");
  await menuLink.click();
  await expect(cycleTable(page, "BALANCE")).toBeVisible();
});

test("the cycle page fits: stacked days on a phone, a table on a wide window, nothing scrolls sideways", async ({ page, adminURL, isMobile }, info) => {
  const windows = isMobile ? [{ width: 393, height: 660 }] : [{ width: 1024, height: 768 }, { width: 1440, height: 900 }, { width: 2494, height: 1289 }];
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  for (const window of windows) {
    await page.setViewportSize(window);
    await expect(cycleTable(page, "BALANCE")).toBeVisible();
    const head = cycleTable(page, "BALANCE").locator("thead");
    // The table draws its header row only when the panel has room for six columns.
    if (window.width >= 1440) await expect(head).toBeVisible();
    else await expect(head).toBeHidden();
    await expectFits(page, `cycle ${window.width}`);
  }
});

// ---------- managers, and editing in the 30 days (docs/plans/menu-board-ux.md, item 9) ----------

test("a manager chooses, changes and removes a dish on the board, and each save is kept", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=3", "manager");
  await openFull(page, await cell(page, "BALANCE", "snack1"));
  await option(dialog(page), "Омлет").click();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(await cell(page, "BALANCE", "snack1", "Омлет")).toBeVisible();

  await openFull(page, await cell(page, "BALANCE", "snack1", "Омлет"));
  await option(dialog(page), "Куриное филе").click();
  await expect(await grams(page, "BALANCE", 1800, "snack1")).toHaveValue(String(sharePortion("snack1", SLOTS, 1800, 120)));
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(await cell(page, "BALANCE", "snack1", "Куриное филе на пару")).toBeVisible();

  await openFull(page, await cell(page, "BALANCE", "snack1", "Куриное филе на пару"));
  await dialog(page).getByRole("button", { name: m.removeDish }).click();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(await cell(page, "BALANCE", "snack1")).toBeVisible();
});

const cycleCell = (page: Page, day: number, slot: (typeof SLOTS)[number], dish: string | null = null) =>
  page.getByRole("button", { name: c.cellAria("BALANCE", day, m.slots[slot], dish), exact: true }).filter({ visible: true });

test("in the 30 days a manager chooses a dish for a meal: every level gets it, grams fitted, the day saved at once; then changes and removes it", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance", "manager");
  const three = dayRow(page, 3);
  await expect(three.getByText("—", { exact: true })).toHaveCount(5);

  await openFull(page, cycleCell(page, 3, "lunch"));
  const picker = dialog(page);
  await expect(picker.getByRole("heading")).toHaveText(m.pickerTitle(m.slots.lunch, `BALANCE · ${m.day(3)}`));
  await expect(picker.getByText(c.pickerLead(3))).toBeVisible();
  // This program only: no other programs to tick. The day itself is one link away.
  await expect(picker.getByRole("checkbox")).toHaveCount(0);
  await expect(picker.getByRole("link", { name: c.openDayButton })).toHaveAttribute("href", "/menu?day=3&program=balance");
  await option(picker, "Омлет").click();
  await expect(picker).toBeHidden();
  await expect(three.getByText(c.daySavedShort)).toBeVisible();
  await expect(three).toContainText("Омлет");
  await expect(cycleCell(page, 3, "lunch", "Омлет")).toBeVisible();

  // Saved: the day board shows it with each level's grams fitted to its target, as "Fit grams" would.
  await page.goto(adminURL("/menu?day=3"));
  await expect(saveButton(page)).toBeVisible();
  const lunch: FitMeal[] = [{ slot: "lunch", kcal100: 150, defaultWeight: 300 }];
  for (const kcal of [1800, 2200]) {
    await expect(await grams(page, "BALANCE", kcal, "lunch")).toHaveValue(String(fitDay(dishKcal(kcal), lunch, SLOTS).lunch));
  }
  // LIGHT's day is its own.
  await expect(await cell(page, "LIGHT", "lunch")).toBeVisible();

  // Changed, then removed: each saved at once.
  await page.goto(adminURL("/menu/cycle?program=e2e-balance"));
  await expect(viewTab(page, "cycle")).toHaveAttribute("aria-current", "page");
  await openFull(page, cycleCell(page, 3, "lunch", "Омлет"));
  await expect(dialog(page).getByRole("button", { name: /Омлет/ })).toHaveAttribute("aria-current", "true");
  await option(dialog(page), "Куриное филе").click();
  await expect(cycleCell(page, 3, "lunch", "Куриное филе на пару")).toBeVisible();
  await expect(dayRow(page, 3).getByText(c.daySavedShort)).toBeVisible();
  await openFull(page, cycleCell(page, 3, "lunch", "Куриное филе на пару"));
  await dialog(page).getByRole("button", { name: m.removeDish }).click();
  await expect(cycleCell(page, 3, "lunch")).toBeVisible();
  await expect(dayRow(page, 3).getByText("—", { exact: true })).toHaveCount(5);
  await page.reload();
  await expect(viewTab(page, "cycle")).toHaveAttribute("aria-current", "page");
  await expect(cycleCell(page, 3, "lunch")).toBeVisible();
});

test("in the 30 days a choice for a meal someone else changed meanwhile is refused, and writes nothing", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  // Another tab of the same person puts a dish in day 4's dinner first.
  const other = await page.context().newPage();
  await other.goto(adminURL("/menu/cycle?program=e2e-balance"));
  await expect(viewTab(other, "cycle")).toHaveAttribute("aria-current", "page");
  await openFull(other, cycleCell(other, 4, "dinner"));
  await option(dialog(other), "Омлет").click();
  await expect(dayRow(other, 4).getByText(c.daySavedShort)).toBeVisible();

  // This tab still shows day 4 empty and chooses another dish there.
  await openFull(page, cycleCell(page, 4, "dinner"));
  await option(dialog(page), "Курица с морковью").click();
  await expect(dayRow(page, 4).getByText(m.changedElsewhere)).toBeVisible();
  await page.reload();
  await expect(viewTab(page, "cycle")).toHaveAttribute("aria-current", "page");
  await expect(cycleCell(page, 4, "dinner", "Омлет")).toBeVisible();
});

test("in the 30 days a choice fits the whole day again only while nobody has tuned its grams by hand", () => {
  const program: BoardProgram = { id: "b", name: "BALANCE", color: "#000", active: true, levels: [{ id: "b18", kcal: 1800, mealsPerDay: 5 }] };
  const omelette = { kcal: 150, protein: 11, fat: 11, carbs: 1, weight: 200 };
  const fillet = { kcal: 120, protein: 25, fat: 2, carbs: 1, weight: 300 };
  const chicken = { kcal: 150, protein: 20, fat: 5, carbs: 3, weight: 300 };
  const dishes = new Map([
    ["omelette", omelette],
    ["fillet", fillet],
    ["chicken", chicken],
  ]);
  const grams = (board: ReturnType<typeof buildBoard>, slot: (typeof SLOTS)[number]) => programCells(board, program)[slot].grams.b18;

  // An empty day is fitted: the first dish is fitted.
  const lunch = chooseCycleDish(buildBoard([program], []), program, "lunch", "fillet", fillet, dishes);
  expect(lunch).toEqual(fitProgram(chooseDish(buildBoard([program], []), [program], ["b"], "lunch", "fillet", fillet), program, dishes));
  expect(isFitted(lunch, program, dishes)).toBe(true);

  // Still fitted: a second dish fits the whole day again, as "Fit grams" would.
  const both = chooseCycleDish(lunch, program, "breakfast", "omelette", omelette, dishes);
  expect(both).toEqual(fitProgram(chooseDish(lunch, [program], ["b"], "breakfast", "omelette", omelette), program, dishes));
  expect(isFitted(both, program, dishes)).toBe(true);

  // Lunch tuned by hand: dinner gets its share, and the other meals keep their grams.
  const tuned = setGrams(both, program, "lunch", "b18", "333");
  expect(isFitted(tuned, program, dishes)).toBe(false);
  const dinner = chooseCycleDish(tuned, program, "dinner", "chicken", chicken, dishes);
  expect(dinner).toEqual(chooseDish(tuned, [program], ["b"], "dinner", "chicken", chicken));
  expect(grams(dinner, "lunch")).toBe("333");
  expect(grams(dinner, "breakfast")).toBe(grams(both, "breakfast"));
  expect(grams(dinner, "dinner")).toBe(String(sharePortion("dinner", SLOTS, 1800, chicken.kcal, chicken.weight)));
});

test("in the 30 days a dish chosen on a day tuned by hand gets its share, and the other meals keep their grams", async ({ page, adminURL }, info) => {
  // Day 1 of BALANCE is not what Fit grams gives (breakfast 200 g, lunch 350 g for 1800).
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  await openFull(page, cycleCell(page, 1, "snack1"));
  await option(dialog(page), "Куриное филе").click();
  await expect(dayRow(page, 1).getByText(c.daySavedShort)).toBeVisible();

  await page.goto(adminURL("/menu?day=1"));
  await expect(saveButton(page)).toBeVisible();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("200");
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("350");
  await expect(await grams(page, "BALANCE", 2200, "breakfast")).toHaveValue("250");
  await expect(await grams(page, "BALANCE", 1800, "snack1")).toHaveValue(String(sharePortion("snack1", SLOTS, 1800, 120)));
  await expect(await cell(page, "BALANCE", "snack1", "Куриное филе на пару")).toBeVisible();
});

test("on a phone a refused save from the bottom of the board shows its message below the sticky day bar", async ({ page, adminURL }, info) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const other = await secondTab(page, adminURL);
  await (await grams(other, "BALANCE", 1800, "dinner")).fill("320");
  await saveButton(other).click();
  await expect(other.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await other.close();

  // Dinner, the last meal, far down the board: the same meal changed here.
  await (await grams(page, "BALANCE", 1800, "dinner")).fill("330");
  await saveButton(page).click();
  const notice = page.getByText(m.changedElsewhere).filter({ visible: true });
  await expect(notice).toBeVisible();
  const bar = page.locator("#menu-board-form > .sticky");
  await expect(async () => {
    const shown = (await notice.boundingBox())!;
    const over = (await bar.boundingBox())!;
    expect(shown.y, "the message starts below the day bar").toBeGreaterThanOrEqual(over.y + over.height - 1);
    expect(shown.y + shown.height, "the message ends on the screen").toBeLessThanOrEqual(660);
  }).toPass();
});

// ---------- the levels' own recipes (migration 0050) ----------

const MOCK_REST = `http://localhost:${process.env.E2E_MOCK_PORT ?? 5595}/rest/v1`;
const FILLET = "e2e00000-0000-4000-8000-0000000000d2";

/** The mock's REST API as this page's own session. */
async function mockRest(page: Page) {
  const cookie = (await page.context().cookies()).find((one) => one.name === SESSION_COOKIE)!.value;
  const { access_token } = JSON.parse(Buffer.from(cookie.replace("base64-", ""), "base64url").toString()) as { access_token: string };
  const headers = { authorization: `Bearer ${access_token}`, "content-type": "application/json" };
  return {
    /** Gives BALANCE 1800 its own recipe copy of the fillet: 100 kcal per 100 g (the main dish has 120), a portion of 233 g. */
    async addCopy() {
      const copy = {
        id: "e2e00000-0000-4000-8000-0000000018d2",
        name_ru: "Куриное филе на пару",
        name_uz: "Bugʻda pishgan tovuq filesi",
        kcal_100: 100,
        default_weight_g: 233,
        active: true,
        base_dish_id: FILLET,
        level_variant_id: "e2e-balance-1800",
      };
      const answer = await fetch(`${MOCK_REST}/dishes`, { method: "POST", headers, body: JSON.stringify(copy) });
      expect(answer.status).toBe(201);
      return copy.id;
    },
    /** What each BALANCE level holds in a meal of a day: dish and grams. */
    async portionsOf(day: number, slot: string) {
      const answer = await fetch(`${MOCK_REST}/menu_items?cycle_day=eq.${day}&slot=eq.${slot}`, { headers });
      const rows = (await answer.json()) as BoardRow[];
      return Object.fromEntries(rows.filter((row) => row.variant_id.startsWith("e2e-balance")).map((row) => [row.variant_id, [row.dish_id, row.weight_g]]));
    },
    /** What each BALANCE level holds in a meal of a day. */
    async dishesOf(day: number, slot: string) {
      const answer = await fetch(`${MOCK_REST}/menu_items?cycle_day=eq.${day}&slot=eq.${slot}`, { headers });
      const rows = (await answer.json()) as BoardRow[];
      return Object.fromEntries(rows.filter((row) => row.variant_id.startsWith("e2e-balance")).map((row) => [row.variant_id, row.dish_id]));
    },
  };
}

test("choosing a dish on the board stores each level's own recipe copy, and the meal reads as one dish", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=3");
  const rest = await mockRest(page);
  const copy = await rest.addCopy();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();

  await openFull(page, await cell(page, "BALANCE", "snack1"));
  await option(dialog(page), "Куриное филе").click();
  await expect(await cell(page, "BALANCE", "snack1", "Куриное филе на пару")).toBeVisible();
  await expect(await grams(page, "BALANCE", 1800, "snack1")).toHaveValue("233");
  await expect(await grams(page, "BALANCE", 2200, "snack1")).toHaveValue(String(sharePortion("snack1", SLOTS, 2200, 120)));
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  expect(await rest.dishesOf(3, "snack1")).toEqual({ "e2e-balance-1800": copy, "e2e-balance-2200": FILLET });
});

test("a board loaded before a level had its own copy still saves the copy at its own portion, and Undo takes it back", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=3");
  const rest = await mockRest(page);
  // The copy arrives after the board was loaded: the board sends the main dish for every level.
  const copy = await rest.addCopy();
  await openFull(page, await cell(page, "BALANCE", "snack1"));
  await option(dialog(page), "Куриное филе").click();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  const share = sharePortion("snack1", SLOTS, 2200, 120);
  expect(await rest.portionsOf(3, "snack1")).toEqual({ "e2e-balance-1800": [copy, 233], "e2e-balance-2200": [FILLET, share] });
  // The board takes what was saved: nothing is left unsaved.
  await expect(await grams(page, "BALANCE", 1800, "snack1")).toHaveValue("233");
  await expect(page.getByText(m.unsaved, { exact: true }).filter({ visible: true })).toHaveCount(0);
  const undo = page.getByRole("button", { name: m.edit.undoSave, exact: true }).filter({ visible: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(page.getByText(m.edit.saveUndone(3)).filter({ visible: true })).toBeVisible();
  expect(await rest.portionsOf(3, "snack1")).toEqual({});
});

test("in the 30 days a save that put in a level's own copy is undone, not refused", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  const rest = await mockRest(page);
  // After the page was loaded: it sends the main dish for every level.
  const copy = await rest.addCopy();
  await openFull(page, cycleCell(page, 3, "lunch"));
  await option(dialog(page), "Куриное филе").click();
  const undo = page.getByRole("button", { name: m.edit.undoSave, exact: true }).filter({ visible: true });
  await expect(undo).toBeEnabled();
  expect((await rest.portionsOf(3, "lunch"))["e2e-balance-1800"]).toEqual([copy, 233]);
  await undo.click();
  await expect(page.getByText(m.edit.saveUndone(3)).filter({ visible: true })).toBeVisible();
  expect(await rest.portionsOf(3, "lunch")).toEqual({});
});

test("an old row on the main dish shows the level's own copy, is no unsaved change, and typed grams are kept", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const rest = await mockRest(page);
  const copy = await rest.addCopy();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  // Day 1's lunch is the fillet for every level: 1800 reads as its copy, nothing is unsaved or written yet.
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("233");
  await expect(saveButton(page)).toBeDisabled();
  expect((await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([FILLET, 350]);
  await (await grams(page, "BALANCE", 1800, "lunch")).fill("240");
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  expect((await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([copy, 240]);
});

test("two boards with an old row on the main dish: each saves its own change; a real change meanwhile is still refused", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const rest = await mockRest(page);
  const copy = await rest.addCopy();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  const other = await secondTab(page, adminURL);

  // The other board saves dinner, and with it 1800's lunch as its copy.
  await (await grams(other, "BALANCE", 1800, "dinner")).fill("310");
  await saveButton(other).click();
  await expect(other.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  expect((await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([copy, 233]);

  // This one, loaded before that, saves breakfast: the lunch it would write is already there.
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("210");
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(m.changedElsewhere)).toHaveCount(0);
  expect((await rest.portionsOf(1, "breakfast"))["e2e-balance-1800"][1]).toBe(210);
  expect((await rest.portionsOf(1, "dinner"))["e2e-balance-1800"][1]).toBe(310);

  // The same meal changed on both: refused, nothing written.
  await (await grams(page, "BALANCE", 1800, "lunch")).fill("240");
  await saveButton(page).click();
  await expect.poll(async () => (await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([copy, 240]);
  await (await grams(other, "BALANCE", 1800, "lunch")).fill("250");
  await saveButton(other).click();
  await expect(other.getByText(m.changedElsewhere).filter({ visible: true })).toBeVisible();
  expect((await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([copy, 240]);
});

test("a save that only puts a level's copy in place of its main dish leaves nothing unsaved, and the next save works", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const rest = await mockRest(page);
  const copy = await rest.addCopy();
  // Typed on the main dish; then the page refreshes (a meal copied elsewhere) and learns of the copy.
  await (await grams(page, "BALANCE", 1800, "lunch")).fill("360");
  const e = m.edit;
  await page.getByRole("button", { name: e.mealActionsAria("BALANCE", m.slots.breakfast), exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: e.copyMeal }).click();
  const box = dialog(page);
  await box.getByRole("button", { name: m.day(9), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await box.getByRole("button", { name: e.copyRun(1) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("9"));
  await box.getByRole("button", { name: e.copyClose }).click();
  await expect(box).toHaveCount(0);

  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  expect((await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([copy, 233]);
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("233");
  await expect(page.getByText(m.unsaved, { exact: true }).filter({ visible: true })).toHaveCount(0);
  await expect(saveButton(page)).toBeDisabled();

  // The next save starts from the rows that save wrote.
  await (await grams(page, "BALANCE", 1800, "lunch")).fill("245");
  await saveButton(page).click();
  await expect.poll(async () => (await rest.portionsOf(1, "lunch"))["e2e-balance-1800"]).toEqual([copy, 245]);
  await expect(page.getByText(m.changedElsewhere)).toHaveCount(0);
});
