import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import {
  firstWithDish,
  menuChanges,
  menuComplete,
  menuForNewLevel,
  nearestLevel,
  ownRecipeShare,
  refitLevel,
  rowsForLevel,
  skipsWithin,
  type LevelDish,
  type LevelMenuRow,
} from "../src/lib/admin/level-menu";
import { dishKcal, fitDay, levelRecipesOf, servedSlots } from "../src/lib/admin/menu-board";
import type { Slot } from "../src/lib/data/types";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Calorie levels on the Programs page (docs/plans/calorie-levels.md, slice 1), each a card: a tap opens its edit dialog,
 * the × in its corner deletes or archives it.
 *
 * First the menu rules of a new or changed level (lib/admin/level-menu.ts) as plain checks. Then the owner's add →
 * archive → restore on admin.localhost against the local Supabase mock, whose "-levels-" staff sessions see
 * (scripts/e2e-mock-supabase.mjs):
 *   BALANCE  1800 (5 meals, a live order), 2200 (5 meals)     LIGHT  1200 (4 meals), 1500 (5 meals, a finished order)
 *   day 1 of each: breakfast, lunch and dinner; other days empty.
 * A "staff-manager-" session is a manager; the owner's switch levels_managers is on for a "-lvon-" session (slice 2).
 * Runs only in the `account` projects (Desktop Chrome and Pixel 7).
 */
const t = getAdminDictionary("ru");
const l = t.levels;

// ---------- the menu rules ----------

const dishes = new Map<string, LevelDish>([
  ["omelette", { kcal: 150, weight: 200 }],
  ["fillet", { kcal: 120, weight: 300 }],
  ["chicken", { kcal: 150, weight: 300 }],
  ["yoghurt", { kcal: 60, weight: 150 }],
  ["salad", { kcal: 0, weight: 180 }],
]);

const row = (cycle_day: number, slot: LevelMenuRow["slot"], dish_id: string, weight_g: number): LevelMenuRow => ({ cycle_day, slot, dish_id, weight_g });

const source: LevelMenuRow[] = [
  row(1, "breakfast", "omelette", 200),
  row(1, "snack1", "yoghurt", 150),
  row(1, "lunch", "fillet", 350),
  row(1, "snack2", "yoghurt", 150),
  row(1, "dinner", "chicken", 300),
  row(2, "lunch", "fillet", 300),
  row(2, "dinner", "salad", 180),
];

const kcalOf = (rows: LevelMenuRow[], day: number) =>
  rows.filter((r) => r.cycle_day === day).reduce((sum, r) => sum + ((dishes.get(r.dish_id)?.kcal ?? 0) * r.weight_g) / 100, 0);

test("the nearest level fills a new one: nearest calories, the lower one on a tie, never the level itself", () => {
  const levels = [
    { id: "a", kcal: 1800 },
    { id: "b", kcal: 2200 },
    { id: "c", kcal: 1500 },
  ];
  expect(nearestLevel(levels, 2000)?.id).toBe("a");
  expect(nearestLevel(levels, 2100)?.id).toBe("b");
  expect(nearestLevel(levels, 1000)?.id).toBe("c");
  expect(nearestLevel(levels, 1800, "a")?.id).toBe("c");
  expect(nearestLevel([], 1800)).toBeNull();
});

test("a new level copies the nearest level's dishes per day and meal, with grams for its own calories", () => {
  const { rows: menu, skips } = menuForNewLevel(source, dishes, 2000, 5);
  expect(skips).toEqual([]);
  // Same dishes in the same places.
  expect(menu.map((r) => `${r.cycle_day}:${r.slot}:${r.dish_id}`)).toEqual(source.map((r) => `${r.cycle_day}:${r.slot}:${r.dish_id}`));
  // Day 1's grams are the board's own rule for 2000 kcal (its dishes: the target less the drinks), so a full day lands
  // near its target.
  const day1 = fitDay(dishKcal(2000), menu.filter((r) => r.cycle_day === 1).map((r) => ({ slot: r.slot, kcal100: dishes.get(r.dish_id)!.kcal, defaultWeight: dishes.get(r.dish_id)!.weight })), servedSlots(5));
  for (const r of menu.filter((m) => m.cycle_day === 1)) expect(r.weight_g).toBe(day1[r.slot]);
  expect(Math.abs(kcalOf(menu, 1) - 2000)).toBeLessThan(150);
  // A dish without calories keeps its default portion.
  expect(menu.find((r) => r.cycle_day === 2 && r.slot === "dinner")?.weight_g).toBe(180);
  // Empty days stay empty.
  expect(menu.some((r) => r.cycle_day === 3)).toBe(false);
});

test("a new level with fewer meals takes only the meals it is served", () => {
  const { rows: menu } = menuForNewLevel(source, dishes, 1200, 3);
  expect(menu.filter((r) => r.cycle_day === 1).map((r) => r.slot)).toEqual(["breakfast", "lunch", "dinner"]);
  expect(menu.filter((r) => r.cycle_day === 2).map((r) => r.slot)).toEqual(["lunch", "dinner"]);
});

test("a new level takes the source's skipped meals that its count serves, and leaves them out", () => {
  // The source skips day 2's breakfast and second snack: a four-meal level is not served the second snack anyway.
  const { rows, skips } = menuForNewLevel(source, dishes, 1600, 4, [
    { cycle_day: 2, slot: "breakfast" },
    { cycle_day: 2, slot: "snack2" },
  ]);
  expect(skips).toEqual([{ cycle_day: 2, slot: "breakfast" }]);
  expect(rows.filter((r) => r.cycle_day === 2).map((r) => r.slot)).toEqual(["lunch", "dinner"]);
});

test("a meal count change keeps the skips its new count serves and drops the rest", () => {
  const skips = [
    { cycle_day: 1, slot: "snack1" as const },
    { cycle_day: 1, slot: "snack2" as const },
    { cycle_day: 3, slot: "lunch" as const },
  ];
  expect(skipsWithin(skips, 4)).toEqual([skips[0], skips[2]]);
  expect(skipsWithin(skips, 3)).toEqual([skips[2]]);
  // Five meals, day 1's first snack skipped: the re-slotted day leaves it out, the source fills the second snack.
  const own = [row(1, "breakfast", "omelette", 200), row(1, "lunch", "fillet", 350), row(1, "dinner", "chicken", 300)];
  const more = refitLevel(own, dishes, 1800, 5, { mealsChanged: true, source, skips: [skips[0]] });
  expect(more.map((r) => r.slot)).toEqual(["breakfast", "lunch", "snack2", "dinner"]);
  // A dish wins: the level's own dish in a skipped meal its new count serves stays.
  const kept = refitLevel([...own, row(1, "snack1", "yoghurt", 150)], dishes, 1800, 5, { mealsChanged: true, source, skips: [skips[0]] });
  expect(kept.map((r) => r.slot)).toEqual(["breakfast", "snack1", "lunch", "snack2", "dinner"]);
  // Calories alone: a skipped meal stays out, and the day is fitted over the meals it gets.
  const refit = refitLevel(own, dishes, 2000, 4, { skips: [{ cycle_day: 1, slot: "snack1" }] });
  expect(refit.map((r) => r.slot)).toEqual(["breakfast", "lunch", "dinner"]);
  const fitted = fitDay(dishKcal(2000), own.map((r) => ({ slot: r.slot, kcal100: dishes.get(r.dish_id)!.kcal, defaultWeight: 0 })), ["breakfast", "lunch", "dinner"]);
  for (const r of refit) expect(r.weight_g).toBe(fitted[r.slot]);
});

test("new calories re-fit the grams and keep every meal, even one the count would not serve", () => {
  const own = [row(1, "breakfast", "omelette", 200), row(1, "lunch", "fillet", 350), row(1, "snack2", "yoghurt", 150), row(1, "dinner", "chicken", 300)];
  const next = refitLevel(own, dishes, 2400, 3);
  expect(next.map((r) => `${r.slot}:${r.dish_id}`)).toEqual(["breakfast:omelette", "lunch:fillet", "snack2:yoghurt", "dinner:chicken"]);
  expect(kcalOf(next, 1)).toBeGreaterThan(kcalOf(own, 1));
});

test("a new meal count drops the meals no longer served and fills new ones from the source", () => {
  const own = [row(1, "breakfast", "omelette", 200), row(1, "snack1", "yoghurt", 150), row(1, "lunch", "fillet", 350), row(1, "dinner", "chicken", 300)];
  const fewer = refitLevel(own, dishes, 1800, 3, { mealsChanged: true });
  expect(fewer.map((r) => r.slot)).toEqual(["breakfast", "lunch", "dinner"]);
  const more = refitLevel(own, dishes, 1800, 5, { mealsChanged: true, source });
  expect(more.map((r) => `${r.slot}:${r.dish_id}`)).toEqual(["breakfast:omelette", "snack1:yoghurt", "lunch:fillet", "snack2:yoghurt", "dinner:chicken"]);
  // A day the level left empty stays empty, though the source has dishes there.
  expect(more.every((r) => r.cycle_day === 1)).toBe(true);
});

test("menu changes: only new or different rows are written, and rows that go are removed", () => {
  const before = [row(1, "breakfast", "omelette", 200), row(1, "snack1", "yoghurt", 150), row(1, "lunch", "fillet", 350)];
  const after = [row(1, "breakfast", "omelette", 200), row(1, "lunch", "fillet", 400), row(1, "dinner", "chicken", 300)];
  const { upsert, remove } = menuChanges(before, after);
  expect(upsert.map((r) => `${r.slot}:${r.weight_g}`)).toEqual(["lunch:400", "dinner:300"]);
  expect(remove.map((r) => r.slot)).toEqual(["snack1"]);
});

// The levels' own recipes (migration 0050): the source level has a copy of the fillet and of the chicken, level "own" a
// copy of the fillet and a switched-off one of the chicken, a new level none.
const recipeDish = (id: string, kcal: number, weight: number, base: string | null = null, levelOf: string | null = null, active = true) => ({
  id, kcal, protein: 0, fat: 0, carbs: 0, weight, base, level: levelOf, active,
});
const recipes = levelRecipesOf([
  recipeDish("omelette", 150, 200),
  recipeDish("fillet", 120, 300),
  recipeDish("chicken", 150, 300),
  recipeDish("fillet@source", 110, 333, "fillet", "source"),
  recipeDish("chicken@source", 140, 287, "chicken", "source"),
  recipeDish("fillet@own", 105, 341, "fillet", "own"),
  recipeDish("chicken@own", 135, 299, "chicken", "own", false),
]);
const copies = [row(1, "breakfast", "omelette", 210), row(1, "lunch", "fillet@source", 333), row(1, "dinner", "chicken@source", 287)];
const fittedMains = (kcal: number, slots: number) =>
  fitDay(
    dishKcal(kcal),
    [
      { slot: "breakfast", kcal100: 150, defaultWeight: 200 },
      { slot: "lunch", kcal100: 120, defaultWeight: 300 },
      { slot: "dinner", kcal100: 150, defaultWeight: 300 },
    ],
    servedSlots(slots),
  );

test("a new level never takes the source level's recipe copies: it gets the main dishes, fitted to its own calories", () => {
  const { rows: menu } = menuForNewLevel(rowsForLevel(copies, recipes, "new", 2000, 5), recipes.dishes, 2000, 5);
  expect(menu.map((r) => `${r.slot}:${r.dish_id}`)).toEqual(["breakfast:omelette", "lunch:fillet", "dinner:chicken"]);
  const want = fittedMains(2000, 5);
  for (const r of menu) expect(r.weight_g).toBe(want[r.slot]);
  expect(ownRecipeShare(menu, recipes.dishes)).toBe("none");
});

test("meals taken from another level come as this level's own copy at its own portion, else as the main dish", () => {
  const own = [row(1, "breakfast", "omelette", 210)];
  const source = rowsForLevel(copies, recipes, "own", 1800, 5);
  // A dish that is not a copy is taken as it is; a switched-off copy is not given.
  expect(source[0]).toEqual(copies[0]);
  const menu = refitLevel(own, recipes.dishes, 1800, 5, { mealsChanged: true, source });
  expect(menu.map((r) => `${r.slot}:${r.dish_id}`)).toEqual(["breakfast:omelette", "lunch:fillet@own", "dinner:chicken"]);
  expect(menu.find((r) => r.slot === "lunch")?.weight_g).toBe(341);
  expect(ownRecipeShare(menu, recipes.dishes)).toBe("some");
});

test("new calories re-fit the main dishes and keep the portions of the level's own recipes", () => {
  // Main dishes only: every one is fitted to the new calories.
  const mains = [row(1, "breakfast", "omelette", 210), row(1, "lunch", "fillet", 300), row(1, "dinner", "chicken", 250)];
  const want = fittedMains(2600, 5);
  for (const r of refitLevel(mains, recipes.dishes, 2600, 5)) expect(r.weight_g).toBe(want[r.slot]);

  // One own recipe among them: it stays, the others move.
  const mixed = refitLevel([mains[0], row(1, "lunch", "fillet@own", 341), mains[2]], recipes.dishes, 2600, 5);
  expect(mixed.find((r) => r.slot === "lunch")).toEqual(row(1, "lunch", "fillet@own", 341));
  expect(mixed.find((r) => r.slot === "breakfast")!.weight_g).toBeGreaterThan(210);
  expect(mixed.find((r) => r.slot === "dinner")!.weight_g).toBeGreaterThan(250);
  expect(ownRecipeShare(mixed, recipes.dishes)).toBe("some");

  // Own recipes only: nothing moves, and the answer can say so.
  const all = [row(1, "lunch", "fillet@own", 341)];
  expect(refitLevel(all, recipes.dishes, 2600, 5)).toEqual(all);
  expect(ownRecipeShare(all, recipes.dishes)).toBe("all");
  expect(ownRecipeShare([], recipes.dishes)).toBe("none");
});

const FOUR: Slot[] = ["breakfast", "snack1", "lunch", "dinner"];
const FIVE: Slot[] = [...FOUR, "snack2"];
/** A full menu of `days` days: the omelette in every meal of `slots`. */
const fullMenu = (slots: Slot[], days: number) =>
  Array.from({ length: days }, (_, i) => slots.map((slot) => row(i + 1, slot, "omelette", 200))).flat();

test("a menu is complete when every needed meal of the current cycle has a dish: five meals beside a four-meal level are not", () => {
  const four = fullMenu(FOUR, 10);
  const new4 = menuForNewLevel(four, dishes, 1600, 4);
  expect(menuComplete(new4.rows, new4.skips, 4, 10)).toBe(true);
  const new5 = menuForNewLevel(four, dishes, 1600, 5);
  expect(menuComplete(new5.rows, new5.skips, 5, 10)).toBe(false);
  // The fifth meal skipped on every day is not missing; on all days but one it is.
  const skips = Array.from({ length: 10 }, (_, i) => ({ cycle_day: i + 1, slot: "snack2" as const }));
  expect(menuComplete(four, skips, 5, 10)).toBe(true);
  expect(menuComplete(four, skips.slice(1), 5, 10)).toBe(false);
  // Only the current cycle's days count.
  expect(menuComplete(four, [], 4, 11)).toBe(false);
  expect(menuComplete(four, [], 4, 7)).toBe(true);
});

test("a meal the nearest level is not served comes from the nearest level that is", () => {
  const near = [row(1, "lunch", "fillet", 350)];
  const far = [row(1, "lunch", "chicken", 300), row(1, "snack2", "yoghurt", 150)];
  expect(firstWithDish([near, far])).toEqual([near[0], far[1]]);
  expect(firstWithDish([near])).toEqual(near);
  expect(firstWithDish([])).toEqual([]);
});

// ---------- the Programs page ----------

async function openPrograms(page: Page, adminURL: (path?: string) => string, title: string, project: string) {
  const session = `staff-${project}-levels-${title.replace(/\W+/g, "-").slice(0, 40)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL("/programs"));
  expect(response?.status()).toBe(200);
  // Hydrated: Add opens its fields only once the page takes clicks.
  await expect(page.getByRole("button", { name: l.addAria("BALANCE") })).toBeVisible();
}

const level = (page: Page, kcal: number) => page.getByRole("group", { name: `${kcal} ${t.common.kcal}`, exact: true });

test("the owner adds a level, archives one and restores it; a level with a live order cannot be archived", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);

  // Each card's corner × removes it: Delete when nothing refers to the level, Archive otherwise. BALANCE 1800 has a live
  // order: Archive waits, and says why. It has orders, so it is never Delete.
  const busy = level(page, 1800);
  await expect(busy.getByRole("button", { name: l.archiveAria(1800) })).toBeDisabled();
  await expect(busy.getByText(l.archiveBlocked(1))).toBeVisible();
  await expect(busy.getByRole("button", { name: l.deleteAria(1800) })).toHaveCount(0);
  // LIGHT 1200 has never been ordered: the × deletes. LIGHT 1500 has a finished order: the × archives.
  await expect(level(page, 1200).getByRole("button", { name: l.deleteAria(1200) })).toBeEnabled();
  await expect(level(page, 1500).getByRole("button", { name: l.deleteAria(1500) })).toHaveCount(0);
  await expect(level(page, 1500).getByRole("button", { name: l.archiveAria(1500) })).toBeEnabled();

  // Add 2000 kcal to BALANCE: it says it fills from 1800 (the tie with 2200 goes to the lower one).
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await add.getByLabel(l.kcal).fill("2000");
  await add.getByLabel(l.meals).fill("5");
  await add.getByLabel(l.price).fill("270000");
  await expect(add.getByText(l.addHint("BALANCE 1800"))).toBeVisible();
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.addedPartly)).toBeVisible();

  // The new level sits between 1800 and 2200, hidden from the site, with its price.
  const added = level(page, 2000);
  await expect(added).toBeVisible();
  await expect(page.getByRole("checkbox", { name: t.programs.showAria(2000) })).not.toBeChecked();
  await expect(page.getByLabel(t.programs.priceAria(2000))).toHaveValue(formatSum(270000));
  const order = await page.getByRole("group", { name: /^\d+ ккал$/ }).allInnerTexts();
  const kcals = order.map((text) => Number(text.match(/^(\d+) ккал/)?.[1]));
  expect(kcals.slice(0, 3)).toEqual([1800, 2000, 2200]);

  // Archive LIGHT 1500 with its ×: it leaves the list and goes to "Archive (1)".
  await level(page, 1500).getByRole("button", { name: l.archiveAria(1500) }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(l.archiveTitle(`LIGHT 1500 ${t.common.kcal}`));
  await confirm.getByRole("button", { name: l.archive }).click();
  await expect(page.getByText(l.archived)).toBeVisible();
  await expect(level(page, 1500)).toHaveCount(0);
  const archive = page.getByText(l.archiveList(1), { exact: true });
  await expect(archive).toBeVisible();

  // Restore it: back in the list, hidden from the site.
  await archive.click();
  await page.getByRole("button", { name: l.restoreAria(1500) }).click();
  await expect(page.getByText(l.restored)).toBeVisible();
  await expect(level(page, 1500)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: t.programs.showAria(1500) })).not.toBeChecked();
  await expect(page.getByText(l.archiveList(1), { exact: true })).toHaveCount(0);

  // The new 2000 has nothing referring to it: its × deletes it, after the confirm.
  const remove = level(page, 2000).getByRole("button", { name: l.deleteAria(2000) });
  await expect(remove).toHaveClass(/\badm-wiggle\b/);
  await remove.click();
  const sure = page.getByRole("alertdialog");
  await expect(sure).toContainText(l.deleteTitle(`BALANCE 2000 ${t.common.kcal}`));
  await sure.getByRole("button", { name: l.delete }).click();
  await expect(page.getByText(l.deleted)).toBeVisible();
  await expect(level(page, 2000)).toHaveCount(0);
});

test("a tap anywhere on a level's card opens its calories and meals in a dialog; Escape closes it; its own fields do not", async ({ page, adminURL, isMobile }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);
  const card = level(page, 2200);
  const dialog = page.getByRole("dialog", { name: `BALANCE 2200 ${t.common.kcal}` });

  // The price field and the "On the site" switch are the card's own: a press there opens nothing. (Through the card:
  // while the page streams in, a hidden copy of the segment may still be in the document.)
  await card.getByLabel(t.programs.priceAria(2200)).click();
  await card.getByText(t.programs.onSite, { exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // A tap on the card's calories opens the dialog with the level's values; Escape closes it, back on the card.
  await card.getByText(`2200 ${t.common.kcal}`, { exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel(l.kcal)).toHaveValue("2200");
  await expect(dialog.getByLabel(l.meals)).toHaveValue("5");
  await expect(dialog.getByText(l.editHint)).toBeVisible();
  // Save waits for a change, and waits again once the values are back to the saved ones.
  const save = dialog.getByRole("button", { name: t.common.save });
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await dialog.getByLabel(l.meals).fill("4");
  await expect(save).toBeEnabled();
  await dialog.getByLabel(l.meals).fill("5");
  await expect(save).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // From the keyboard: the card takes focus and Enter opens it; a new value and Enter in a field save and close.
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(l.kcal).fill("2300");
  await dialog.getByLabel(l.kcal).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(level(page, 2300)).toBeVisible();
  await expect(level(page, 2200)).toHaveCount(0);

  // The × wiggles under the pointer (a short rotate), unless motion is reduced.
  const remove = level(page, 1500).getByRole("button", { name: l.archiveAria(1500) });
  await expect(remove).toHaveClass(/\badm-wiggle\b/);
  if (!isMobile) {
    await remove.hover();
    await expect.poll(() => remove.evaluate((el) => getComputedStyle(el).animationName)).toBe("adm-wiggle");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.mouse.move(0, 0);
    await remove.hover();
    expect(await remove.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  }
});

test("a level's calories and meals stay while it has a live order, and a duplicate is refused in words", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);

  // BALANCE 1800: Edit opens the dialog with the calories locked and the reason said.
  await page.getByRole("button", { name: l.editAria(1800) }).click();
  const edit = page.getByRole("dialog", { name: `BALANCE 1800 ${t.common.kcal}` });
  await expect(edit.getByLabel(l.kcal)).toBeDisabled();
  await expect(edit.getByLabel(l.meals)).toBeDisabled();
  await expect(edit.getByRole("button", { name: t.common.save })).toHaveCount(0);
  await expect(edit.getByText(l.kcalLocked(1))).toBeVisible();
  await edit.getByRole("button", { name: t.common.cancel }).click();
  await expect(edit).toHaveCount(0);

  // Adding a level BALANCE already has: refused, nothing added.
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await add.getByLabel(l.kcal).fill("2200");
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.duplicate)).toBeVisible();
  await expect(level(page, 2200)).toHaveCount(1);
});

// ---------- the levels' own recipes (migration 0050) ----------

const MOCK_REST = `http://localhost:${process.env.E2E_MOCK_PORT ?? 5595}/rest/v1`;
const BALANCE_2200 = "e2e00000-0000-4000-8000-000000000102";
const LIGHT_1200 = "e2e00000-0000-4000-8000-000000000103";
const LIGHT_1500 = "e2e00000-0000-4000-8000-000000000104";
/** The mock's cycle: no settings rows, so the default length. */
const CYCLE_DAYS = 30;
const mainDish = (n: number) => `e2e00000-0000-4000-8000-0000000000d${n}`;
const copyDish = (n: number) => `e2e00000-0000-4000-8000-0000000022d${n}`;

/** The mock's REST API as this page's own session. */
async function mockRest(page: Page) {
  const cookie = (await page.context().cookies()).find((one) => one.name === SESSION_COOKIE)!.value;
  const { access_token } = JSON.parse(Buffer.from(cookie.replace("base64-", ""), "base64url").toString()) as { access_token: string };
  const headers = { authorization: `Bearer ${access_token}`, "content-type": "application/json" };
  const post = async (table: string, body: unknown) =>
    expect((await fetch(`${MOCK_REST}/${table}`, { method: "POST", headers, body: JSON.stringify(body) })).status).toBe(201);
  const read = async <T,>(path: string) => (await (await fetch(`${MOCK_REST}/${path}`, { headers })).json()) as T[];
  return {
    /** Gives a level its own copy of dish `n` (100 kcal per 100 g, 333 g) and puts it in a meal of its day 1. */
    async ownRecipe(n: number, slot: LevelMenuRow["slot"], levelId = BALANCE_2200) {
      await post("dishes", {
        id: copyDish(n), name_ru: `Копия ${n}`, name_uz: `Nusxa ${n}`, kcal_100: 100, default_weight_g: 333, active: true,
        base_dish_id: mainDish(n), level_variant_id: levelId,
      });
      await post("menu_items", { variant_id: levelId, cycle_day: 1, slot, dish_id: copyDish(n), weight_g: 333 });
    },
    /** Puts the omelette in these meals of a level on every day of the cycle. */
    async fill(levelId: string, slots: Slot[]) {
      await post("menu_items", fullMenu(slots, CYCLE_DAYS).map((r) => ({ ...r, variant_id: levelId, dish_id: mainDish(3) })));
    },
    /** A level's day 1, per meal. */
    async dayOf(kcal: number) {
      const [{ id }] = await read<{ id: string }>(`program_variants?kcal=eq.${kcal}`);
      const rows = await read<LevelMenuRow>(`menu_items?variant_id=eq.${id}&cycle_day=eq.1`);
      return Object.fromEntries(rows.map((r) => [r.slot, { dish: r.dish_id, grams: r.weight_g }]));
    },
  };
}

test("a level added beside one with its own recipes gets the main dishes in the same meals", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);
  const rest = await mockRest(page);
  await rest.ownRecipe(2, "lunch");
  await rest.ownRecipe(1, "dinner");

  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await add.getByLabel(l.kcal).fill("2400");
  await expect(add.getByText(l.addHint("BALANCE 2200"))).toBeVisible();
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.addedPartly)).toBeVisible();

  const want = fittedMains(2400, 5);
  expect(await rest.dayOf(2400)).toEqual({
    breakfast: { dish: mainDish(3), grams: want.breakfast },
    lunch: { dish: mainDish(2), grams: want.lunch },
    dinner: { dish: mainDish(1), grams: want.dinner },
  });
});

test("a level's new calories: its own recipes keep the kitchen's portions and the answer says so", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);
  const rest = await mockRest(page);
  await rest.ownRecipe(2, "lunch");
  const change = async (from: number, to: number) => {
    await page.getByRole("button", { name: l.editAria(from) }).click();
    const dialog = page.getByRole("dialog", { name: `BALANCE ${from} ${t.common.kcal}` });
    await dialog.getByLabel(l.kcal).fill(String(to));
    await dialog.getByRole("button", { name: t.common.save }).click();
    await expect(dialog).toHaveCount(0);
  };

  // One own recipe: it stays, the main dishes move.
  await change(2200, 2600);
  await expect(level(page, 2600).getByText(l.savedSomeOwnRecipes)).toBeVisible();
  const some = await rest.dayOf(2600);
  expect(some.lunch).toEqual({ dish: copyDish(2), grams: 333 });
  expect(some.breakfast.grams).not.toBe(250);
  expect(some.dinner.grams).not.toBe(370);

  // Own recipes only: nothing moves.
  await rest.ownRecipe(1, "dinner");
  await rest.ownRecipe(3, "breakfast");
  await change(2600, 2700);
  await expect(level(page, 2700).getByText(l.savedOwnRecipes)).toBeVisible();
  expect(Object.values(await rest.dayOf(2700)).map((meal) => meal.grams)).toEqual([333, 333, 333]);
});

test("more meals for a level beside one with its own recipes: the new meal comes as the main dish", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);
  const rest = await mockRest(page);
  // LIGHT 1500 cooks its own copy of the fillet as its second snack; LIGHT 1200 goes from four meals to five.
  await rest.ownRecipe(2, "snack2", LIGHT_1500);
  await page.getByRole("button", { name: l.editAria(1200) }).click();
  const dialog = page.getByRole("dialog", { name: `LIGHT 1200 ${t.common.kcal}` });
  await dialog.getByLabel(l.meals).fill("5");
  await dialog.getByRole("button", { name: t.common.save }).click();
  await expect(dialog).toHaveCount(0);
  await expect(level(page, 1200).getByText(`${l.savedMeals} ${l.mealsEmpty}`, { exact: true })).toBeVisible();
  expect((await rest.dayOf(1200)).snack2.dish).toBe(mainDish(2));
});

test("the answer says whether every meal has a dish, and a missing meal comes from the nearest level that has it", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);
  const rest = await mockRest(page);
  await rest.fill(LIGHT_1200, FOUR);
  await rest.fill(LIGHT_1500, FIVE);
  const addLight = async (kcal: number, meals: number) => {
    await page.getByRole("button", { name: l.addAria("LIGHT") }).click();
    const add = page.getByRole("group", { name: l.addAria("LIGHT") });
    await add.getByLabel(l.kcal).fill(String(kcal));
    await add.getByLabel(l.meals).fill(String(meals));
    await add.getByRole("button", { name: l.addButton }).click();
  };

  // Five meals beside a five-meal level: full. Five beside the four-meal 1200: the second snack is empty every day.
  await addLight(1600, 5);
  await expect(page.getByText(l.added)).toBeVisible();
  await addLight(1250, 5);
  await expect(page.getByText(l.addedPartly)).toBeVisible();
  expect(Object.keys(await rest.dayOf(1250)).sort()).toEqual([...FOUR].sort());

  // 1200 goes to five meals: its nearest level, 1250, has no second snack, so it comes from 1500. Only the meals changed.
  await page.getByRole("button", { name: l.editAria(1200) }).click();
  const dialog = page.getByRole("dialog", { name: `LIGHT 1200 ${t.common.kcal}` });
  await dialog.getByLabel(l.meals).fill("5");
  await dialog.getByRole("button", { name: t.common.save }).click();
  await expect(dialog).toHaveCount(0);
  await expect(level(page, 1200).getByText(l.savedMeals, { exact: true })).toBeVisible();
  expect((await rest.dayOf(1200)).snack2.dish).toBe(mainDish(3));
});

test("a level with its own recipes that changes only its meals is answered about the meals, not the portions", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);
  const rest = await mockRest(page);
  await rest.ownRecipe(2, "lunch");
  await page.getByRole("button", { name: l.editAria(2200) }).click();
  const dialog = page.getByRole("dialog", { name: `BALANCE 2200 ${t.common.kcal}` });
  await dialog.getByLabel(l.meals).fill("4");
  await dialog.getByRole("button", { name: t.common.save }).click();
  await expect(dialog).toHaveCount(0);
  await expect(level(page, 2200).getByText(`${l.savedMeals} ${l.mealsEmpty}`, { exact: true })).toBeVisible();
});

test("a new level whose skipped meals could not be marked says so: its dishes are there", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, `noskips ${info.title}`, info.project.name);
  const rest = await mockRest(page);
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await add.getByLabel(l.kcal).fill("2400");
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.skipsNotSaved)).toBeVisible();
  await expect(page.getByText(l.menuNotFilled)).toHaveCount(0);
  expect(Object.keys(await rest.dayOf(2400)).sort()).toEqual(["breakfast", "dinner", "lunch"]);
});

// ---------- managers (slice 2) ----------

async function signInAs(page: Page, adminURL: (path?: string) => string, session: string) {
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** The sidebar's own nav: the rail on a desktop, the drawer (opened first) on a phone. */
async function sidebarNav(page: Page, isMobile: boolean) {
  if (isMobile) {
    // Under load the button can be on screen before it is hydrated, and a click then does nothing: click until the
    // drawer is open (never again once it is, so a late first click cannot close it).
    const open = page.locator(".adm-drawer[data-open]");
    await expect(async () => {
      if (!(await open.isVisible())) await page.getByRole("button", { name: t.shell.openMenu }).click();
      await expect(open).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
  }
  return page.locator(isMobile ? ".adm-drawer" : ".adm-rail").getByRole("navigation", { name: t.shell.mainNav });
}

test("a manager without the owner's switch has the Programs row for the length discounts only: no levels", async ({ page, adminURL, isMobile }, info) => {
  await signInAs(page, adminURL, `staff-manager-${info.project.name}-levels-off-${Date.now()}`);
  const response = await page.goto(adminURL("/programs"));
  expect(response?.status()).toBe(200);
  // Every manager edits the length discounts there (docs/plans/any-length-orders.md, slice 3); the levels wait for the
  // owner's switch.
  await expect(page).toHaveURL(adminURL("/programs"));
  await expect(page.locator("[data-length-discounts]").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(l.managerLead)).toHaveCount(0);
  await expect(page.getByRole("button", { name: l.addAria("BALANCE") })).toHaveCount(0);
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: t.nav.orders, exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: t.programs.durations, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: t.levels.navManager })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: t.nav.programs })).toHaveCount(0);
});

test("with the switch on, a manager sees the levels and the length discounts: no price, no cost, no site switch, adds a level without a price and deletes it", async ({ page, adminURL, isMobile }, info) => {
  await signInAs(page, adminURL, `staff-manager-${info.project.name}-levels-lvon-${Date.now()}`);
  const response = await page.goto(adminURL("/programs"));
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("button", { name: l.addAria("BALANCE") })).toBeVisible();
  // While the page streams in, a hidden copy of the segment may still be in the document: only the visible one counts.
  await expect(page.getByText(l.managerLead).filter({ visible: true })).toBeVisible();
  // Nothing scrolls sideways (a phone in the account-phone project).
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // The levels with their meals and actions; nothing about money or the site.
  await expect(level(page, 1800)).toContainText(l.mealsCount(5));
  await expect(level(page, 1800).getByRole("button", { name: l.archiveAria(1800) })).toBeDisabled();
  await expect(level(page, 1200).getByRole("button", { name: l.deleteAria(1200) })).toBeVisible();
  // A level on the site is the owner's: Edit and the × wait, say why, and a tap on the card opens nothing.
  await expect(level(page, 1200).getByRole("button", { name: l.editAria(1200) })).toBeDisabled();
  await expect(level(page, 1200).getByRole("button", { name: l.deleteAria(1200) })).toBeDisabled();
  await expect(level(page, 1200).getByText(l.onSite)).toBeVisible();
  await level(page, 1200).getByText(`1200 ${t.common.kcal}`, { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel(t.programs.priceAria(1800))).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: t.programs.showAria(1800) })).toHaveCount(0);
  await expect(page.getByTestId("level-cost")).toHaveCount(0);
  // The length discounts are the managers' too (docs/plans/any-length-orders.md, slice 3); the program forms are not.
  await expect(page.locator("[data-length-discounts]").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: t.programs.saveProgram })).toHaveCount(0);
  await expect(page.getByRole("link", { name: t.programs.menuAria("BALANCE") })).toHaveAttribute("href", "/menu/cycle?program=balance");

  // Add 2000 kcal: no price field, the hint says the owner prices it.
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await expect(add.getByLabel(l.price)).toHaveCount(0);
  await add.getByLabel(l.kcal).fill("2000");
  await expect(add.getByText(l.addHintManager("BALANCE 1800"))).toBeVisible();
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.addedPartly)).toBeVisible();
  await expect(level(page, 2000)).toBeVisible();
  // Hidden from the site: the manager's to change. A tap on its card opens the same dialog, with no price in it.
  await expect(level(page, 2000).getByRole("button", { name: l.editAria(2000) })).toBeEnabled();
  await expect(level(page, 2000).getByText(l.onSite)).toHaveCount(0);
  await level(page, 2000).getByText(`2000 ${t.common.kcal}`, { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `BALANCE 2000 ${t.common.kcal}` });
  await expect(dialog.getByLabel(l.kcal)).toHaveValue("2000");
  await expect(dialog.getByLabel(l.price)).toHaveCount(0);
  await dialog.getByRole("button", { name: t.common.close }).click();
  await expect(dialog).toHaveCount(0);

  // Its × deletes it (nothing refers to it yet).
  await level(page, 2000).getByRole("button", { name: l.deleteAria(2000) }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: l.delete }).click();
  await expect(page.getByText(l.deleted)).toBeVisible();
  await expect(level(page, 2000)).toHaveCount(0);

  // The sidebar's row is named for what the manager does there.
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: l.navManager, exact: true })).toHaveAttribute("aria-current", "page");
});

test("the owner turns the managers' switch on in Settings, and it stays on", async ({ page, adminURL }, info) => {
  await signInAs(page, adminURL, `staff-${info.project.name}-levels-settings-${Date.now()}`);
  await page.goto(adminURL("/settings"));
  const section = page.locator("#levels");
  const toggle = section.getByRole("switch", { name: l.managersSwitch });
  await expect(toggle).not.toBeChecked();
  const save = section.getByRole("button", { name: t.settings.save });
  await expect(save).toBeDisabled();
  await toggle.check();
  await save.click();
  await expect(section.getByText(t.settings.saved)).toBeVisible();
  await page.reload();
  await expect(page.locator("#levels").getByRole("switch", { name: l.managersSwitch })).toBeChecked();
});
