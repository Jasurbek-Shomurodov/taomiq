import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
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
  const session = `staff-${role}${project}-${title.length}-${Date.now()}`;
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
