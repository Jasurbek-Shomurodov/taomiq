import type { Locator, Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import {
  BASE_SLOTS,
  PORTION_LIMITS,
  buildBoard,
  changedCells,
  copyFromProgram,
  copyIntoDay,
  dishKcal,
  fitDay,
  fitLevel,
  fitMeal,
  fitProgram,
  levelTotals,
  missingPortion,
  programCells,
  servedSlots,
  setGrams,
  sharePortion,
  shownCellDish,
  stepGrams,
  type BoardProgram,
  type BoardRow,
  type FitMeal,
} from "../src/lib/admin/menu-board";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { inspectFit } from "./admin-fit";
import { expect, test } from "./fixtures";
import { entranceSettled } from "./iphone-checks";

/**
 * Easier menu and portion editing (docs/plans/menu-editing-ease.md), on the day board and the 30 days:
 *   1. − / + on the grams (5 g; held, repeating), ↑ ↓ ±5 g and Shift ±25 g, Enter to the next level, live totals;
 *   2. the dish button's quick type-ahead search (recent and same-meal dishes first, the full picker one press away);
 *   3. undo / redo / discard on the day board, and the keys;
 *   4. Save with the count of changed meals, the changed meals marked, a toast with Undo after the save;
 *   5. copying a day or a meal to other days (with the confirm and the stale check) and a meal from another program;
 *   6. Fit per meal and per level.
 * First the rules as plain checks, then the pages on admin.localhost against the local Supabase mock, whose "-board-"
 * sessions see BALANCE 1800 / 2200 and LIGHT 1200 (four meals) / 1500 with day 1 full of breakfast, lunch and dinner
 * (the omelette 150 kcal/100 g, the steamed fillet 120, the chicken with carrots 150), day 2's BALANCE lunch different per
 * level, the other days empty (scripts/e2e-mock-supabase.mjs). Runs only in the `account` projects.
 */
const t = getAdminDictionary("ru");
const m = t.menu;
const e = m.edit;
const c = m.cycle;
const SLOTS = BASE_SLOTS;

// ---------- the rules ----------

test("a step of − / +: 5 g from the nearest mark in its direction, never under 5 g nor over the board's largest", () => {
  expect(stepGrams("200", 5)).toBe("205");
  expect(stepGrams("200", -5)).toBe("195");
  expect(stepGrams("212", 5)).toBe("215");
  expect(stepGrams("212", -5)).toBe("210");
  expect(stepGrams("212", 25)).toBe("235");
  expect(stepGrams("212,5", 5)).toBe("215");
  expect(stepGrams("", 5)).toBe("5");
  expect(stepGrams("abc", -5)).toBe("5");
  expect(stepGrams("5", -5)).toBe("5");
  expect(stepGrams("1998", 5)).toBe("2000");
  // An empty field: − leaves it empty, + starts at the meal's share portion (on a 5 g mark).
  expect(stepGrams("", -5)).toBe("");
  expect(stepGrams(" ", -25)).toBe("");
  expect(stepGrams("", 5, 2000, 213)).toBe("215");
  expect(stepGrams("", 25, 2000, 300)).toBe("300");
});

test("a gap in the meals copied is found even when an earlier meal of the board has one too", () => {
  const board = setGrams(setGrams(buildBoard([BAL], DAY1), BAL, "breakfast", "b18", ""), BAL, "lunch", "b22", "");
  expect(missingPortion([BAL], board)).toMatchObject({ slot: "breakfast", level: { id: "b18" } });
  expect(missingPortion([BAL], board, ["lunch"])).toMatchObject({ slot: "lunch", level: { id: "b22" } });
  expect(missingPortion([BAL], board, ["dinner"])).toBeNull();
});

const BAL: BoardProgram = {
  id: "b",
  name: "BALANCE",
  color: "#000",
  active: true,
  levels: [{ id: "b18", kcal: 1800, mealsPerDay: 5 }, { id: "b22", kcal: 2200, mealsPerDay: 5 }],
};
const LIGHT: BoardProgram = {
  id: "l",
  name: "LIGHT",
  color: "#000",
  active: true,
  levels: [{ id: "l12", kcal: 1200, mealsPerDay: 4 }, { id: "l15", kcal: 1500, mealsPerDay: 5 }],
};
const DISHES = new Map([
  ["omelette", { kcal: 150, protein: 11, fat: 11, carbs: 1, weight: 300 }],
  ["fillet", { kcal: 120, protein: 25, fat: 2, carbs: 1, weight: 300 }],
  ["chicken", { kcal: 150, protein: 20, fat: 5, carbs: 3, weight: 300 }],
]);
/** Day 1 of the mock, for both programs. */
const DAY1: BoardRow[] = [
  ["b18", 200, 350, 300],
  ["b22", 250, 430, 370],
  ["l12", 150, 250, 200],
  ["l15", 180, 300, 250],
].flatMap(([variant_id, b, l, d]) => [
  { variant_id: variant_id as string, slot: "breakfast" as const, dish_id: "omelette", weight_g: b as number },
  { variant_id: variant_id as string, slot: "lunch" as const, dish_id: "fillet", weight_g: l as number },
  { variant_id: variant_id as string, slot: "dinner" as const, dish_id: "chicken", weight_g: d as number },
]);

test("fit one meal: only that portion moves, so the level's day lands nearest its target (its filled meals' part)", () => {
  const board = buildBoard([BAL], DAY1);
  const next = fitMeal(board, BAL, "lunch", "b18", DISHES);
  // Three of five meals filled: 25 + 30 + 23 = 78 % of the dishes' 1738 kcal (1800 less 62 for the drinks) = 1356 kcal;
  // breakfast and dinner keep 300 + 450 kcal, so lunch takes 606 kcal: 505 g of the fillet.
  expect(programCells(next, BAL).lunch.grams).toEqual({ b18: "505", b22: "430" });
  expect(programCells(next, BAL).breakfast.grams.b18).toBe("200");
  // Its limits hold: a target lunch cannot reach is capped.
  const big = fitMeal(setGrams(setGrams(board, BAL, "breakfast", "b18", "20"), BAL, "dinner", "b18", "20"), BAL, "lunch", "b18", DISHES);
  expect(programCells(big, BAL).lunch.grams.b18).toBe(String(PORTION_LIMITS.lunch[1]));
  // A level without a portion there, or an unknown level, changes nothing.
  expect(fitMeal(board, BAL, "snack1", "b18", DISHES)).toBe(board);
  expect(fitMeal(board, BAL, "lunch", "nobody", DISHES)).toBe(board);
});

test("fit one level: its day as the program's Fit gives it, the other levels untouched", () => {
  const board = buildBoard([BAL], DAY1);
  const one = fitLevel(board, BAL, "b22", DISHES);
  const all = fitProgram(board, BAL, DISHES);
  for (const slot of SLOTS) {
    expect(programCells(one, BAL)[slot].grams.b22).toBe(programCells(all, BAL)[slot].grams.b22);
    expect(programCells(one, BAL)[slot].grams.b18).toBe(programCells(board, BAL)[slot].grams.b18);
  }
  const meals: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 300 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  expect(programCells(one, BAL).lunch.grams.b22).toBe(String(fitDay(dishKcal(2200), meals, SLOTS).lunch));
});

test("the changed meals of a board: those whose save differs from the saved day, a tick off counted too", () => {
  const saved = buildBoard([BAL, LIGHT], DAY1);
  expect(changedCells([BAL, LIGHT], saved, saved).size).toBe(0);
  // "300" typed as "300,0" saves the same.
  const same = setGrams(saved, BAL, "lunch", "b18", "350,0");
  expect([...changedCells([BAL, LIGHT], same, saved)]).toEqual([]);
  const edited = setGrams(setGrams(saved, BAL, "lunch", "b18", "355"), LIGHT, "dinner", "l15", "260");
  expect([...changedCells([BAL, LIGHT], edited, saved)].sort()).toEqual(["b|lunch", "l|dinner"]);
});

test("a copy into another day: the meals copied take the source's dishes, grams and ticks, the rest of the day stays", () => {
  const source = buildBoard([BAL, LIGHT], DAY1, [{ variant_id: "b22", slot: "snack1" }]);
  // The target day: BALANCE 2200 has a dinner of its own and LIGHT 1500 a snack.
  const target = {
    rows: [
      { variant_id: "b22", slot: "dinner" as const, dish_id: "fillet", weight_g: 333 },
      { variant_id: "l15", slot: "snack2" as const, dish_id: "omelette", weight_g: 150 },
    ],
    skips: [],
  };
  const whole = copyIntoDay([BAL], source, target, BASE_SLOTS);
  // Only BALANCE's levels are compared and written.
  expect(whole.start.rows).toEqual([target.rows[0]]);
  expect(whole.rows).toEqual(expect.arrayContaining(DAY1.filter((row) => row.variant_id.startsWith("b"))));
  expect(whole.rows).toHaveLength(6);
  expect(whole.skips).toEqual([{ variant_id: "b22", slot: "snack1" }]);
  expect(whole.changes).toEqual([
    { program: "b", slot: "breakfast", replaced: [] },
    { program: "b", slot: "snack1", replaced: [] },
    { program: "b", slot: "lunch", replaced: [] },
    { program: "b", slot: "dinner", replaced: ["fillet"] },
  ]);

  // A level the source board was built without (added since): the copy does not take its meal away on the target.
  const one: BoardProgram = { ...BAL, levels: [BAL.levels[0]] };
  const older = buildBoard([one], DAY1.filter((row) => row.variant_id === "b18"));
  const withNew = copyIntoDay([BAL], older, { rows: [], skips: [] }, BASE_SLOTS);
  expect(withNew.skips).toEqual([]);

  // One meal: the target keeps the rest; copying it again changes nothing.
  const lunch = copyIntoDay([LIGHT], source, target, ["lunch"]);
  expect(lunch.rows).toEqual(expect.arrayContaining([target.rows[1], ...DAY1.filter((row) => row.variant_id.startsWith("l") && row.slot === "lunch")]));
  expect(lunch.changes).toEqual([{ program: "l", slot: "lunch", replaced: [] }]);
  const again = copyIntoDay([LIGHT], source, { rows: lunch.rows, skips: lunch.skips }, ["lunch"]);
  expect(again.changes).toEqual([]);
});

test("a meal from another program: the same kcal's dish and grams, a recipe copy only on its own level, else the share", () => {
  const A: BoardProgram = { id: "a", name: "A", color: "#000", active: true, levels: [{ id: "a12", kcal: 1200, mealsPerDay: 5 }, { id: "a15", kcal: 1500, mealsPerDay: 5 }] };
  const B: BoardProgram = { id: "bb", name: "B", color: "#000", active: true, levels: [{ id: "b12", kcal: 1200, mealsPerDay: 5 }, { id: "b18", kcal: 1800, mealsPerDay: 5 }] };
  const plov = { kcal: 160, protein: 8, fat: 6, carbs: 20, weight: 320 };
  const dishes = new Map([
    ["plov", plov],
    ["plov@a12", { ...plov, weight: 300 }],
    ["plov@a15", { ...plov, weight: 350 }],
    ["plov@b12", { ...plov, weight: 310 }],
    ["fish", { kcal: 140, protein: 20, fat: 6, carbs: 1, weight: 250 }],
  ]);
  const base: Record<string, string> = { "plov@a12": "plov", "plov@a15": "plov", "plov@b12": "plov" };
  const mainOf = (id: string) => base[id] ?? id;
  const copyFor = (main: string, level: string) => (main === "plov" && level === "b12" ? "plov@b12" : null);
  const rows: BoardRow[] = [
    { variant_id: "a12", slot: "lunch", dish_id: "plov@a12", weight_g: 300 },
    { variant_id: "a15", slot: "lunch", dish_id: "plov@a15", weight_g: 350 },
    { variant_id: "a12", slot: "dinner", dish_id: "fish", weight_g: 240 },
    { variant_id: "a15", slot: "dinner", dish_id: "fish", weight_g: 260 },
  ];
  const board = buildBoard([A, B], rows);
  // A's levels each hold their own copy of the plov: one dish to see.
  expect(shownCellDish(programCells(board, A).lunch, mainOf)).toBe("plov");

  const lunch = programCells(copyFromProgram(board, A, B, "lunch", dishes, mainOf, copyFor), B).lunch;
  // 1200 has its own copy of the plov (its recipe's portion); 1800 has none: the main dish and its share.
  expect(lunch.mixed).toEqual({ b12: "plov@b12", b18: "plov" });
  expect(lunch.grams).toEqual({ b12: "310", b18: String(sharePortion("lunch", SLOTS, 1800, 160, 320)) });
  expect(shownCellDish(lunch, mainOf)).toBe("plov");

  // The same dish on the same kcal keeps its grams.
  const dinner = programCells(copyFromProgram(board, A, B, "dinner", dishes, mainOf, copyFor), B).dinner;
  expect(dinner.dish).toBe("fish");
  expect(dinner.grams).toEqual({ b12: "240", b18: String(sharePortion("dinner", SLOTS, 1800, 140, 250)) });

  // An empty meal of the source changes nothing.
  expect(copyFromProgram(board, A, B, "breakfast", dishes, mainOf, copyFor)).toBe(board);
  // A level that does not get the meal keeps without it.
  const four: BoardProgram = { ...B, levels: [{ id: "b12", kcal: 1200, mealsPerDay: 4 }] };
  const snack = copyFromProgram(buildBoard([A, four], [...rows, { variant_id: "a12", slot: "snack2", dish_id: "fish", weight_g: 150 }]), A, four, "snack2", dishes, mainOf, copyFor);
  expect(programCells(snack, four).snack2.dish).toBeNull();
});

// ---------- the pages ----------

async function openBoard(page: Page, adminURL: (path?: string) => string, title: string, project: string, path = "/menu?day=1") {
  const session = `staff-${project}-board-edit-${title.replace(/\W+/g, "-").slice(0, 34)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL(path));
  expect(response?.status()).toBe(200);
  if (path.startsWith("/menu/cycle")) await expect(page.locator(".adm-topbar").getByRole("navigation", { name: m.tabsAria })).toBeVisible();
  else await expect(saveButton(page)).toBeVisible();
  // The program cards and the days rise in one after another (docs/plans/warm-wide-motion.md, slice 9): measured boxes
  // are where they stay once that is over.
  await entranceSettled(page);
}

const saveButton = (page: Page) => page.locator(".adm-topbar").getByRole("button", { name: m.saveDay });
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
const stepper = (page: Page, sign: "less" | "more", program: string, kcal: number, slot: (typeof SLOTS)[number]) =>
  page
    .getByRole("button", { name: (sign === "less" ? e.gramsLess : e.gramsMore)(5, program, kcal, m.slots[slot]), exact: true })
    .filter({ visible: true });
/** The quick dish search a dish button opens. */
const quick = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page) => page.locator(".adm-toast[data-open]");
const dayBar = (page: Page) => page.locator("#menu-board-form > .sticky");

/**
 * Discard or "Copy day…" of the day bar: a button beside the day on a wide window, an item of the day's "…" menu on a
 * phone. Returns the control that gets the focus back.
 */
async function dayTool(page: Page, day: number, tool: "discard" | "copy") {
  const button = page.getByRole("button", { name: tool === "discard" ? e.discardAria(day) : e.copyDayAria(day) }).filter({ visible: true });
  if ((await button.count()) > 0) {
    await button.click();
    return button;
  }
  const more = page.getByRole("button", { name: e.dayActionsAria(day) });
  await more.click();
  await page.getByRole("menuitem", { name: tool === "discard" ? e.discard : e.copyDay }).click();
  return more;
}

async function choose(page: Page, button: Locator, query: string) {
  await button.click();
  await expect(quick(page)).toBeVisible();
  await quick(page).getByRole("combobox").fill(query);
  await quick(page).getByRole("combobox").press("Enter");
  await expect(quick(page)).toHaveCount(0);
}

async function mealMenu(page: Page, program: string, slot: (typeof SLOTS)[number]) {
  await onScreen(page, program);
  await page.getByRole("button", { name: e.mealActionsAria(program, m.slots[slot]), exact: true }).filter({ visible: true }).click();
  // By its name: a menu closed a moment ago may still be fading out.
  const menu = page.getByRole("menu", { name: e.mealActionsAria(program, m.slots[slot]), exact: true });
  await expect(menu).toBeVisible();
  return menu;
}
async function levelMenu(page: Page, program: string, kcal: number, slot: (typeof SLOTS)[number]) {
  await onScreen(page, program);
  await page.getByRole("button", { name: m.levelActionsAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true }).click();
  const menu = page.getByRole("menu", { name: m.levelActionsAria(program, kcal, m.slots[slot]), exact: true });
  await expect(menu).toBeVisible();
  return menu;
}

// ---------- 1. grams ----------

test("grams: − and + move 5 g, the arrow keys 5 g and Shift 25 g, the portion and the day's total follow at once", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  const field = await grams(page, "BALANCE", 1800, "breakfast");
  const balance = await card(page, "BALANCE");
  await expect(field).toHaveValue("200");
  // 300 + 420 + 450 = 1170 kcal and 62 of drinks: 1232 of 1800.
  await expect(balance).toContainText(m.offTarget("-568"));

  await stepper(page, "more", "BALANCE", 1800, "breakfast").click();
  await expect(field).toHaveValue("205");
  // 205 g of the omelette is 308 kcal: the day is 1240 with the drinks.
  await expect(balance).toContainText("308 ккал");
  await expect(balance).toContainText(m.offTarget("-560"));

  await field.focus();
  await page.keyboard.press("ArrowUp");
  await expect(field).toHaveValue("210");
  await page.keyboard.press("Shift+ArrowUp");
  await expect(field).toHaveValue("235");
  await page.keyboard.press("ArrowDown");
  await expect(field).toHaveValue("230");
  await stepper(page, "less", "BALANCE", 1800, "breakfast").click();
  await expect(field).toHaveValue("225");
  await expect(balance).toContainText(m.offTarget("-530"));
  await expect(page.getByText(m.unsaved, { exact: true }).filter({ visible: true })).toBeVisible();

  // Enter goes on to the next level's field, never saves.
  await field.focus();
  await page.keyboard.press("Enter");
  await expect(await grams(page, "BALANCE", 2200, "breakfast")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toBeFocused();
  await expect(page.getByText(m.daySaved(1))).toHaveCount(0);
});

test("grams: a held + repeats until let go, and undo takes the whole hold back in one step", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  const field = await grams(page, "BALANCE", 2200, "lunch");
  await expect(field).toHaveValue("430");
  await stepper(page, "more", "BALANCE", 2200, "lunch").scrollIntoViewIfNeeded();
  const plus = (await stepper(page, "more", "BALANCE", 2200, "lunch").boundingBox())!;
  await page.mouse.move(plus.x + plus.width / 2, plus.y + plus.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1_100);
  await page.mouse.up();
  const held = Number(await field.inputValue());
  expect(held, "a held + steps more than twice").toBeGreaterThanOrEqual(445);
  expect(held % 5).toBe(0);
  // Let go: no more steps.
  await page.waitForTimeout(300);
  await expect(field).toHaveValue(String(held));
  await page.getByRole("button", { name: e.undoAria }).click();
  await expect(field).toHaveValue("430");
});

test("on a phone the grams and their − / + fit the card, 44 px each, nothing scrolls sideways", async ({ page, adminURL }, info) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await openBoard(page, adminURL, info.title, info.project.name);
  const region = await card(page, "BALANCE");
  const box = (await region.boundingBox())!;
  for (const sign of ["less", "more"] as const) {
    const button = (await stepper(page, sign, "BALANCE", 1800, "lunch").boundingBox())!;
    expect(button.x + button.width, `${sign} inside the card`).toBeLessThanOrEqual(box.x + box.width);
    if (info.project.name.endsWith("phone")) {
      expect(button.width).toBeGreaterThanOrEqual(44);
      expect(button.height).toBeGreaterThanOrEqual(44);
    }
  }
  const sideways = await page.evaluate(() => {
    const main = document.querySelector("main")!;
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, main.scrollWidth - main.clientWidth);
  });
  expect(sideways).toBeLessThanOrEqual(0);
  const fit = await page.evaluate(inspectFit);
  expect.soft(fit.cut).toEqual([]);
  expect.soft(fit.offCentre).toEqual([]);
  // The sticky day bar with its tools leaves the board most of the screen.
  expect((await dayBar(page).boundingBox())!.height).toBeLessThan(200);
});

// ---------- 2. the quick dish search ----------

test("the dish button opens a quick search: this meal's dishes first, typing filters, the keys choose, Escape gives focus back", async ({ page, adminURL, isMobile }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=3");
  const button = await cell(page, "BALANCE", "breakfast");
  await button.click();
  const search = quick(page);
  await expect(search).toBeVisible();
  await expect(search).toHaveAccessibleName(e.quickAria(m.slots.breakfast, "BALANCE"));
  const box = search.getByRole("combobox");
  if (!isMobile) await expect(box).toBeFocused();
  // Nothing chosen yet in this browser: the omelette, served at breakfast on day 1, heads the list.
  const groups = search.getByRole("group").filter({ has: page.getByRole("option") });
  await expect(groups.first()).toHaveAccessibleName(e.quickSameMeal(m.slots.breakfast));
  await expect(groups.first().getByRole("option")).toHaveCount(1);
  await expect(groups.first().getByRole("option")).toContainText("Омлет");
  await expect(groups.first().getByRole("option")).toContainText(m.recent(10));
  // Breakfast is shared: LIGHT is ticked.
  await expect(search.getByRole("checkbox", { name: "LIGHT" })).toBeChecked();

  // Any language: the Uzbek name finds the omelette.
  await box.fill("omlet");
  await expect(search.getByRole("option")).toHaveCount(1);
  await box.fill("кур");
  await expect(search.getByRole("option")).toHaveCount(2);
  await expect(search.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await box.press("ArrowDown");
  await expect(search.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(search.getByRole("option").nth(1)).toContainText("Курица с морковью");
  await box.press("Enter");
  await expect(search).toHaveCount(0);
  await expect(await cell(page, "BALANCE", "breakfast", "Курица с морковью")).toBeFocused();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue(String(sharePortion("breakfast", SLOTS, 1800, 150)));
  await expect(await grams(page, "LIGHT", 1200, "breakfast")).toHaveValue(String(sharePortion("breakfast", servedSlots(4), 1200, 150)));

  // Again: the dish just chosen is the first recent one, marked current.
  await (await cell(page, "BALANCE", "breakfast", "Курица с морковью")).click();
  const recent = quick(page).getByRole("group").filter({ has: page.getByRole("option") }).first();
  await expect(recent).toHaveAccessibleName(e.quickRecent);
  await expect(recent.getByRole("option").first()).toContainText("Курица с морковью");
  await expect(recent.getByRole("option").first()).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(quick(page)).toHaveCount(0);
  await expect(await cell(page, "BALANCE", "breakfast", "Курица с морковью")).toBeFocused();

  // A press on the dish button while it is open closes it (a phone's sheet covers the page: a press on its scrim).
  await (await cell(page, "BALANCE", "breakfast", "Курица с морковью")).click();
  await expect(quick(page)).toBeVisible();
  if (isMobile) await page.mouse.click(196, 640);
  else await (await cell(page, "BALANCE", "breakfast", "Курица с морковью")).click();
  await expect(quick(page)).toHaveCount(0);

  // The full picker is one press away, and Remove is here too.
  await (await cell(page, "LIGHT", "breakfast", "Курица с морковью")).click();
  await quick(page).getByRole("button", { name: e.quickAll }).click();
  await expect(dialog(page).getByRole("heading")).toHaveText(m.pickerTitle(m.slots.breakfast, "LIGHT"));
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await (await cell(page, "LIGHT", "breakfast", "Курица с морковью")).click();
  await quick(page).getByRole("button", { name: m.removeDish }).click();
  await expect(await cell(page, "LIGHT", "breakfast")).toBeVisible();
});

// ---------- 3. undo, redo, discard ----------

test("undo and redo walk back and forth through every edit since the save, by button and key; discard returns to the saved day", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  const undo = page.getByRole("button", { name: e.undoAria });
  const redo = page.getByRole("button", { name: e.redoAria });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("210");
  await stepper(page, "more", "BALANCE", 2200, "lunch").click();
  await choose(page, await cell(page, "LIGHT", "snack1"), "омлет");
  await expect(await cell(page, "LIGHT", "snack1", "Омлет")).toBeVisible();

  await undo.click();
  await expect(await cell(page, "LIGHT", "snack1")).toBeVisible();
  await undo.click();
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("430");
  await undo.click();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("200");
  await expect(undo).toBeDisabled();
  await expect(page.getByText(m.unsaved, { exact: true }).filter({ visible: true })).toHaveCount(0);
  await redo.click();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("210");

  // The keys, from anywhere but another field: also from a grams field.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("200");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("210");
  await (await grams(page, "BALANCE", 1800, "breakfast")).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("200");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await redo.click();
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("435");

  // Discard: the saved day, and Undo in its toast brings the edits back.
  await dayTool(page, 1, "discard");
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("200");
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("430");
  // Nothing left to discard.
  const discard = page.getByRole("button", { name: e.discardAria(1) }).filter({ visible: true });
  if ((await discard.count()) > 0) await expect(discard).toBeDisabled();
  else {
    await page.getByRole("button", { name: e.dayActionsAria(1) }).click();
    await expect(page.getByRole("menuitem", { name: e.discard })).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
  }
  await expect(toast(page)).toContainText(e.discarded);
  await toast(page).getByRole("button", { name: e.undo, exact: true }).click();
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("210");
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("435");
});

// ---------- 4. save feedback ----------

test("Save counts the changed meals, each is marked until saved, and the toast's Undo puts the saved day back", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await expect(page.locator("[data-changed]")).toHaveCount(0);
  // Nothing to save yet: Save is off.
  await expect(saveButton(page)).toBeDisabled();
  await expect(saveButton(page)).toHaveAttribute("aria-disabled", "true");
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("210");
  await expect(saveButton(page)).toBeEnabled();
  await (await grams(page, "BALANCE", 2200, "breakfast")).fill("260");
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("320");
  // Two meals of BALANCE's breakfast are one meal; LIGHT's lunch is the second.
  await expect(saveButton(page)).toHaveAccessibleName(`${m.saveDay} · ${e.saveCount(2)}`);
  await expect(page.locator("[data-changed]")).toHaveCount(2);
  await expect((await card(page, "BALANCE")).getByText(e.changed, { exact: true })).toHaveCount(1);
  // Back to the saved grams: no longer changed.
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("200");
  await (await grams(page, "BALANCE", 2200, "breakfast")).fill("250");
  await expect(saveButton(page)).toHaveAccessibleName(`${m.saveDay} · ${e.saveCount(1)}`);
  await (await grams(page, "BALANCE", 1800, "dinner")).fill("310");

  await saveButton(page).click();
  await expect(toast(page)).toContainText(m.daySaved(1));
  await expect(page.locator("[data-changed]")).toHaveCount(0);
  await expect(saveButton(page)).toHaveAccessibleName(m.saveDay);
  await expect(saveButton(page)).toBeDisabled();
  const undoSave = toast(page).getByRole("button", { name: e.undoSave, exact: true });
  await expect(undoSave).toBeEnabled();
  await undoSave.click();
  await expect(toast(page)).toContainText(e.saveUndone(1));
  await expect(await grams(page, "LIGHT", 1500, "lunch")).toHaveValue("300");
  await expect(await grams(page, "BALANCE", 1800, "dinner")).toHaveValue("300");
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(await grams(page, "LIGHT", 1500, "lunch")).toHaveValue("300");
  await expect(await grams(page, "BALANCE", 1800, "dinner")).toHaveValue("300");
});

test("the toast's Undo refused (the day changed elsewhere): the board stays as saved and says why", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("320");
  await saveButton(page).click();
  await expect(toast(page)).toContainText(m.daySaved(1));
  // Meanwhile another tab changes the same day.
  const other = await page.context().newPage();
  await other.goto(adminURL("/menu?day=1"));
  await expect(saveButton(other)).toBeVisible();
  await (await grams(other, "LIGHT", 1500, "lunch")).fill("340");
  await saveButton(other).click();
  await expect(toast(other)).toContainText(m.daySaved(1));
  await other.close();

  await toast(page).getByRole("button", { name: e.undoSave, exact: true }).click();
  await expect(page.getByText(m.changedElsewhere).filter({ visible: true })).toBeVisible();
  // Not put back to the day before the save: the board still shows what this tab saved.
  await expect(await grams(page, "LIGHT", 1500, "lunch")).toHaveValue("320");
});

test("Discard after the day was refreshed with another tab's change: the next save is compared with that day", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await (await grams(page, "BALANCE", 1800, "dinner")).fill("310");
  // Another tab changes the day.
  const other = await page.context().newPage();
  await other.goto(adminURL("/menu?day=1"));
  await expect(saveButton(other)).toBeVisible();
  await (await grams(other, "LIGHT", 1500, "lunch")).fill("340");
  await saveButton(other).click();
  await expect(toast(other)).toContainText(m.daySaved(1));
  await other.close();
  // This tab's page refreshes (a meal copied elsewhere) while its edit is still there.
  await (await mealMenu(page, "BALANCE", "breakfast")).getByRole("menuitem", { name: e.copyMeal }).click();
  const box = dialog(page);
  await box.getByRole("button", { name: m.day(9), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await box.getByRole("button", { name: e.copyRun(1) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("9"));
  await box.getByRole("button", { name: e.copyClose }).click();
  await expect(await grams(page, "BALANCE", 1800, "dinner")).toHaveValue("310");

  // Discard: the day as saved now, the other tab's change included; a new edit then saves.
  await dayTool(page, 1, "discard");
  await expect(await grams(page, "LIGHT", 1500, "lunch")).toHaveValue("340");
  await (await grams(page, "BALANCE", 1800, "dinner")).fill("305");
  await saveButton(page).click();
  await expect(toast(page)).toContainText(m.daySaved(1));
  await expect(page.getByText(m.changedElsewhere)).toHaveCount(0);
});

test("the toast's Undo is not offered over edits made after the save", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("320");
  await saveButton(page).click();
  await expect(toast(page)).toContainText(m.daySaved(1));
  const undoSave = toast(page).getByRole("button", { name: e.undoSave, exact: true });
  await expect(undoSave).toBeEnabled();
  await (await grams(page, "LIGHT", 1500, "lunch")).fill("330");
  await expect(undoSave).toBeDisabled();
});

// ---------- 5. copy ----------

test("copy the day: choose the days, see what each loses, and every program's meals land there as they are", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  const copy = await dayTool(page, 1, "copy");
  const box = dialog(page);
  await expect(box.getByRole("heading")).toHaveText(e.copyDayTitle(1));
  // Day 1 itself is not a target.
  await expect(box.getByRole("button", { name: m.day(1), exact: true })).toBeDisabled();
  await box.getByRole("button", { name: e.copyNext }).click();
  await expect(box.getByRole("alert")).toHaveText(e.copyPickDay);
  await box.getByRole("button", { name: m.day(4), exact: true }).click();
  await box.getByRole("button", { name: m.day(5), exact: true }).click();
  await expect(box.getByRole("button", { name: m.day(4), exact: true })).toHaveAttribute("aria-pressed", "true");
  await box.getByRole("button", { name: e.copyNext }).click();
  await expect(box).toContainText(e.copyCheck);
  await expect(box).toContainText(e.copyFills(`BALANCE · ${m.slots.breakfast}`));
  await expect(box).toContainText(e.copyFills(`LIGHT · ${m.slots.dinner}`));
  await box.getByRole("button", { name: e.copyRun(2) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("4, 5"));
  await box.getByRole("button", { name: e.copyClose }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(copy).toBeFocused();

  await page.goto(adminURL("/menu?day=5"));
  await expect(saveButton(page)).toBeVisible();
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("430");
  await expect(await grams(page, "LIGHT", 1200, "breakfast")).toHaveValue("150");
  await expect(await cell(page, "LIGHT", "dinner", "Курица с морковью")).toBeVisible();
});

test("copy the day for one program only: the other programs' meals on the target stay", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await dayTool(page, 1, "copy");
  const box = dialog(page);
  await box.getByRole("group", { name: e.copyPrograms }).getByRole("button", { name: "LIGHT" }).click();
  await box.getByRole("button", { name: m.day(2), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  // One program: the meals without its name.
  await expect(box).toContainText(e.copyFills(m.slots.lunch));
  await expect(box).not.toContainText("BALANCE");
  await box.getByRole("button", { name: e.copyRun(1) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("2"));
  await box.getByRole("button", { name: e.copyClose }).click();

  await page.goto(adminURL("/menu?day=2"));
  await expect(saveButton(page)).toBeVisible();
  await expect(await grams(page, "LIGHT", 1500, "lunch")).toHaveValue("300");
  // BALANCE's lunch is still each level's own dish.
  await expect((await card(page, "BALANCE")).getByText(m.mixed)).toBeVisible();
});

test("copy one meal to other days: what it replaces is listed, and a day changed meanwhile is refused while the others are copied", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await (await mealMenu(page, "BALANCE", "lunch")).getByRole("menuitem", { name: e.copyMeal }).click();
  const box = dialog(page);
  await expect(box.getByRole("heading")).toHaveText(e.copyMealTitle(m.slots.lunch, "BALANCE", 1));
  await box.getByRole("button", { name: m.day(2), exact: true }).click();
  await box.getByRole("button", { name: m.day(6), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await expect(box).toContainText(e.copyReplaces(m.slots.lunch, "Куриное филе на пару, Курица с морковью"));
  await expect(box).toContainText(e.copyFills(m.slots.lunch));

  // Meanwhile another tab gives day 6's BALANCE lunch a dish.
  const other = await page.context().newPage();
  await other.goto(adminURL("/menu?day=6"));
  await expect(saveButton(other)).toBeVisible();
  await choose(other, await cell(other, "BALANCE", "lunch"), "омлет");
  await saveButton(other).click();
  await expect(toast(other)).toContainText(m.daySaved(6));
  await other.close();

  await box.getByRole("button", { name: e.copyRun(2) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("2"));
  await expect(box).toContainText(e.copyFailed(6, m.changedElsewhere));
  await box.getByRole("button", { name: e.copyClose }).click();

  await page.goto(adminURL("/menu?day=2"));
  await expect(saveButton(page)).toBeVisible();
  await expect((await card(page, "BALANCE")).getByText(m.mixed)).toHaveCount(0);
  await expect(await cell(page, "BALANCE", "lunch", "Куриное филе на пару")).toBeVisible();
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("430");
  await page.goto(adminURL("/menu?day=6"));
  await expect(saveButton(page)).toBeVisible();
  await expect(await cell(page, "BALANCE", "lunch", "Омлет")).toBeVisible();
});

test("a meal taken from another program: its dish for every level that gets the meal, grams from the share", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu?day=3");
  // Nothing to take yet: LIGHT's snack menu offers no program.
  await expect((await mealMenu(page, "LIGHT", "snack1")).getByRole("menuitem", { name: e.copyFrom("BALANCE") })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await choose(page, await cell(page, "BALANCE", "snack1"), "омлет");
  // A snack is the program's own: LIGHT was not ticked.
  await expect(await cell(page, "LIGHT", "snack1")).toBeVisible();
  await (await mealMenu(page, "LIGHT", "snack1")).getByRole("menuitem", { name: e.copyFrom("BALANCE") }).click();
  await expect(await cell(page, "LIGHT", "snack1", "Омлет")).toBeVisible();
  await expect(await grams(page, "LIGHT", 1200, "snack1")).toHaveValue(String(sharePortion("snack1", servedSlots(4), 1200, 150)));
  await expect(await grams(page, "LIGHT", 1500, "snack1")).toHaveValue(String(sharePortion("snack1", SLOTS, 1500, 150)));
});

test("copying a meal with a gap in it is refused, even with an earlier gap elsewhere on the board", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await (await grams(page, "BALANCE", 1800, "breakfast")).fill("");
  await (await grams(page, "BALANCE", 2200, "lunch")).fill("");
  await (await mealMenu(page, "BALANCE", "lunch")).getByRole("menuitem", { name: e.copyMeal }).click();
  const box = dialog(page);
  await box.getByRole("button", { name: m.day(2), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await expect(box.getByRole("alert")).toHaveText(m.missingPortion("BALANCE", 2200, m.slots.lunch));
  // Dinner has no gap: it goes on to the check, the breakfast's gap is not copied.
  await page.keyboard.press("Escape");
  await (await mealMenu(page, "BALANCE", "dinner")).getByRole("menuitem", { name: e.copyMeal }).click();
  await box.getByRole("button", { name: m.day(2), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await expect(box).toContainText(e.copyCheck);
});

test("− on an empty grams field leaves it empty; + starts at the meal's share", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  const field = await grams(page, "BALANCE", 1800, "breakfast");
  await field.fill("");
  await stepper(page, "less", "BALANCE", 1800, "breakfast").click();
  await expect(field).toHaveValue("");
  await stepper(page, "more", "BALANCE", 1800, "breakfast").click();
  await expect(field).toHaveValue(String(sharePortion("breakfast", SLOTS, 1800, 150)));
});

// ---------- 6. fit per meal and per level ----------

test("fit one meal of one level, one level's day and one meal of every level, from the menus", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  await (await levelMenu(page, "BALANCE", 1800, "lunch")).getByRole("menuitem", { name: e.fitMeal(1800) }).click();
  // Breakfast and dinner keep 300 + 450 kcal of the filled meals' 1356 (the dishes' 1738: 1800 less the drinks): lunch 505 g.
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("505");
  await expect(await grams(page, "BALANCE", 1800, "breakfast")).toHaveValue("200");
  await expect(await grams(page, "BALANCE", 2200, "lunch")).toHaveValue("430");

  await (await levelMenu(page, "BALANCE", 2200, "dinner")).getByRole("menuitem", { name: e.fitLevel(2200) }).click();
  const three: FitMeal[] = [
    { slot: "breakfast", kcal100: 150, defaultWeight: 300 },
    { slot: "lunch", kcal100: 120, defaultWeight: 300 },
    { slot: "dinner", kcal100: 150, defaultWeight: 300 },
  ];
  const fitted = fitDay(dishKcal(2200), three, SLOTS);
  for (const meal of three) await expect(await grams(page, "BALANCE", 2200, meal.slot)).toHaveValue(String(fitted[meal.slot]));
  await expect(await grams(page, "BALANCE", 1800, "lunch")).toHaveValue("505");

  // LIGHT's dinner for both its levels.
  await (await mealMenu(page, "LIGHT", "dinner")).getByRole("menuitem", { name: e.fitMealAll }).click();
  const board = fitMeal(fitMeal(buildBoard([LIGHT], DAY1), LIGHT, "dinner", "l12", DISHES), LIGHT, "dinner", "l15", DISHES);
  await expect(await grams(page, "LIGHT", 1200, "dinner")).toHaveValue(programCells(board, LIGHT).dinner.grams.l12);
  await expect(await grams(page, "LIGHT", 1500, "dinner")).toHaveValue(programCells(board, LIGHT).dinner.grams.l15);
  // Each fitted level's total is now as near its target as its filled meals allow.
  const totals = levelTotals(programCells(board, LIGHT), LIGHT.levels[0], DISHES);
  expect(totals.filled).toBe(3);
});

// ---------- the 30 days ----------

const cycleCell = (page: Page, day: number, slot: (typeof SLOTS)[number], dish: string | null = null) =>
  page.getByRole("button", { name: c.cellAria("BALANCE", day, m.slots[slot], dish), exact: true }).filter({ visible: true });
const dayRow = (page: Page, day: number) => page.getByTestId(`cycle-day-${day}`).filter({ visible: true });

test("in the 30 days a cell opens the quick search, a choice saves at once, and the toast's Undo takes it back", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  await cycleCell(page, 3, "lunch").click();
  await expect(quick(page)).toHaveAccessibleName(e.quickAria(m.slots.lunch, `BALANCE · ${m.day(3)}`));
  // This program only: no ticks for others.
  await expect(quick(page).getByRole("checkbox")).toHaveCount(0);
  await quick(page).getByRole("combobox").fill("омлет");
  await quick(page).getByRole("combobox").press("Enter");
  await expect(dayRow(page, 3).getByText(c.daySavedShort)).toBeVisible();
  await expect(cycleCell(page, 3, "lunch", "Омлет")).toBeVisible();
  await expect(toast(page)).toContainText(m.daySaved(3));
  const undoSave = toast(page).getByRole("button", { name: e.undoSave, exact: true });
  await expect(undoSave).toBeEnabled();
  await undoSave.click();
  await expect(toast(page)).toContainText(e.saveUndone(3));
  await expect(cycleCell(page, 3, "lunch")).toBeVisible();
  await page.reload();
  await expect(cycleCell(page, 3, "lunch")).toBeVisible();
});

test("in the 30 days a day and a meal are copied to other days", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, "/menu/cycle?program=e2e-balance");
  await dayRow(page, 1).getByRole("button", { name: e.copyDayCycleAria("BALANCE", 1) }).click();
  const box = dialog(page);
  await expect(box.getByRole("heading")).toHaveText(`BALANCE · ${e.copyDayTitle(1)}`);
  // One program: no program switch.
  await expect(box.getByRole("group", { name: e.copyPrograms })).toHaveCount(0);
  await box.getByRole("button", { name: m.day(7), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await expect(box).toContainText(e.copyFills(m.slots.breakfast));
  await box.getByRole("button", { name: e.copyRun(1) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("7"));
  await box.getByRole("button", { name: e.copyClose }).click();
  await expect(cycleCell(page, 7, "breakfast", "Омлет")).toBeVisible();
  await expect(cycleCell(page, 7, "dinner", "Курица с морковью")).toBeVisible();

  // One meal, from its quick search.
  await cycleCell(page, 1, "breakfast", "Омлет").click();
  await quick(page).getByRole("button", { name: e.copyMeal }).click();
  await expect(box.getByRole("heading")).toHaveText(e.copyMealTitle(m.slots.breakfast, "BALANCE", 1));
  await box.getByRole("button", { name: m.day(8), exact: true }).click();
  await box.getByRole("button", { name: e.copyNext }).click();
  await box.getByRole("button", { name: e.copyRun(1) }).click();
  await expect(box.getByRole("status")).toContainText(e.copyDone("8"));
  await box.getByRole("button", { name: e.copyClose }).click();
  await expect(cycleCell(page, 8, "breakfast", "Омлет")).toBeVisible();
  await expect(cycleCell(page, 8, "lunch")).toBeVisible();
});

test("every new control has a name: the day bar's tools, the meal menus, the quick search and the copy dialog", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name);
  const unnamed = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("main button, .adm-topbar button, [role=dialog] button, [role=menu] [role^=menuitem], [role=option]"))
        .filter((el) => el.getClientRects().length > 0)
        .filter((el) => !(el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").trim())
        .map((el) => el.outerHTML.slice(0, 120)),
    );
  expect(await unnamed()).toEqual([]);
  await mealMenu(page, "BALANCE", "lunch");
  expect(await unnamed()).toEqual([]);
  await page.keyboard.press("Escape");
  await (await cell(page, "BALANCE", "lunch", "Куриное филе на пару")).click();
  expect(await unnamed()).toEqual([]);
  await page.keyboard.press("Escape");
  await dayTool(page, 1, "copy");
  expect(await unnamed()).toEqual([]);
});
