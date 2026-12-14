import type { Locator, Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import {
  PORTION_LIMITS,
  STEP_G,
  boardRows,
  boardSkips,
  buildBoard,
  buildCycle,
  chooseDish,
  chooseLevelDish,
  clearDish,
  cycleDistance,
  dayComplete,
  daySlots,
  fitDay,
  fitProgram,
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
  skipsKey,
  type BoardProgram,
  type BoardRow,
  type FitMeal,
} from "../src/lib/admin/menu-board";
import { refitLevel } from "../src/lib/admin/level-menu";
import { SLOTS } from "../src/lib/data/types";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { inspectFit } from "./admin-fit";
import { expect, test } from "./fixtures";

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

// ---------- the gram rule ----------

const kcalOf = (meals: FitMeal[], grams: Partial<Record<string, number>>) =>
  meals.reduce((sum, meal) => sum + (meal.kcal100 * (grams[meal.slot] ?? 0)) / 100, 0);

test("served meals: five, four without the second snack, three without both, and a meal already there counts", () => {
  expect(servedSlots(5)).toEqual([...SLOTS]);
  expect(servedSlots(6)).toEqual([...SLOTS]);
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
  expect(next.b.lunch.grams.b18).toBe(String(fitDay(1800, [{ slot: "lunch", kcal100: 120, defaultWeight: 300 }], SLOTS).lunch));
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
  // Fit grams fits its four meals to its whole target (a four-meal day without the second snack: 27/13/35/25).
  const fitted = fitProgram(board, LEVELS, DISHES);
  const four = ["breakfast", "snack1", "lunch", "dinner"] as const;
  const meals = four.map((slot) => ({ slot, kcal100: DISHES.get(rows.find((r) => r.slot === slot)!.dish_id)!.kcal, defaultWeight: 300 }));
  const want = fitDay(2200, meals, four);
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

  // 2200's calories change: its four meals are fitted to the whole new target, not to four fifths of it.
  const own = rows.filter((row) => row.variant_id === "b22");
  const dishes = new Map([...DISHES].map(([id, d]) => [id, { kcal: d.kcal, weight: d.weight }]));
  const next = refitLevel(own, dishes, 2400, 5, { skips });
  const kcal = next.reduce((sum, row) => sum + (dishes.get(row.dish_id)!.kcal * row.weight_g) / 100, 0);
  expect(next.map((row) => row.slot)).toEqual(["breakfast", "snack1", "lunch", "dinner"]);
  expect(Math.abs(kcal - 2400)).toBeLessThanOrEqual(5);
});

// ---------- the board in the browser ----------

async function openBoard(page: Page, adminURL: (path?: string) => string, title: string, project: string, path = "/menu?day=3") {
  const session = `staff-${project}-board-${title.replace(/\W+/g, "-").slice(0, 40)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL(path));
  expect(response?.status()).toBe(200);
  // Hydrated: the top bar's slots fill only then, so Save there means the board takes clicks (on the cycle page: its
  // back arrow).
  if (path.startsWith("/menu/cycle")) await expect(page.locator(".adm-topbar").getByRole("link", { name: m.cycle.back })).toBeVisible();
  else await expect(saveButton(page)).toBeVisible();
}

const saveButton = (page: Page) => page.locator(".adm-topbar").getByRole("button", { name: m.saveDay });
const card = (page: Page, program: string) => page.getByRole("region", { name: program, exact: true }).filter({ visible: true });
const cell = (page: Page, program: string, slot: (typeof SLOTS)[number], dish: string | null = null) =>
  page.getByRole("button", { name: m.cellAria(program, m.slots[slot], dish), exact: true }).filter({ visible: true });
const grams = (page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) =>
  page.getByRole("textbox", { name: m.gramsAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true });
const dialog = (page: Page) => page.getByRole("dialog");
const option = (box: Locator, name: string) => box.getByRole("button", { name: new RegExp(name) });

test("choose a dish: the grams of every level come from the meal's share; breakfast goes to every program, a snack only to this one", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);

  await cell(page, "BALANCE", "breakfast").click();
  const picker = dialog(page);
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("heading")).toHaveText(m.pickerTitle(m.slots.breakfast, "BALANCE"));
  // Breakfast is shared: the other program is ticked.
  await expect(picker.getByRole("checkbox", { name: "LIGHT" })).toBeChecked();
  // The omelette is on day 1, two days before day 3.
  const omelette = option(picker, "Омлет");
  await expect(omelette).toContainText(m.servedOn("1"));
  await expect(omelette).toContainText(m.recent);
  await omelette.click();
  await expect(picker).toBeHidden();

  await expect(grams(page, "BALANCE", 1800, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1800, 150)));
  await expect(grams(page, "BALANCE", 2200, "breakfast")).toHaveValue("365");
  await expect(grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("215");
  await expect(grams(page, "LIGHT", 1500, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1500, 150)));
  await expect(cell(page, "LIGHT", "breakfast", "Омлет")).toBeVisible();
  // Focus is back on the meal's button.
  await expect(cell(page, "BALANCE", "breakfast", "Омлет")).toBeFocused();

  // A snack is the program's own: the ticks start off.
  await cell(page, "BALANCE", "snack1").click();
  await expect(dialog(page).getByRole("checkbox", { name: "LIGHT" })).not.toBeChecked();
  await option(dialog(page), "Куриное филе").click();
  await expect(cell(page, "BALANCE", "snack1", "Куриное филе на пару")).toBeVisible();
  await expect(cell(page, "LIGHT", "snack1")).toBeVisible();

  // The second snack for LIGHT: the four-meal level does not get it.
  await cell(page, "LIGHT", "snack2").click();
  await option(dialog(page), "Курица с морковью").click();
  await expect(grams(page, "LIGHT", 1200, "snack2")).toHaveValue("");
  await expect(grams(page, "LIGHT", 1500, "snack2")).toHaveValue(String(sharePortion("snack2", SLOTS, 1500, 150)));

  // Saved in one go, and read back after a reload.
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toBeVisible();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(3)).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toHaveCount(0);
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("215");
  await expect(grams(page, "BALANCE", 1800, "snack1")).toHaveValue(String(sharePortion("snack1", SLOTS, 1800, 120)));
  await expect(grams(page, "LIGHT", 1200, "snack2")).toHaveValue("");
});

test("fit grams: three of five meals get their part of the day, a full day lands on target, and the print opens per level", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = card(page, "BALANCE");
  // Day 1 as saved: 200 / 350 / 300 g for 1800 is 1170 kcal, off the target.
  await expect(balance).toContainText(m.offTarget("-630"));
  await balance.getByRole("button", { name: m.fitAria("BALANCE") }).click();

  // Three of five meals: each keeps its share of the whole day (78 % of it), the snacks' part stays free.
  const three: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 300 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  for (const kcal of [1800, 2200]) {
    const fitted = fitDay(kcal, three, SLOTS);
    for (const meal of three) await expect(grams(page, "BALANCE", kcal, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  }
  await expect(balance.getByText(m.withinTarget)).toHaveCount(0);
  // LIGHT was not touched.
  await expect(grams(page, "LIGHT", 1200, "lunch")).toHaveValue("250");

  // Both snacks in: the full day lands on target.
  await cell(page, "BALANCE", "snack1").click();
  await option(dialog(page), "Куриное филе").click();
  await cell(page, "BALANCE", "snack2").click();
  await option(dialog(page), "Курица с морковью").click();
  await balance.getByRole("button", { name: m.fitAria("BALANCE") }).click();
  const five: FitMeal[] = [
    three[0],
    { slot: "snack1", kcal100: 120, defaultWeight: 300 },
    three[1],
    { slot: "snack2", kcal100: 150, defaultWeight: 300 },
    three[2],
  ];
  for (const kcal of [1800, 2200]) {
    const fitted = fitDay(kcal, five);
    for (const meal of five) await expect(grams(page, "BALANCE", kcal, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  }
  await expect(balance.getByText(m.withinTarget)).toHaveCount(2);

  // Each level prints its own day (with unsaved changes the page asks first).
  const print = balance.getByRole("link", { name: m.printLevel("BALANCE", 2200) });
  await expect(print).toHaveAttribute("href", "/menu/print?variant=e2e-balance-2200&day=1");
  await print.click();
  await expect(page.getByRole("alertdialog")).toContainText(m.leaveTitle(1));
  await page.getByRole("button", { name: m.stay }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page).toHaveURL(/\/menu\?day=1$/);
});

test("the same dish again keeps its grams, in every ticked program; a new dish gets its share", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await grams(page, "BALANCE", 1800, "breakfast").fill("210");
  await cell(page, "BALANCE", "breakfast", "Омлет").click();
  await expect(dialog(page).getByRole("checkbox", { name: "LIGHT" })).toBeChecked();
  await option(dialog(page), "Омлет").click();
  await expect(grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("210");
  await expect(grams(page, "BALANCE", 2200, "breakfast")).toHaveValue("250");
  await expect(grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("150");
  await expect(grams(page, "LIGHT", 1500, "breakfast")).toHaveValue("180");

  // Another dish, for BALANCE only: its grams come from the share; LIGHT keeps the omelette.
  await cell(page, "BALANCE", "breakfast", "Омлет").click();
  await dialog(page).getByRole("checkbox", { name: "LIGHT" }).uncheck();
  await option(dialog(page), "Куриное филе").click();
  await expect(grams(page, "BALANCE", 1800, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1800, 120)));
  await expect(cell(page, "LIGHT", "breakfast", "Омлет")).toBeVisible();
  await expect(grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("150");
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
  await grams(other, "LIGHT", 1500, "lunch").fill("320");
  await saveButton(other).click();
  await expect(other.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();

  // The first tab still shows 300 g and changes the same meal, and another one.
  await grams(page, "LIGHT", 1500, "lunch").fill("330");
  await grams(page, "BALANCE", 1800, "breakfast").fill("210");
  await saveButton(page).click();
  await expect(page.getByText(m.changedElsewhere).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(m.unsaved, { exact: true }).filter({ visible: true })).toBeVisible();

  const check = await secondTab(page, adminURL);
  await expect(grams(check, "LIGHT", 1500, "lunch")).toHaveValue("320");
  await expect(grams(check, "BALANCE", 1800, "breakfast")).toHaveValue("200");
});

test("a save writes only the meals changed on this board, and keeps what someone else changed elsewhere", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const other = await secondTab(page, adminURL);
  await grams(other, "LIGHT", 1500, "lunch").fill("320");
  await saveButton(other).click();
  await expect(other.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();

  // The first tab (still showing 300 g there) changes other meals: a portion, and a dish taken off.
  await grams(page, "BALANCE", 1800, "dinner").fill("310");
  await cell(page, "LIGHT", "breakfast", "Омлет").click();
  await dialog(page).getByRole("button", { name: m.removeDish }).click();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  // The board reloads its day after the save: the other tab's 320 g show here too.
  await expect(grams(page, "LIGHT", 1500, "lunch")).toHaveValue("320");
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toHaveCount(0);

  const check = await secondTab(page, adminURL);
  await expect(grams(check, "LIGHT", 1500, "lunch")).toHaveValue("320");
  await expect(grams(check, "BALANCE", 1800, "dinner")).toHaveValue("310");
  await expect(grams(check, "BALANCE", 2200, "dinner")).toHaveValue("370");
  await expect(cell(check, "LIGHT", "breakfast")).toBeVisible();
  await expect(cell(check, "BALANCE", "breakfast", "Омлет")).toBeVisible();
});

test("a meal with different dishes per level says so, and one choice makes it one dish", async ({ page, adminURL }, info) => {
  // An old link with ?variant= opens the day of the board.
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?variant=e2e-balance-1800&day=2");
  const balance = card(page, "BALANCE");
  await expect(balance.getByText(m.mixed)).toBeVisible();
  await expect(balance).toContainText("Куриное филе на пару");
  await expect(balance).toContainText("Курица с морковью");
  await expect(grams(page, "BALANCE", 1800, "lunch")).toHaveValue("300");
  await expect(grams(page, "BALANCE", 2200, "lunch")).toHaveValue("360");

  await cell(page, "BALANCE", "lunch").click();
  // Search in Uzbek finds the fillet.
  await dialog(page).getByRole("searchbox", { name: m.search }).fill("bugʻda");
  await expect(dialog(page).getByRole("listitem")).toHaveCount(1);
  await option(dialog(page), "Куриное филе").click();
  await expect(balance.getByText(m.mixed)).toHaveCount(0);
  await expect(cell(page, "BALANCE", "lunch", "Куриное филе на пару")).toBeVisible();
  await expect(grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 120)));
});

test("the picker: nothing found says so, Escape closes it and gives focus back, a dish comes off the meal", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=20");
  await cell(page, "LIGHT", "dinner").click();
  const search = dialog(page).getByRole("searchbox", { name: m.search });
  await search.fill("пицца");
  await expect(dialog(page).getByText(m.noMatches)).toBeVisible();
  await search.fill("omlet");
  // Day 20 is 11 days from day 1 around the cycle: not recent.
  const omelette = option(dialog(page), "Омлет");
  await expect(omelette).toContainText(m.servedOn("1"));
  await expect(omelette).not.toContainText(m.recent);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(cell(page, "LIGHT", "dinner")).toBeFocused();

  // Dinner is shared by default: untick BALANCE, so only LIGHT gets it.
  await cell(page, "LIGHT", "dinner").click();
  await dialog(page).getByRole("checkbox", { name: "BALANCE" }).uncheck();
  await option(dialog(page), "Омлет").click();
  await expect(cell(page, "BALANCE", "dinner")).toBeVisible();
  await expect(grams(page, "LIGHT", 1200, "dinner")).toHaveValue(String(sharePortion("dinner", servedSlots(4), 1200, 150)));
  await cell(page, "LIGHT", "dinner", "Омлет").click();
  await dialog(page).getByRole("button", { name: m.removeDish }).click();
  await expect(cell(page, "LIGHT", "dinner")).toBeVisible();
  await expect(grams(page, "LIGHT", 1200, "dinner")).toHaveCount(0);
  // Back to the saved (empty) day: nothing unsaved.
  await expect(page.getByText(m.unsaved).filter({ visible: true })).toHaveCount(0);
});

test("grams out of range are refused before anything is sent", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await grams(page, "LIGHT", 1500, "lunch").fill("0");
  await saveButton(page).click();
  await expect(page.getByText(m.weightRange(1, 2000)).filter({ visible: true })).toBeVisible();
  await grams(page, "LIGHT", 1500, "lunch").fill("320");
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
});

const served = (page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) =>
  page.getByRole("checkbox", { name: m.servedAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true });
const levelDish = (page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) =>
  page.getByRole("button", { name: m.levelDishAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true });

test("one calorie level takes its own dish in a meal; the meal shows each level's dish, and a choice for the program sets all", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = card(page, "BALANCE");

  await levelDish(page, "BALANCE", 2200, "lunch").click();
  const picker = dialog(page);
  await expect(picker.getByRole("heading")).toHaveText(m.pickerTitle(m.slots.lunch, "BALANCE 2200"));
  await expect(picker.getByText(m.levelPickerLead(1, 2200))).toBeVisible();
  // One level only: no other programs to tick, nothing to remove.
  await expect(picker.getByRole("checkbox")).toHaveCount(0);
  await expect(picker.getByRole("button", { name: m.removeDish })).toHaveCount(0);
  await option(picker, "Курица с морковью").click();
  await expect(picker).toBeHidden();

  await expect(balance.getByText(m.mixed)).toBeVisible();
  await expect(grams(page, "BALANCE", 1800, "lunch")).toHaveValue("350");
  await expect(grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 150)));
  // LIGHT keeps its lunch.
  await expect(cell(page, "LIGHT", "lunch", "Куриное филе на пару")).toBeVisible();

  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(card(page, "BALANCE").getByText(m.mixed)).toBeVisible();
  await expect(grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 150)));

  // The program's dish again for every level.
  await cell(page, "BALANCE", "lunch").click();
  await dialog(page).getByRole("checkbox", { name: "LIGHT" }).uncheck();
  await option(dialog(page), "Куриное филе").click();
  await expect(card(page, "BALANCE").getByText(m.mixed)).toHaveCount(0);
  await expect(grams(page, "BALANCE", 1800, "lunch")).toHaveValue("350");
  await expect(grams(page, "BALANCE", 2200, "lunch")).toHaveValue(String(sharePortion("lunch", SLOTS, 2200, 120)));
});

test("a level's meals are ticked per day: an unticked meal leaves its day, Fit grams fits the rest to its target, and it is kept", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = card(page, "BALANCE");
  // Both snacks for BALANCE (snacks are the program's own: LIGHT is not ticked).
  await cell(page, "BALANCE", "snack1").click();
  await option(dialog(page), "Куриное филе").click();
  await cell(page, "BALANCE", "snack2").click();
  await option(dialog(page), "Курица с морковью").click();

  // 2200 does not get the second snack today.
  await expect(served(page, "BALANCE", 2200, "snack2")).toBeChecked();
  await served(page, "BALANCE", 2200, "snack2").uncheck();
  await expect(grams(page, "BALANCE", 2200, "snack2")).toHaveValue("");
  await expect(grams(page, "BALANCE", 2200, "snack2")).toBeDisabled();
  // Any level may be unticked, the last one too.
  await expect(served(page, "BALANCE", 1800, "snack2")).toBeEnabled();
  await expect(balance).toContainText(m.meals(4, 4));

  // Fit grams: 2200's four meals reach its whole target, 1800's five reach its own.
  await balance.getByRole("button", { name: m.fitAria("BALANCE") }).click();
  const four: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "snack1", kcal100: 120, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 300 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  const fitted = fitDay(2200, four, four.map((meal) => meal.slot));
  for (const meal of four) await expect(grams(page, "BALANCE", 2200, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  await expect(balance.getByText(m.withinTarget)).toHaveCount(2);

  // Saved and read back: 2200 still does not get the second snack.
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(served(page, "BALANCE", 2200, "snack2")).not.toBeChecked();
  await expect(served(page, "BALANCE", 1800, "snack2")).toBeChecked();
  await expect(card(page, "BALANCE").getByText(m.withinTarget)).toHaveCount(2);

  // Ticked again: the meal's share of 2200's five-meal day.
  await served(page, "BALANCE", 2200, "snack2").check();
  await expect(grams(page, "BALANCE", 2200, "snack2")).toHaveValue(String(sharePortion("snack2", SLOTS, 2200, 150)));
});

test("a ticked level without grams is refused before anything is sent", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await grams(page, "BALANCE", 1800, "breakfast").fill("");
  await saveButton(page).click();
  await expect(page.getByText(m.missingPortion("BALANCE", 1800, m.slots.breakfast)).filter({ visible: true })).toBeVisible();
  // Unticked instead, it saves.
  await served(page, "BALANCE", 1800, "breakfast").uncheck();
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
});

test("an empty meal is still to fill for every level that needs it, until a level is unticked there, and that is kept", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  const balance = card(page, "BALANCE");
  // Day 1 has breakfast, lunch and dinner: both snacks are still to fill for BALANCE's five-meal levels.
  await expect(balance.getByText(m.meals(3, 5))).toHaveCount(2);
  for (const kcal of [1800, 2200]) {
    for (const slot of ["snack1", "snack2"] as const) {
      await expect(served(page, "BALANCE", kcal, slot)).toBeChecked();
      await served(page, "BALANCE", kcal, slot).uncheck();
    }
  }
  await expect(balance.getByText(m.meals(3, 3))).toHaveCount(2);
  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(1)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(served(page, "BALANCE", 2200, "snack1")).not.toBeChecked();
  await expect(card(page, "BALANCE").getByText(m.meals(3, 3))).toHaveCount(2);
  // LIGHT was not touched: its snacks are still to fill.
  await expect(served(page, "LIGHT", 1500, "snack2")).toBeChecked();
});

// ---------- layout ----------

/** The tops of each card's rows (head, five meals, totals). */
async function rowTops(page: Page, program: string) {
  return card(page, program).evaluate((node) => Array.from(node.children).map((child) => Math.round(child.getBoundingClientRect().top)));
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

test("on a phone the programs stack, nothing scrolls sideways, and the picker fits the screen", async ({ page, adminURL }, info) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=2");
  const balance = (await card(page, "BALANCE").boundingBox())!;
  const light = (await card(page, "LIGHT").boundingBox())!;
  expect(Math.abs(balance.x - light.x), "one column").toBeLessThanOrEqual(1);
  expect(light.y, "LIGHT under BALANCE").toBeGreaterThanOrEqual(balance.y + balance.height);
  expect(balance.x + balance.width).toBeLessThanOrEqual(393);
  await expectFits(page, "phone");

  await cell(page, "BALANCE", "breakfast").click();
  const box = (await dialog(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(393);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(660);
  expect(await dialog(page).evaluate((node) => node.scrollWidth - node.clientWidth), "the picker does not scroll sideways").toBeLessThanOrEqual(0);
});

for (const window of [
  { width: 1440, height: 900 },
  { width: 2494, height: 1289 },
]) {
  test(`at ${window.width} the programs sit side by side and their meal rows line up`, async ({ page, adminURL, isMobile }, info) => {
    test.skip(isMobile, "desktop windows only");
    await page.setViewportSize(window);
    await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=2");
    const balance = (await card(page, "BALANCE").boundingBox())!;
    const light = (await card(page, "LIGHT").boundingBox())!;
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
  await expect(page.locator(".adm-topbar")).toContainText(c.title);

  // The figures: no day complete (three of five meals), three dishes, two repeats (fillet and chicken on days 1 and 2).
  await expect(tile(page, c.complete)).toContainText(c.completeValue(0, 30));
  await expect(tile(page, c.dishes)).toContainText("3");
  await expect(tile(page, c.repeats)).toContainText("2");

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
  await expect(page).toHaveURL(/\/menu\?day=2$/);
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
  await expect(tile(page, c.repeats)).toContainText("0");
  await expect(page.getByText(c.repeat([2]), { exact: true }).filter({ visible: true })).toHaveCount(0);
  // The back arrow returns to the board.
  await page.locator(".adm-topbar").getByRole("link", { name: c.back }).click();
  await expect(page).toHaveURL(/\/menu$/);
});

test("the board's cards and Programs and prices open each program's 30 days", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=1");
  await card(page, "LIGHT").getByRole("link", { name: m.allDaysAria("LIGHT") }).click();
  await expect(page).toHaveURL(/\/menu\/cycle\?program=e2e-light$/);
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
