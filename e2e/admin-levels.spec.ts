import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import {
  menuChanges,
  menuForNewLevel,
  nearestLevel,
  refitLevel,
  skipsWithin,
  type LevelDish,
  type LevelMenuRow,
} from "../src/lib/admin/level-menu";
import { fitDay, servedSlots } from "../src/lib/admin/menu-board";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Calorie levels on the Programs page (docs/plans/calorie-levels.md, slice 1).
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
  // Day 1's grams are the board's own rule for 2000 kcal, so a full day lands near its target.
  const day1 = fitDay(2000, menu.filter((r) => r.cycle_day === 1).map((r) => ({ slot: r.slot, kcal100: dishes.get(r.dish_id)!.kcal, defaultWeight: dishes.get(r.dish_id)!.weight })), servedSlots(5));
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
  const fitted = fitDay(2000, own.map((r) => ({ slot: r.slot, kcal100: dishes.get(r.dish_id)!.kcal, defaultWeight: 0 })), ["breakfast", "lunch", "dinner"]);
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

test("the owner adds a level, archives it and restores it; a level with a live order cannot be archived", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);

  // BALANCE 1800 has a live order: Archive waits, and says why. It has orders, so no Delete either.
  const busy = level(page, 1800);
  await expect(busy.getByRole("button", { name: l.archive })).toBeDisabled();
  await expect(busy.getByText(l.archiveBlocked(1))).toBeVisible();
  await expect(busy.getByRole("button", { name: l.delete })).toHaveCount(0);
  // LIGHT 1200 has never been ordered: Delete is offered. LIGHT 1500 has a finished order: Archive only.
  await expect(level(page, 1200).getByRole("button", { name: l.delete })).toBeVisible();
  await expect(level(page, 1500).getByRole("button", { name: l.delete })).toHaveCount(0);
  await expect(level(page, 1500).getByRole("button", { name: l.archive })).toBeEnabled();

  // Add 2000 kcal to BALANCE: it says it fills from 1800 (the tie with 2200 goes to the lower one).
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await add.getByLabel(l.kcal).fill("2000");
  await add.getByLabel(l.meals).fill("5");
  await add.getByLabel(l.price).fill("270000");
  await expect(add.getByText(l.addHint("BALANCE 1800"))).toBeVisible();
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.added)).toBeVisible();

  // The new level sits between 1800 and 2200, hidden from the site, with its price.
  const added = level(page, 2000);
  await expect(added).toBeVisible();
  await expect(page.getByRole("checkbox", { name: t.programs.showAria(2000) })).not.toBeChecked();
  await expect(page.getByLabel(t.programs.priceAria(2000))).toHaveValue("270000");
  const order = await page.getByRole("group", { name: /^\d+ ккал$/ }).allInnerTexts();
  const kcals = order.map((text) => Number(text.match(/^(\d+) ккал/)?.[1]));
  expect(kcals.slice(0, 3)).toEqual([1800, 2000, 2200]);

  // Archive it: it leaves the list and goes to "Archive (1)".
  await added.getByRole("button", { name: l.archive }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(l.archiveTitle(`BALANCE 2000 ${t.common.kcal}`));
  await confirm.getByRole("button", { name: l.archive }).click();
  await expect(page.getByText(l.archived)).toBeVisible();
  await expect(level(page, 2000)).toHaveCount(0);
  const archive = page.getByText(l.archiveList(1), { exact: true });
  await expect(archive).toBeVisible();

  // Restore it: back in the list, still hidden from the site.
  await archive.click();
  await page.getByRole("button", { name: l.restoreAria(2000) }).click();
  await expect(page.getByText(l.restored)).toBeVisible();
  await expect(level(page, 2000)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: t.programs.showAria(2000) })).not.toBeChecked();
  await expect(page.getByText(l.archiveList(1), { exact: true })).toHaveCount(0);
});

test("a level's calories and meals stay while it has a live order, and a duplicate is refused in words", async ({ page, adminURL }, info) => {
  await openPrograms(page, adminURL, info.title, info.project.name);

  // BALANCE 1800: Edit opens with the calories locked and the reason said.
  await page.getByRole("button", { name: l.editAria(1800) }).click();
  const edit = page.getByRole("group", { name: l.editAria(1800) });
  await expect(edit.getByLabel(l.kcal)).toBeDisabled();
  await expect(edit.getByLabel(l.meals)).toBeDisabled();
  await expect(edit.getByRole("button", { name: t.common.save })).toHaveCount(0);
  await expect(edit.getByText(l.kcalLocked(1))).toBeVisible();
  await edit.getByRole("button", { name: t.common.cancel }).click();

  // Adding a level BALANCE already has: refused, nothing added.
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await add.getByLabel(l.kcal).fill("2200");
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.duplicate)).toBeVisible();
  await expect(level(page, 2200)).toHaveCount(1);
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

test("a manager without the owner's switch has no Programs row and is sent away from the page", async ({ page, adminURL, isMobile }, info) => {
  await signInAs(page, adminURL, `staff-manager-${info.project.name}-levels-off-${Date.now()}`);
  const response = await page.goto(adminURL("/programs"));
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(adminURL("/"));
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: t.nav.orders, exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: t.levels.navManager })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: t.nav.programs })).toHaveCount(0);
});

test("with the switch on, a manager sees only the levels: no price, no cost, no site switch, and adds a level without a price", async ({ page, adminURL, isMobile }, info) => {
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
  await expect(level(page, 1800).getByRole("button", { name: l.archive })).toBeDisabled();
  await expect(level(page, 1200).getByRole("button", { name: l.delete })).toBeVisible();
  // A level on the site is the owner's: Edit, Archive and Delete wait, and say why.
  await expect(level(page, 1200).getByRole("button", { name: l.editAria(1200) })).toBeDisabled();
  await expect(level(page, 1200).getByRole("button", { name: l.delete })).toBeDisabled();
  await expect(level(page, 1200).getByText(l.onSite)).toBeVisible();
  await expect(page.getByLabel(t.programs.priceAria(1800))).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: t.programs.showAria(1800) })).toHaveCount(0);
  await expect(page.getByTestId("level-cost")).toHaveCount(0);
  await expect(page.getByText(t.programs.durations)).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.programs.saveProgram })).toHaveCount(0);
  await expect(page.getByRole("link", { name: t.programs.menuAria("BALANCE") })).toHaveAttribute("href", "/menu/cycle?program=balance");

  // Add 2000 kcal: no price field, the hint says the owner prices it.
  await page.getByRole("button", { name: l.addAria("BALANCE") }).click();
  const add = page.getByRole("group", { name: l.addAria("BALANCE") });
  await expect(add.getByLabel(l.price)).toHaveCount(0);
  await add.getByLabel(l.kcal).fill("2000");
  await expect(add.getByText(l.addHintManager("BALANCE 1800"))).toBeVisible();
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.added)).toBeVisible();
  await expect(level(page, 2000)).toBeVisible();
  // Hidden from the site: the manager's to change.
  await expect(level(page, 2000).getByRole("button", { name: l.editAria(2000) })).toBeEnabled();
  await expect(level(page, 2000).getByText(l.onSite)).toHaveCount(0);

  // Archive and restore it: the answer says the owner turns it on.
  await level(page, 2000).getByRole("button", { name: l.archive }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: l.archive }).click();
  await expect(page.getByText(l.archived)).toBeVisible();
  await page.getByText(l.archiveList(1), { exact: true }).click();
  await page.getByRole("button", { name: l.restoreAria(2000) }).click();
  await expect(page.getByText(l.restoredManager)).toBeVisible();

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
