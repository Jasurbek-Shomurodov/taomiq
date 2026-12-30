import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { kcalChange, overThreshold, parseThreshold, signedPercent, worstFirst, type NutritionDiff } from "../src/lib/admin/nutrition-check";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Dish nutrition calculated from the tech card (docs/plans/nutrition-from-tech-cards.md, slice 2; built as slice 3 of
 * docs/plans/ingredient-catalogue-program-cards.md): the editor works it out live and marks the lines it cannot count,
 * the list says which cards can be calculated, the dish form's "Calculate from the tech card" switch takes the card's
 * numbers, the kitchen's recipe view and the print show them. Runs only in the `account` projects, on admin.localhost
 * against the local Supabase mock (scripts/e2e-mock-supabase.mjs): each "staff-" session has its own three dishes
 * with fixed cards, the first two typed by hand at first, the omelette already on "from the card" (its card cannot be
 * calculated, so it keeps the numbers typed before):
 *   Курица с морковью     by hand: chicken 500 g + carrots 200 g (the carrots have no nutrition), 600 g out
 *   Куриное филе на пару  by hand, verified: chicken 500 g, 400 g out: 141,3 kcal · 29,5 · 2,4 · 0,5 per 100 g
 *   Омлет                 from the card: a container and 3 eggs (no piece weight), 165 g out
 * Every dish's portion is 300 g.
 */
const t = getAdminDictionary("ru");
const tc = t.techCards;
const tn = tc.nutrition;

const DISH = {
  carrots: "e2e00000-0000-4000-8000-0000000000d1",
  steamed: "e2e00000-0000-4000-8000-0000000000d2",
  omelette: "e2e00000-0000-4000-8000-0000000000d3",
};

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string, role = "") {
  // The random part: repeats that start in the same millisecond must not share the mock's data.
  const session = `staff-${role}${project}-${title.length}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** Text on the page as a person sees it (the router can keep a hidden copy of a page it rendered before). */
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true });

const nutritionPanel = (page: Page) =>
  page
    .locator("section.adm-panel")
    .filter({ has: page.getByRole("heading", { name: tn.title, exact: true }), visible: true });

test("the tech card editor works nutrition out live and marks the lines it cannot count", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/tech-cards/${DISH.carrots}`));
  const panel = nutritionPanel(page);

  // The carrots have no nutrition: unknown with the reason, never 0, and their line says so.
  await expect(panel.getByText(tn.reasons.nutrition(1))).toBeVisible();
  await expect(panel.getByText(/0 ккал/)).toHaveCount(0);
  await expect(seen(page, tn.lineProblems.nutrition)).toBeVisible();
  await expect(page.getByRole("link", { name: tn.fixIngredient })).toHaveAttribute(
    "href",
    "/ingredients/e2e00000-0000-4000-8000-000000000003",
  );

  // Without the carrots: 500 g of chicken in 600 g of dish.
  await page.getByRole("button", { name: tc.removeLine(2) }).click();
  await expect(panel.getByText("94,2 ккал")).toBeVisible();
  await expect(panel).toContainText("Б 19,7 · Ж 1,6 · У 0,3");
  await expect(panel.getByText("282,6 ккал")).toBeVisible();
  await expect(seen(page, tn.lineProblems.nutrition)).toHaveCount(0);

  // A smaller batch output: denser.
  const batch = page.getByRole("textbox", { name: tc.batchOutput });
  await batch.fill("500");
  await expect(panel.getByText("113 ккал")).toBeVisible();
  await expect(panel.getByText("339 ккал")).toBeVisible();
  await batch.fill("");
  await expect(panel.getByText(tn.reasons.batch)).toBeVisible();

  // The dish is still typed by hand.
  await expect(panel).toContainText(tn.byHand);
});

test("a line in pieces without a piece weight is marked", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/tech-cards/${DISH.omelette}`));
  await expect(nutritionPanel(page).getByText(tn.reasons.piece(1))).toBeVisible();
  await expect(seen(page, tn.lineProblems.piece)).toBeVisible();
});

test("the tech cards list says which cards can be calculated", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/tech-cards"));

  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row("Куриное филе на пару")).toContainText(tn.states.ok);
  await expect(row("Куриное филе на пару")).toContainText(tn.kcal100("141,3"));
  await expect(row("Курица с морковью")).toContainText(tn.states.nutrition);
  await expect(row("Омлет")).toContainText(tn.states.piece);

  const tile = page.locator(".adm-panel").filter({ hasText: tn.tile, visible: true });
  await expect(tile.getByText("1", { exact: true })).toBeVisible();
  await expect(tile).toContainText(tn.tileOf(3));
});

test("the dish form takes the card's numbers when switched to the tech card", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/dishes/${DISH.steamed}`));

  const fromCard = page.getByRole("checkbox", { name: t.dish.fromCard });
  const kcal = page.getByRole("spinbutton", { name: t.dish.kcal, exact: true });
  // Typed by hand (120), and the card says otherwise.
  await expect(fromCard).not.toBeChecked();
  await expect(kcal).toHaveValue("120");
  await expect(seen(page, t.dish.differs)).toBeVisible();
  await expect(seen(page, "141,3 ккал · Б 29,5 · Ж 2,4 · У 0,5")).toBeVisible();

  await page.getByRole("button", { name: t.dish.useCard }).click();
  await expect(fromCard).toBeChecked();
  await expect(kcal).toHaveValue("141.3");
  await expect(kcal).toHaveAttribute("readonly", "");
  await expect(seen(page, t.dish.fromCardOn)).toBeVisible();
  await expect(seen(page, t.dish.differs)).toHaveCount(0);

  // Off again: the typed numbers come back and can be edited.
  await fromCard.uncheck();
  await expect(kcal).toHaveValue("120");
  await expect(kcal).not.toHaveAttribute("readonly", "");
  await fromCard.check();

  await page.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/dishes$/);

  await page.goto(adminURL(`/dishes/${DISH.steamed}`));
  await expect(page.getByRole("checkbox", { name: t.dish.fromCard })).toBeChecked();
  await expect(page.getByRole("spinbutton", { name: t.dish.kcal, exact: true })).toHaveValue("141.3");

  // The card's editor now says the dish follows it.
  await page.goto(adminURL(`/tech-cards/${DISH.steamed}`));
  await expect(nutritionPanel(page)).toContainText(tn.fromCard);
});

test("a dish whose card cannot be calculated keeps typed numbers, and a new dish starts on the card", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/dishes/${DISH.carrots}`));
  await page.getByRole("checkbox", { name: t.dish.fromCard }).check();
  await expect(seen(page, t.dish.fromCardUnknown(tn.reasons.nutrition(1)))).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: t.dish.kcal, exact: true })).not.toHaveAttribute("readonly", "");

  await page.goto(adminURL("/dishes/new"));
  await expect(page.getByRole("checkbox", { name: t.dish.fromCard })).toBeChecked();
  await expect(seen(page, t.dish.fromCardNew)).toBeVisible();
});

test("a form left open does not turn back the switch someone else changed", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/dishes/${DISH.steamed}`));
  await expect(page.getByRole("checkbox", { name: t.dish.fromCard })).not.toBeChecked();

  // Meanwhile, in another tab of the same session, the dish is switched to the card and saved.
  const other = await page.context().newPage();
  await other.goto(adminURL(`/dishes/${DISH.steamed}`));
  await other.getByRole("button", { name: t.dish.useCard }).click();
  await other.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first().click();
  await expect(other).toHaveURL(/\/dishes$/);
  await other.close();

  // The first tab still shows the switch off; saving another change without touching the switch keeps the dish on
  // the card. (Save stays off until something changed: docs/plans/requests-and-save-state.md.)
  await page.locator("#dish-form textarea[name=ingredients_ru]").fill("Морковь, вода");
  await page.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/dishes$/);
  await page.goto(adminURL(`/dishes/${DISH.steamed}`));
  await expect(page.getByRole("checkbox", { name: t.dish.fromCard })).toBeChecked();
});

test("with the card's nutrition unread, the switch on locks the fields", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "nonut-");
  await page.goto(adminURL(`/dishes/${DISH.steamed}`));
  const kcal = page.getByRole("spinbutton", { name: t.dish.kcal, exact: true });
  await expect(seen(page, t.dish.nutritionFailed)).toBeVisible();
  await kcal.fill("130");
  await expect(kcal).not.toHaveAttribute("readonly", "");

  await page.getByRole("checkbox", { name: t.dish.fromCard }).check();
  await expect(seen(page, t.dish.nutritionFailedLocked)).toBeVisible();
  await expect(kcal).toHaveAttribute("readonly", "");
  await expect(kcal).toHaveValue("120");

  // Off again: what was typed is back and editable.
  await page.getByRole("checkbox", { name: t.dish.fromCard }).uncheck();
  await expect(kcal).toHaveValue("130");
  await expect(kcal).not.toHaveAttribute("readonly", "");
});

test("the kitchen's recipe view and the print show the card's nutrition", async ({ page, adminURL }, info) => {
  // An admin (kitchen): the recipe without money.
  await signIn(page, adminURL, info.title, info.project.name, "admin-");
  await page.goto(adminURL(`/tech-cards/${DISH.steamed}`));
  const panel = nutritionPanel(page);
  await expect(panel.getByText("141,3 ккал")).toBeVisible();
  await expect(panel.getByText("423,9 ккал")).toBeVisible();

  await page.goto(adminURL(`/tech-cards/${DISH.carrots}`));
  await expect(nutritionPanel(page).getByText(tn.reasons.nutrition(1))).toBeVisible();
  await expect(seen(page, tn.lineProblems.nutrition)).toBeVisible();

  await page.goto(adminURL(`/tech-cards/print?id=${DISH.steamed}&id=${DISH.omelette}`));
  await expect(
    seen(
      page,
      tn.printLine("141,3 ккал · Б 29,5 · Ж 2,4 · У 0,5", `${tn.perPortion("300")} — 423,9 ккал · Б 88,5 · Ж 7,2 · У 1,5`),
    ),
  ).toBeVisible();
  await expect(seen(page, tn.printUnknown(tn.reasons.piece(1)))).toBeVisible();
});

// ---------- the nutrition check (docs/plans/review-high-fixes.md, slice 8) ----------
//
// A "-nutcheck-" session has, beside the three dishes above, the steamed fillet's copy for BALANCE 1800 (120 kcal typed,
// 125,6 by its card), the chicken's copy for BALANCE 1500 (150 typed, 188,3 by its card, switched off for the site), and
// two that are never listed: an archived dish and a copy of an archived level.
const nc = t.nutritionCheck;

test("the check's percentages, filter and order", () => {
  const diff = (id: string, stored: number, card: number, carbs = 0): NutritionDiff => ({
    id, name_ru: id, name_uz: id, name_en: "", code: null, copy: false, level: null, active: true,
    stored: { kcal: stored, protein: 0, fat: 0, carbs: 0 },
    card: { kcal: card, protein: 0, fat: 0, carbs },
  });
  expect(kcalChange(diff("a", 120, 141.3))).toBeCloseTo(17.75);
  expect(kcalChange(diff("a", 200, 180))).toBe(-10);
  expect(kcalChange(diff("a", 0, 0))).toBe(0);
  expect(kcalChange(diff("a", 0, 50)), "no percentage of nothing").toBeNull();
  expect([17.75, -4.24, 0.04, 0].map(signedPercent)).toEqual(["+17,8", "−4,2", "0", "0"]);

  // Exactly 5 % is not more than 5 %, up or down.
  expect(overThreshold(diff("a", 100, 105), "5")).toBe(false);
  expect(overThreshold(diff("a", 100, 105.1), "5")).toBe(true);
  expect(overThreshold(diff("a", 100, 94.9), "5")).toBe(true);
  expect(overThreshold(diff("a", 0, 1), "20")).toBe(true);
  expect(overThreshold(diff("a", 100, 100, 3), "5")).toBe(false);
  expect(overThreshold(diff("a", 100, 100, 3), null)).toBe(true);

  const order = [diff("same", 100, 100, 1), diff("carbs", 100, 100, 3), diff("up", 100, 110), diff("zero", 0, 5), diff("down", 100, 80)];
  expect(order.sort(worstFirst).map((d) => d.id)).toEqual(["zero", "down", "up", "carbs", "same"]);

  expect([null, "5", "10", "any", "7"].map(parseThreshold)).toEqual(["5", "5", "10", null, "5"]);
});

const checkRows = (page: Page) => page.locator("tbody tr").filter({ visible: true });

test("the nutrition check lists the dishes that differ, worst first, and switches one of them", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "nutcheck-");
  await page.goto(adminURL("/tech-cards"));
  // A tab beside the tech cards.
  await page.getByRole("link", { name: t.nav.nutritionCheck }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/nutrition-check$/);

  // Over 5 %: the 1500 copy, then the main dish; the 1800 copy (4,7 %) only under "any difference".
  await expect(checkRows(page)).toHaveCount(2);
  const first = checkRows(page).nth(0);
  await expect(first).toContainText("Курица с морковью");
  await expect(first).toContainText("BALANCE 1500");
  await expect(first).toContainText(t.dishes.hidden);
  await expect(first).toContainText("150 ккал");
  await expect(first).toContainText("188,3 ккал");
  await expect(first).toContainText(nc.percent("+25,5"));
  await expect(first.getByRole("link")).toHaveAttribute("href", "/tech-cards/e2e00000-0000-4000-8000-0000000000d5");
  await expect(checkRows(page).nth(1)).toContainText(nc.mainDish);
  await expect(checkRows(page).nth(1)).toContainText(nc.percent("+17,8"));
  await expect(seen(page, nc.countOf(2, 3))).toBeVisible();
  // The chicken with carrots has no calculable card.
  await expect(seen(page, nc.unknown(1))).toBeVisible();

  await page.getByRole("button", { name: nc.anyDifference }).click();
  await expect(page).toHaveURL(/\?min=any$/);
  await expect(checkRows(page)).toHaveCount(3);
  await expect(checkRows(page).nth(2)).toContainText("BALANCE 1800 · О-04");
  await expect(checkRows(page).nth(2)).toContainText(nc.percent("+4,7"));

  // One dish: asked first; cancelling changes nothing.
  const take = checkRows(page).nth(1).getByRole("button");
  await take.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("120 ккал · Б 25 · Ж 2 · У 1");
  await expect(dialog).toContainText("141,3 ккал · Б 29,5 · Ж 2,4 · У 0,5");
  await dialog.getByRole("button", { name: t.common.cancel }).click();
  await expect(checkRows(page)).toHaveCount(3);
  await take.click();
  await dialog.getByRole("button", { name: nc.take }).click();
  await expect(seen(page, nc.switched(1, 0))).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(checkRows(page)).toHaveCount(2);

  // The dish form says the same, and the other dishes stay typed by hand.
  await page.goto(adminURL(`/dishes/${DISH.steamed}`));
  await expect(page.getByRole("checkbox", { name: t.dish.fromCard })).toBeChecked();
  await expect(page.getByRole("spinbutton", { name: t.dish.kcal, exact: true })).toHaveValue("141.3");
  await page.goto(adminURL("/dishes/e2e00000-0000-4000-8000-0000000000d5"));
  await expect(page.getByRole("checkbox", { name: t.dish.fromCard })).not.toBeChecked();
});

test("all shown: asked with the count, and only the shown dishes are switched", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "nutcheck-");
  await page.goto(adminURL("/nutrition-check"));
  await page.getByRole("button", { name: nc.takeAll(2) }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(nc.confirmAllTitle(2));
  await expect(dialog).toContainText(nc.confirmAllText(2));
  await dialog.getByRole("button", { name: nc.confirmAll(2) }).click();
  await expect(seen(page, nc.switched(2, 0))).toBeVisible();
  await expect(seen(page, nc.filteredEmpty)).toBeVisible();
  // The one under the threshold is still to check.
  await page.getByRole("button", { name: nc.showAny }).click();
  await expect(checkRows(page)).toHaveCount(1);
  await expect(checkRows(page)).toContainText("BALANCE 1800");
});

test("a dish switched meanwhile is skipped, and a failed write says so", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "nutcheck-cutoff-");
  await page.goto(adminURL("/nutrition-check"));
  await expect(checkRows(page)).toHaveCount(2);
  const other = await page.context().newPage();
  await other.goto(adminURL("/nutrition-check"));
  await checkRows(other).nth(1).getByRole("button").click();
  await other.getByRole("alertdialog").getByRole("button", { name: nc.take }).click();
  await expect(seen(other, nc.switched(1, 0))).toBeVisible();
  await other.close();

  // The old page still shows it: nothing is left to change there.
  await checkRows(page).nth(1).getByRole("button").click();
  await page.getByRole("alertdialog").getByRole("button", { name: nc.take }).click();
  await expect(seen(page, nc.nothingToSwitch)).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);

  // From here this session's writes fail: the dish stays in the list.
  await checkRows(page).first().getByRole("button").click();
  await page.getByRole("alertdialog").getByRole("button", { name: nc.take }).click();
  await expect(seen(page, nc.switchFailed)).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);
});

test("a dish whose typed or card values changed after the page loaded is skipped until they are seen", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "nutcheck-");
  await page.goto(adminURL("/nutrition-check"));
  await expect(checkRows(page)).toHaveCount(2);
  const save = (tab: Page) => tab.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first().click();

  // Meanwhile the main dish's typed kcal is corrected in another tab: "all shown" leaves it out and says so.
  const other = await page.context().newPage();
  await other.goto(adminURL(`/dishes/${DISH.steamed}`));
  await other.getByRole("spinbutton", { name: t.dish.kcal, exact: true }).fill("118");
  await save(other);
  await expect(other).toHaveURL(/\/dishes$/);
  await page.getByRole("button", { name: nc.takeAll(2) }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: nc.confirmAll(2) }).click();
  await expect(seen(page, nc.switched(1, 1))).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);
  await expect(checkRows(page)).toContainText("118 ккал");
  await expect(checkRows(page)).toContainText("141,3 ккал");

  // Then the card's result changes, through the chicken's own nutrition: nothing is written, the new values are shown.
  await other.goto(adminURL("/ingredients/e2e00000-0000-4000-8000-000000000001"));
  await other.getByLabel(t.ingredients.nutrition.fields.kcal_100).filter({ visible: true }).first().fill("120");
  await save(other);
  await expect(other).toHaveURL(/\/ingredients$/);
  await other.close();
  // On a phone the message lies over the row's button.
  await page.getByRole("button", { name: t.shell.live.dismiss }).filter({ visible: true }).click();
  const take = checkRows(page).first().getByRole("button");
  const confirm = page.getByRole("alertdialog").getByRole("button", { name: nc.take });
  await take.click();
  await confirm.click();
  await expect(seen(page, nc.nothingToSwitch)).toBeVisible();
  // (The 1800 copy is over 5 % now too, below it.)
  await expect(checkRows(page)).toHaveCount(2);
  await expect(checkRows(page).first()).toContainText("118 ккал");
  await expect(checkRows(page).first()).toContainText("150 ккал");

  // Seen now: it goes through.
  await take.click();
  await confirm.click();
  await expect(seen(page, nc.switched(1, 0))).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);
  await expect(checkRows(page)).toContainText("BALANCE 1800");
});

test("the nutrition check is the owner's only, and says when the cards cannot be read", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "manager-");
  await page.goto(adminURL("/nutrition-check"));
  await expect(page).toHaveURL(adminURL("/"));
  await page.goto(adminURL("/tech-cards"));
  await expect(page.getByRole("link", { name: t.nav.techCards }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: t.nav.nutritionCheck })).toHaveCount(0);

  await signIn(page, adminURL, info.title, info.project.name, "nonut-");
  await page.goto(adminURL("/nutrition-check"));
  await expect(seen(page, nc.loadFailed)).toBeVisible();
});
