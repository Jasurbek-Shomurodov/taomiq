import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The ration print (docs/plans/ingredient-catalogue-program-cards.md, slice 4; /menu/print): the day sheet lists the
 * meals with their numbers, composition and allergens and the day's total against the target; the labels are one
 * sticker per meal in the label language chosen on the page; a week, an empty day, a failed read; every staff role may
 * open it and the menu editor links to it. Runs only in the `account` projects, on admin.localhost against the local
 * Supabase mock (scripts/e2e-mock-supabase.mjs), whose "staff-" sessions see a menu of their own dishes for the level
 * BALANCE / 1800 (target 1800 kcal):
 *   day 1  breakfast  Омлет 200 g                 on "from the card", the card cannot be calculated (eggs without a
 *                                                 piece weight); composition: the eggs (the container is packaging)
 *          lunch      Куриное филе на пару 350 g  by hand, verified: 420 kcal · 88 · 7 · 4
 *          dinner     Курица с морковью 300 g     by hand: 450 kcal · 60 · 15 · 9
 *   day 2  lunch      Куриное филе на пару 300 g  360 kcal · 75 · 6 · 3
 *          dinner     Курица с морковью 200 g     300 kcal · 40 · 10 · 6        total 660 · 115 · 16 · 9
 *   other days empty.
 */
const t = getAdminDictionary("ru");
const tr = t.rationPrint;
const VARIANT = "e2e-balance-1800";

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string, role = "") {
  const session = `staff-${role}${project}-${title.length}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** Text on the page as a person sees it (the router can keep a hidden copy of a page it rendered before). */
const seen = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });
const row = (page: Page, slot: string) => page.locator(`tr[data-slot="${slot}"]`).filter({ visible: true });
const stickers = (page: Page) => page.locator(".adm-label-sticker").filter({ visible: true });

test("the day sheet lists the meals with their numbers and the day's total against the target", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/menu/print?variant=${VARIANT}&day=2`));

  await expect(seen(page, tr.dayHeading("BALANCE / 1800", 2))).toBeVisible();
  await expect(row(page, "lunch")).toContainText("Куриное филе на пару");
  await expect(row(page, "lunch").locator("td")).toHaveText([/Обед/, /Куриное филе на пару/, "300", "360", "75", "6", "3"]);
  await expect(row(page, "dinner").locator("td")).toHaveText([/Ужин/, /Курица с морковью/, "200", "300", "40", "10", "6"]);
  // Composition from the card, heaviest first; allergens; the marks.
  await expect(row(page, "dinner")).toContainText(`${tr.composition}: Куриное филе, Морковь`);
  await expect(row(page, "dinner")).toContainText(`${tr.allergens}: —`);
  await expect(row(page, "dinner")).toContainText(tr.byHand);
  await expect(row(page, "dinner")).toContainText(tr.notVerified);
  await expect(row(page, "lunch")).not.toContainText(tr.notVerified);
  await expect(page.locator("tr[data-slot]").filter({ visible: true })).toHaveCount(2);

  const total = page.locator("tr.adm-ration-total").filter({ visible: true });
  await expect(total.locator("td")).toHaveText(["500", "660 / 1800", "115", "16", "9"]);
  await expect(seen(page, t.menu.offTarget("-1140"))).toBeVisible();

  // No money on the sheet.
  await expect(page.locator("main")).not.toContainText("сум");
});

test("a dish whose card cannot be calculated prints a dash with the reason, and the total is unknown", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/menu/print?variant=${VARIANT}&day=1`));

  const breakfast = row(page, "breakfast");
  await expect(breakfast.locator("td")).toHaveText([/Завтрак/, /Омлет/, "200", "—", "—", "—", "—"]);
  await expect(breakfast).toContainText(tr.unknown(t.techCards.nutrition.reasons.piece(1)));
  await expect(breakfast).not.toContainText(tr.byHand);
  // The eggs only (the container is packaging), the order marked approximate; the allergens by name.
  await expect(breakfast).toContainText(`${tr.composition}: Яйца (${tr.orderApprox})`);
  await expect(breakfast).toContainText(`${tr.allergens}: Яйца, Молоко`);
  await expect(page.locator("main")).not.toContainText("Контейнер");

  await expect(row(page, "lunch").locator("td").nth(3)).toHaveText("420");
  await expect(row(page, "lunch").locator("td").nth(4)).toHaveText("88");
  await expect(seen(page, tr.totalUnknown(1))).toBeVisible();
  await expect(page.locator("tr.adm-ration-total").filter({ visible: true }).locator("td").nth(1)).toHaveText("— / 1800");
});

test("labels: one sticker per meal, and the label language switch", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/menu/print?variant=${VARIANT}&day=1`));
  await page.getByRole("navigation", { name: tr.viewsAria }).getByRole("link", { name: tr.views.labels }).click();
  await expect(page).toHaveURL(/view=labels/);

  await expect(stickers(page)).toHaveCount(3);
  const lunch = stickers(page).filter({ hasText: "Куриное филе на пару" });
  await expect(lunch).toContainText("BALANCE · 1800 ккал");
  await expect(lunch).toContainText("350 г · 420 ккал · Б 88 · Ж 7 · У 4");
  await expect(lunch).toContainText("Состав: Куриное филе");
  await expect(lunch.getByRole("img", { name: "TAOMIQ" })).toBeVisible();
  const breakfast = stickers(page).filter({ hasText: "Омлет" });
  await expect(breakfast).toContainText("200 г · — ккал · Б — · Ж — · У —");
  await expect(breakfast).toContainText("Аллергены: Яйца, Молоко");
  // Why the omelette has no numbers is said on screen, not on the customer's label.
  await expect(seen(page, tr.labelsUnknown("Омлет"))).toBeVisible();
  // Unchecked figures are named on screen too (the omelette prints none, so it is not among them).
  await expect(seen(page, tr.labelsNotVerified("Курица с морковью"))).toBeVisible();
  await expect(breakfast).not.toContainText(tr.byHand);

  await page.getByRole("navigation", { name: tr.langAria }).getByRole("link", { name: "Oʻzbekcha" }).click();
  await expect(page).toHaveURL(/lang=uz/);
  const lunchUz = stickers(page).filter({ hasText: "Bugʻda pishgan tovuq filesi" });
  await expect(lunchUz).toContainText("350 g · 420 kkal · O 88 · Y 7 · U 4");
  await expect(lunchUz).toContainText("Tarkibi: Tovuq filesi");
  await expect(stickers(page).filter({ hasText: "Omlet" })).toContainText("Allergenlar: Tuxum, Sut");
  // The panel around the labels stays in the panel's language.
  await expect(seen(page, tr.labelsLead)).toBeVisible();
  await expect(stickers(page)).toHaveCount(3);
});

test("a week from the chosen day, with the empty days said so", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/menu/print?variant=${VARIANT}&day=1`));
  await page.getByRole("navigation", { name: tr.rangeAria }).getByRole("link", { name: tr.range(7) }).click();
  await expect(page).toHaveURL(/days=7/);

  for (const day of [1, 2, 3, 7]) await expect(seen(page, tr.dayHeading("BALANCE / 1800", day))).toBeVisible();
  await expect(seen(page, tr.emptyDay(3))).toBeVisible();
  await expect(page.locator("tr[data-slot]").filter({ visible: true })).toHaveCount(5);

  // The labels of the week: a sticker per meal of the days that have meals.
  await page.getByRole("navigation", { name: tr.viewsAria }).getByRole("link", { name: tr.views.labels }).click();
  await expect(stickers(page)).toHaveCount(5);

  // A day of the cycle without a menu.
  await page.goto(adminURL(`/menu/print?variant=${VARIANT}&day=10`));
  await expect(seen(page, tr.empty)).toBeVisible();
});

test("the kitchen may print, the menu editor links here, and a failed read offers a retry", async ({ page, adminURL }, info) => {
  // An admin (the kitchen): no prices anywhere, so the print is open to every role.
  await signIn(page, adminURL, info.title, info.project.name, "admin-");
  await page.goto(adminURL(`/menu?variant=${VARIANT}&day=2`));
  const print = page.getByRole("link", { name: t.menu.print }).filter({ visible: true });
  await expect(print).toHaveAttribute("href", `/menu/print?variant=${VARIANT}&day=2`);
  await print.click();
  await expect(page).toHaveURL(/\/menu\/print\?variant=e2e-balance-1800&day=2/);
  await expect(row(page, "lunch")).toContainText("Куриное филе на пару");

  // The cards' nutrition cannot be read: the page says so and offers the same address again.
  await signIn(page, adminURL, `${info.title} failed`, info.project.name, "nonut-");
  await page.goto(adminURL(`/menu/print?variant=${VARIANT}&day=2`));
  await expect(seen(page, tr.loadFailed)).toBeVisible();
  await expect(page.getByRole("link", { name: t.common.retry })).toHaveAttribute("href", /\/menu\/print\?variant=e2e-balance-1800&day=2/);

  // An unknown level.
  await page.goto(adminURL("/menu/print?variant=nope&day=2"));
  await expect(seen(page, tr.noVariant)).toBeVisible();
});

test("the owner marks a category as not food", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/ingredients"));
  const tc = t.ingredients.categories;
  const packaging = page.locator("li").filter({ hasText: tc.used(1) }).filter({ hasText: "Упаковка" }).filter({ visible: true });
  await expect(packaging).toContainText(tc.notFood);
  await packaging.getByRole("button", { name: tc.editAria("Упаковка") }).click();
  await expect(page.getByRole("checkbox", { name: tc.isFood })).not.toBeChecked();
});
