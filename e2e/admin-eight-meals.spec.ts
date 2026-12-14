import type { Locator, Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { getDictionary } from "../src/i18n";
import { locales } from "../src/i18n/config";
import {
  PORTION_LIMITS,
  STEP_G,
  buildCycle,
  dayComplete,
  fitDay,
  mealShares,
  servedSlots,
  sharePortion,
  shownSlots,
  type FitMeal,
} from "../src/lib/admin/menu-board";
import { SLOTS, type Slot } from "../src/lib/data/types";
import { SLOT_LABELS } from "../src/lib/telegram/menuCard";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Up to eight meals a day per calorie level (docs/plans/eight-meals.md, migrations 0047 and 0048): breakfast · second
 * breakfast · snack · lunch · afternoon snack · second lunch · dinner · evening snack.
 *
 * First the rules as plain checks (no page): the meals a count serves, the shares of a six-, seven- and eight-meal day,
 * the portion limits, and fitDay at 3 500 kcal. Then the back office on admin.localhost against the local Supabase mock,
 * whose "-board-" staff sessions with "-m6-" / "-m8-" in their id have BALANCE 3500 with six or eight meals besides
 * BALANCE 1800 / 2200 and LIGHT 1200 / 1500 (scripts/e2e-mock-supabase.mjs, boardPrograms): day 1 its breakfast, lunch
 * and dinner as the other levels', day 3 a dish in each of its meals (and in the five of 1800 and 2200), other days
 * empty. Last the site's menu, whose
 * mock day 30 holds all eight meals (stored out of order). Runs only in the `account` projects (Desktop Chrome and
 * Pixel 7).
 */
const t = getAdminDictionary("ru");
const m = t.menu;
const c = m.cycle;

// ---------- the rules ----------

test("served meals: six adds the evening snack, seven the second breakfast, eight the second lunch", () => {
  expect(servedSlots(3)).toEqual(["breakfast", "lunch", "dinner"]);
  expect(servedSlots(5)).toEqual(["breakfast", "snack1", "lunch", "snack2", "dinner"]);
  expect(servedSlots(6)).toEqual(["breakfast", "snack1", "lunch", "snack2", "dinner", "snack3"]);
  expect(servedSlots(7)).toEqual(["breakfast", "breakfast2", "snack1", "lunch", "snack2", "dinner", "snack3"]);
  expect(servedSlots(8)).toEqual([...SLOTS]);
  expect(servedSlots(9)).toEqual([...SLOTS]);
  // A meal with a dish counts whatever the count says, in time order.
  expect(servedSlots(5, ["lunch2"])).toEqual(["breakfast", "snack1", "lunch", "snack2", "lunch2", "dinner"]);
  expect(dayComplete(6, servedSlots(5))).toBe(false);
  expect(dayComplete(6, servedSlots(5), ["snack3"])).toBe(true);
});

test("the meals shown: the five, and the others only where a level gets them or a dish is there", () => {
  const five = ["breakfast", "snack1", "lunch", "snack2", "dinner"];
  expect(shownSlots([{ mealsPerDay: 4 }, { mealsPerDay: 5 }])).toEqual(five);
  expect(shownSlots([{ mealsPerDay: 5 }, { mealsPerDay: 6 }])).toEqual([...five, "snack3"]);
  expect(shownSlots([{ mealsPerDay: 8 }])).toEqual([...SLOTS]);
  expect(shownSlots([{ mealsPerDay: 3 }], ["breakfast2"])).toEqual(["breakfast", "breakfast2", ...five.slice(1)]);
  // A program's 30 days: the same rule over its levels and rows.
  const program = { id: "b", name: "BALANCE", color: "#000", active: true, levels: [{ id: "b35", kcal: 3500, mealsPerDay: 7 }] };
  expect(buildCycle(program, []).slots).toEqual(servedSlots(7));
});

test("shares of six, seven and eight meals: the plan's figures, adding up to 100; other sets scaled", () => {
  expect(mealShares(servedSlots(6))).toEqual({ breakfast: 20, snack1: 10, lunch: 25, snack2: 12, dinner: 20, snack3: 13 });
  expect(mealShares(servedSlots(7))).toEqual({ breakfast: 17, breakfast2: 10, snack1: 9, lunch: 23, snack2: 11, dinner: 18, snack3: 12 });
  expect(mealShares(SLOTS)).toEqual({ breakfast: 15, breakfast2: 9, snack1: 8, lunch: 19, snack2: 9, lunch2: 15, dinner: 15, snack3: 10 });
  // Four and five meals as before.
  expect(mealShares(servedSlots(5))).toEqual({ breakfast: 25, snack1: 10, lunch: 30, snack2: 12, dinner: 23 });
  expect(mealShares(servedSlots(4))).toEqual({ breakfast: 27, snack1: 13, lunch: 35, dinner: 25 });
  const sum = (shares: Partial<Record<Slot, number>>) => Object.values(shares).reduce((a, b) => a + (b ?? 0), 0);
  for (const meals of [3, 4, 5, 6, 7, 8]) expect(sum(mealShares(servedSlots(meals)))).toBeCloseTo(100, 6);
  // A set of the five keeps the five-meal shares scaled (three meals: as before eight meals).
  expect(mealShares(servedSlots(3)).lunch!).toBeCloseTo((30 * 100) / 78, 6);
  // Any other set scales the eight-meal shares: six meals with the second lunch instead of the evening snack.
  const odd = mealShares(["breakfast", "snack1", "lunch", "snack2", "lunch2", "dinner"]);
  expect(sum(odd)).toBeCloseTo(100, 6);
  expect(odd.lunch2!).toBeCloseTo((15 * 100) / 81, 6);
});

test("portion limits of the new meals: second breakfast and evening snack 120–450 g, second lunch 200–650 g", () => {
  expect(PORTION_LIMITS.breakfast2).toEqual([120, 450]);
  expect(PORTION_LIMITS.snack3).toEqual([120, 450]);
  expect(PORTION_LIMITS.lunch2).toEqual([200, 650]);
  // 3 500 kcal × 25 % of a six-meal day ÷ 150 kcal per 100 g = 583 g: inside lunch's 650 g.
  expect(sharePortion("lunch", servedSlots(6), 3500, 150)).toBe(585);
});

/** Typical dishes, kcal per 100 g by meal. */
const KCAL100: Record<Slot, number> = { breakfast: 150, breakfast2: 140, snack1: 120, lunch: 150, snack2: 105, lunch2: 130, dinner: 140, snack3: 110 };

for (const meals of [6, 7, 8]) {
  test(`fit a ${meals}-meal day of 3 500 kcal: within a step of the target, every portion in 5 g steps inside its limits`, () => {
    const day: FitMeal[] = servedSlots(meals).map((slot) => ({ slot, kcal100: KCAL100[slot], defaultWeight: 300 }));
    const grams = fitDay(3500, day);
    expect(Object.keys(grams).sort()).toEqual(servedSlots(meals).sort());
    let total = 0;
    for (const meal of day) {
      const g = grams[meal.slot]!;
      expect(g % STEP_G).toBe(0);
      expect(g).toBeGreaterThanOrEqual(PORTION_LIMITS[meal.slot][0]);
      expect(g).toBeLessThanOrEqual(PORTION_LIMITS[meal.slot][1]);
      total += (meal.kcal100 * g) / 100;
    }
    // One step of the richest dish at most (the fit ends within half a step unless the limits stop it).
    expect(Math.abs(total - 3500)).toBeLessThanOrEqual((Math.max(...day.map((meal) => meal.kcal100)) * STEP_G) / 100);
  });
}

test("where a limit binds the day lands under the target, as with five meals", () => {
  // Light dishes: lunch would need 3 500 × 25 % ÷ 60 = 1 458 g, so it stops at 650 g, as every meal at its top.
  const day: FitMeal[] = servedSlots(6).map((slot) => ({ slot, kcal100: 60, defaultWeight: 300 }));
  const grams = fitDay(3500, day);
  expect(grams.lunch).toBe(PORTION_LIMITS.lunch[1]);
  const total = day.reduce((sum, meal) => sum + (meal.kcal100 * grams[meal.slot]!) / 100, 0);
  expect(total).toBeLessThan(3500);
});

test("every meal has a name in the back office, on the site in uz, ru and en, and on the Telegram card", () => {
  for (const locale of locales) {
    const admin = getAdminDictionary(locale).menu.slots;
    const site = getDictionary(locale).slots;
    for (const slot of SLOTS) {
      expect(admin[slot], `${locale} admin ${slot}`).toBeTruthy();
      expect(site[slot], `${locale} site ${slot}`).toBeTruthy();
    }
    expect(new Set(SLOTS.map((slot) => admin[slot])).size).toBe(SLOTS.length);
  }
  for (const slot of SLOTS) expect(SLOT_LABELS[slot]).toBeTruthy();
  expect(getDictionary("ru").slots).toMatchObject({ breakfast2: "Второй завтрак", lunch2: "Второй обед", snack3: "Вечерний перекус" });
});

// ---------- the board and the 30 days ----------

async function openBoard(page: Page, adminURL: (path?: string) => string, title: string, project: string, meals: 6 | 8, path: string) {
  const session = `staff-${project}-board-m${meals}-${title.replace(/\W+/g, "-").slice(0, 30)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL(path));
  expect(response?.status()).toBe(200);
}

const saveButton = (page: Page) => page.locator(".adm-topbar").getByRole("button", { name: m.saveDay });

/** On a phone the board shows one program at a time: put `program` on screen (nothing to do on a wide window). */
async function onScreen(page: Page, program: string) {
  const programs = page.getByRole("group", { name: m.programsSwitchAria }).filter({ visible: true });
  if ((await programs.count()) === 0) return;
  const button = programs.getByRole("button", { name: program, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}
const cell = async (page: Page, program: string, slot: Slot, dish: string | null = null) => {
  await onScreen(page, program);
  return page.getByRole("button", { name: m.cellAria(program, m.slots[slot], dish), exact: true }).filter({ visible: true });
};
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
const grams = async (page: Page, program: string, kcal: number, slot: Slot) => {
  await onScreen(page, program);
  return page.getByRole("textbox", { name: m.gramsAria(program, kcal, m.slots[slot]), exact: true }).filter({ visible: true });
};

test("a six-meal level on the board: the evening snack is a row, its dish gets grams from its share, and the day saves", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, 6, "/menu?day=5");
  await expect(saveButton(page)).toBeVisible();

  // Six meals: the evening snack, never the second breakfast or lunch.
  await expect(await cell(page, "BALANCE", "snack3")).toBeVisible();
  await expect(page.getByRole("button", { name: m.cellAria("BALANCE", m.slots.breakfast2, null), exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: m.cellAria("BALANCE", m.slots.lunch2, null), exact: true })).toHaveCount(0);
  // An empty meal lists only the levels it is served to: 3500 has grams to come, 1800 and 2200 are not listed.
  const balance = page.getByRole("region", { name: "BALANCE", exact: true }).filter({ visible: true });
  await expect(balance).toContainText(m.meals(0, 6));

  await openFull(page, await cell(page, "BALANCE", "snack3"));
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("heading")).toHaveText(m.pickerTitle(m.slots.snack3, "BALANCE"));
  // Not a shared meal: LIGHT is not ticked.
  await expect(picker.getByRole("checkbox", { name: "LIGHT" })).not.toBeChecked();
  await picker.getByRole("button", { name: /Омлет/ }).click();
  await expect(picker).toBeHidden();

  const expected = String(sharePortion("snack3", servedSlots(6), 3500, 150));
  await expect(await grams(page, "BALANCE", 3500, "snack3")).toHaveValue(expected);
  await expect(await grams(page, "BALANCE", 1800, "snack3")).toHaveCount(0);
  await expect(balance).toContainText(m.meals(1, 6));

  await saveButton(page).click();
  await expect(page.getByText(m.daySaved(5)).filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(saveButton(page)).toBeVisible();
  await expect(await grams(page, "BALANCE", 3500, "snack3")).toHaveValue(expected);
  await expect(await cell(page, "BALANCE", "snack3", "Омлет")).toBeVisible();
});

test("day 3 of a six-meal level: every meal filled, its day complete", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, 6, "/menu?day=3");
  await expect(saveButton(page)).toBeVisible();
  const balance = page.getByRole("region", { name: "BALANCE", exact: true }).filter({ visible: true });
  await onScreen(page, "BALANCE");
  await expect(balance).toContainText(m.meals(6, 6));
  await expect(await cell(page, "BALANCE", "snack3", "Куриное филе на пару")).toBeVisible();
});

const dayRow = (page: Page, day: number) => page.getByTestId(`cycle-day-${day}`).filter({ visible: true });

test("the 30 days of a six-meal program: a column for the evening snack; eight meals: all eight", async ({ page, adminURL }, info) => {
  await openBoard(page, adminURL, info.title, info.project.name, 6, "/menu/cycle?program=balance");
  const table = page.getByRole("table", { name: c.tableAria("BALANCE") });
  await expect(table).toBeVisible();
  const three = dayRow(page, 3);
  await expect(three.getByRole("button", { name: c.cellAria("BALANCE", 3, m.slots.snack3, "Куриное филе на пару"), exact: true })).toBeVisible();
  await expect(three.getByRole("button", { name: c.cellAria("BALANCE", 3, m.slots.breakfast2, null), exact: true })).toHaveCount(0);
  // Day 5 is empty: one "—" per meal shown, six of them.
  await expect(dayRow(page, 5).getByText("—", { exact: true })).toHaveCount(6);
  // LIGHT (four and five meals) keeps its five columns.
  await page.goto(adminURL("/menu/cycle?program=light"));
  await expect(dayRow(page, 5).getByText("—", { exact: true })).toHaveCount(5);

  await openBoard(page, adminURL, info.title, info.project.name, 8, "/menu/cycle?program=balance");
  await expect(dayRow(page, 5).getByText("—", { exact: true })).toHaveCount(8);
  for (const slot of ["breakfast2", "lunch2", "snack3"] as const) {
    await expect(dayRow(page, 5).getByRole("button", { name: c.cellAria("BALANCE", 5, m.slots[slot], null), exact: true })).toBeVisible();
  }
});

// ---------- the site ----------

test("the site's menu lists a day of eight meals in time order with their names", async ({ page }) => {
  const site = getDictionary("ru");
  await page.goto("/ru/menu?day=30");
  const labels = page.locator("main li").filter({ has: page.getByRole("heading", { level: 3 }) }).locator("p.label").filter({ visible: true });
  await expect(labels).toHaveText(SLOTS.map((slot) => site.slots[slot]));
});
