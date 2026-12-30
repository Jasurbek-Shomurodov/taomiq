import type { Locator, Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Save only when something changed (docs/plans/requests-and-save-state.md, slice 1; kit/useDirtyForm.ts): a form that
 * edits an existing thing keeps Save off until a field differs from what was loaded or last saved, and off again when
 * the field is put back. A create form ("Add …", a new dish) keeps Save on.
 *
 * Runs only in the `account` projects (Desktop Chrome and Pixel 7), on admin.localhost against the local Supabase
 * mock (scripts/e2e-mock-supabase.mjs). A "-levels-" staff session has BALANCE 1800 (a live order) / 2200 and LIGHT
 * 1200 / 1500 kept per session; every staff session has the catalogue's dishes and ingredient categories.
 */
const t = getAdminDictionary("ru");
const p = t.programs;
const l = t.levels;

const DISH = { carrots: "e2e00000-0000-4000-8000-0000000000d1" };

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string, kind = "") {
  const session = `staff-${project}-${kind}save-${title.replace(/\W+/g, "-").slice(0, 40)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** The form that holds `field`. */
const formOf = (page: Page, field: Locator) => page.locator("form").filter({ has: field }).filter({ visible: true });

/** As a person sees it: the router can keep a hidden copy of a page it rendered before. */
const shown = (locator: Locator) => locator.filter({ visible: true });

test("a program's Save stays off until a field changes, and off again when it is put back", async ({
  page,
  adminURL,
}, info) => {
  await signIn(page, adminURL, info.title, info.project.name, "levels-");
  await page.goto(adminURL("/programs"));
  // Hydrated: Add opens its fields only once the page takes clicks.
  await expect(page.getByRole("button", { name: l.addAria("LIGHT") })).toBeVisible();

  const price = shown(page.getByLabel(p.priceAria(1200)));
  const light = formOf(page, price);
  const save = light.getByRole("button", { name: p.saveProgram });
  const original = await price.inputValue();
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute("aria-disabled", "true");

  await price.fill(String(Number(original.replace(/\D/g, "")) + 1000));
  await expect(save).toBeEnabled();
  await expect(save).not.toHaveAttribute("aria-disabled", "true");
  await price.fill(original);
  await expect(save).toBeDisabled();

  // A switch counts too, and so does putting it back.
  const onSite = shown(page.getByRole("checkbox", { name: p.showAria(1200) }));
  await onSite.click();
  await expect(save).toBeEnabled();
  await onSite.click();
  await expect(save).toBeDisabled();

  // A level added with its own button brings its own price field, which is no edit of the program.
  await page.getByRole("button", { name: l.addAria("LIGHT") }).click();
  const add = page.getByRole("group", { name: l.addAria("LIGHT") });
  await add.getByLabel(l.kcal).fill("1700");
  await add.getByLabel(l.meals).fill("5");
  await add.getByLabel(l.price).fill("250000");
  await add.getByRole("button", { name: l.addButton }).click();
  await expect(page.getByText(l.addedPartly)).toBeVisible();
  const added = shown(page.getByLabel(p.priceAria(1700)));
  // A money field groups its digits as they are typed (kit/MoneyInput.tsx).
  await expect(added).toHaveValue(formatSum(250000));
  await expect(save).toBeDisabled();
  await added.fill("260000");
  await expect(save).toBeEnabled();
  await added.fill("250000");
  await expect(save).toBeDisabled();
});

test("the length discounts' Save is off until a discount changes, and off again once saved", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  const saveMarkups = shown(page.getByRole("button", { name: p.saveDurations }));
  const markups = formOf(page, saveMarkups);
  const markup = markups.getByRole("spinbutton").first();
  await expect(saveMarkups).toBeDisabled();
  const was = await markup.inputValue();
  await markup.fill(String(Number(was) + 1));
  await expect(saveMarkups).toBeEnabled();
  await saveMarkups.click();
  await expect(markups.getByText(t.common.saved)).toBeVisible();
  await expect(saveMarkups).toBeDisabled();
});

test("an existing dish saves only after a change; a new dish can always be sent", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/dishes/${DISH.carrots}`));
  // The top bar's Save (its stand-in inside the form goes once the page's scripts run).
  const save = page.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first();
  await expect(page.locator(".adm-topbar").getByRole("button", { name: t.common.save, exact: true })).toBeVisible();
  await expect(save).toBeDisabled();

  const name = shown(page.locator("#dish-form input[name=name_ru]"));
  const original = await name.inputValue();
  await name.fill(`${original} 2`);
  await expect(save).toBeEnabled();
  await name.fill(original);
  await expect(save).toBeDisabled();

  // "Calculate from the tech card" on, then off again: nothing to save.
  const fromCard = shown(page.getByRole("checkbox", { name: t.dish.fromCard }));
  await fromCard.click();
  await expect(save).toBeEnabled();
  await fromCard.click();
  await expect(save).toBeDisabled();

  await page.goto(adminURL("/dishes/new"));
  await expect(page.locator(".adm-topbar").getByRole("button", { name: t.common.save, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: t.common.save, exact: true }).filter({ visible: true }).first()).toBeEnabled();
});

test("renaming a category saves only after a change; a new category can always be sent", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/ingredients"));
  const tc = t.ingredients.categories;

  await page.getByRole("button", { name: tc.editAria("Овощи") }).click();
  // The only form with a Cancel: the one that opened.
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: t.common.cancel }) });
  const nameRu = form.locator("input[name=name_ru]");
  await expect(nameRu).toHaveValue("Овощи");
  const save = form.getByRole("button", { name: t.common.save });
  await expect(save).toBeDisabled();

  await form.getByRole("checkbox", { name: tc.isFood }).click();
  await expect(save).toBeEnabled();
  await form.getByRole("checkbox", { name: tc.isFood }).click();
  await expect(save).toBeDisabled();

  await nameRu.fill("Овощи и зелень");
  await expect(save).toBeEnabled();
  await form.getByRole("button", { name: t.common.cancel }).click();

  await page.getByRole("button", { name: tc.add }).click();
  const added = page.locator("form").filter({ has: page.getByRole("button", { name: t.common.cancel }) });
  await expect(added.getByRole("button", { name: t.common.save })).toBeEnabled();
});
