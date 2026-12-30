import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The ingredient catalogue's price work in the back office (docs/plans/ingredient-catalogue-program-cards.md, slice 2):
 * the "without price" tile and filter on the grouped list, then the price sheet: a typed price marks its row, a bad one
 * is refused before anything is sent, one Save writes the rest, the filter follows the saved prices, and leaving with
 * unsaved prices asks first. Runs only in the `account` projects, on admin.localhost against the local Supabase mock,
 * whose "staff-" sessions are the owner with a small catalogue of their own (scripts/e2e-mock-supabase.mjs).
 */
const t = getAdminDictionary("ru");
const ti = t.ingredients;
const tp = ti.prices;
const kg = ti.units.kg;

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string) {
  const session = `staff-${project}-${title.length}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

const priceField = (page: Page, name: string) => page.getByRole("textbox", { name: tp.fieldLabel(name, kg) });

test("the catalogue groups ingredients by category and filters those without a price", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/ingredients"));

  // One card per category, its heading with the name and how many ingredients in use it holds.
  await expect(page.getByRole("heading", { name: /Мясо и птица\s*2/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Овощи\s*2/ })).toBeVisible();
  // Two in use have no price (the archived one does not count).
  // .first(): while the page streams in, the tile can briefly be in the document twice (the same figure both times).
  const tile = page
    .locator(".adm-panel")
    .filter({ hasText: ti.priceTiles.missing })
    .filter({ hasText: ti.priceTiles.missingHint })
    .first();
  await expect(tile.locator(".adm-stat").first()).toHaveText("2");
  await tile.getByRole("button", { name: ti.priceTiles.show }).click();

  await expect(page).toHaveURL(/price=missing/);
  await expect(page.getByRole("link", { name: /Говядина/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Огурцы/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Куриное филе/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Морковь/ })).toHaveCount(0);
});

test("the price sheet saves typed prices together and takes only digits", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/ingredients/prices"));

  await expect(priceField(page, "Куриное филе")).toHaveValue(formatSum(52000));
  await expect(priceField(page, "Морковь")).toHaveValue(formatSum(8000));
  await expect(priceField(page, "Говядина")).toHaveValue("");
  // Archived ingredients are not on the sheet.
  await expect(priceField(page, "Свёкла")).toHaveCount(0);

  await priceField(page, "Говядина").fill("45000");
  await expect(priceField(page, "Говядина")).toHaveValue(formatSum(45000));
  // A money field lets only digits in (kit/MoneyInput.tsx): no decimals, nothing to refuse later.
  await priceField(page, "Огурцы").fill("12,5");
  await expect(priceField(page, "Огурцы")).toHaveValue("125");
  await expect(page.locator("li[data-changed]").filter({ hasText: "Говядина" })).toContainText(tp.changedMark);
  await expect(page.getByText(tp.rowInvalid)).toHaveCount(0);

  // The bottom bar's Save (the top bar's is hidden on a phone, where the bottom bar has its own).
  const save = page.getByRole("button", { name: new RegExp(`^${tp.save}`) }).filter({ visible: true }).last();
  await priceField(page, "Огурцы").fill("");
  await save.click();
  await expect(page.getByText(tp.saved(1))).toBeVisible();
  await expect(priceField(page, "Говядина")).toHaveValue(formatSum(45000));

  await page.reload();
  await expect(priceField(page, "Говядина")).toHaveValue(formatSum(45000));

  // Without price: only the cucumbers are left.
  await page.getByRole("group", { name: tp.filterAria }).getByRole("button", { name: new RegExp(ti.filterNoPrice) }).click();
  await expect(priceField(page, "Огурцы")).toBeVisible();
  await expect(priceField(page, "Говядина")).toHaveCount(0);
  await expect(page).toHaveURL(/price=missing/);
});

test("leaving the price sheet with unsaved prices asks first", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/ingredients/prices"));

  await priceField(page, "Морковь").fill("9000");
  await page.getByTitle(ti.back).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(tp.leaveTitle)).toBeVisible();
  await dialog.getByRole("button", { name: tp.stay }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/ingredients\/prices/);
  await expect(priceField(page, "Морковь")).toHaveValue(formatSum(9000));

  await page.getByTitle(ti.back).click();
  await page.getByRole("alertdialog").getByRole("button", { name: tp.leave }).click();
  await expect(page).toHaveURL(/\/ingredients$/);
});

test("the ingredient form offers the icons and the site switch", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  // The cucumbers: no icon of their own (so "as the category", drawn with the vegetables' carrot) and off the site.
  await page.goto(adminURL("/ingredients/e2e00000-0000-4000-8000-000000000004"));
  const icons = page.getByRole("group", { name: ti.icon.title });
  await expect(icons.getByRole("radio", { name: ti.icon.asCategory })).toBeChecked();
  // The radio itself is visually hidden: the tile (its label) is what a person taps.
  await icons.getByTitle("Овощи", { exact: true }).click();
  await expect(icons.getByRole("radio", { name: "Овощи", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: ti.site.label })).not.toBeChecked();

  // The chicken: its own icon and on the site.
  await page.goto(adminURL("/ingredients/e2e00000-0000-4000-8000-000000000001"));
  await expect(page.getByRole("group", { name: ti.icon.title }).getByRole("radio", { name: "Птица", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: ti.site.label })).toBeChecked();
});

/**
 * The trimming loss on the ingredient form (docs/plans/review-high-fixes.md, slice 7; migration 0058). What it does to
 * quantities and costs is the database's (supabase/local-test/ingredient_trimming_loss.test.sql).
 */
test("the ingredient form takes a trimming loss in percent", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  const carrots = adminURL("/ingredients/e2e00000-0000-4000-8000-000000000003");
  await page.goto(carrots);

  const field = page.getByRole("textbox", { name: ti.loss });
  const save = page.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first();
  await expect(field).toHaveValue("0");
  await expect(page.getByText(ti.lossHint)).toBeVisible();

  // Ninety-five percent or more is refused before anything is sent.
  await field.fill("95");
  await save.click();
  await expect(page.getByText(ti.fieldErrors.loss)).toBeVisible();
  await expect(page).toHaveURL(carrots);

  await field.fill("12,5");
  await save.click();
  await expect(page).toHaveURL(/\/ingredients$/);
  await page.goto(carrots);
  await expect(page.getByRole("textbox", { name: ti.loss })).toHaveValue("12.5");

  // Emptied: no loss.
  await page.getByRole("textbox", { name: ti.loss }).fill("");
  await save.click();
  await expect(page).toHaveURL(/\/ingredients$/);
  await page.goto(carrots);
  await expect(page.getByRole("textbox", { name: ti.loss })).toHaveValue("0");

  // What is counted in pieces gets its own example.
  await page.goto(adminURL("/ingredients/e2e00000-0000-4000-8000-000000000006"));
  await expect(page.getByText(ti.lossHintPieces)).toBeVisible();
});
