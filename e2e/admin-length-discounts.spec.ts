import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import { pricePerDay } from "../src/lib/data/types";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Length discounts as editable ranges (docs/plans/any-length-orders.md, slice 3): the card lists each range ("from day",
 * "to day", discount), adds and deletes rows, refuses overlapping ranges before sending, and saves the whole list at
 * once; the new-order form then prices a length by the range that holds it (a gap is full price). Owners have the card
 * on the Promotions tab, every manager on the Programs page; kitchen staff (admins) never.
 *
 * Runs only in the `account` projects, on admin.localhost against the local Supabase mock, which keeps the ranges a
 * staff session saved (POST /rest/v1/rpc/save_length_discounts, with the database's rules) for that session only, so
 * the site and the other tests keep the production ranges: 2–6 (trial) at the level's price, 7–13 5 % off, 14–29 and 30+
 * 10 % off. BALANCE 1800 costs 255 000 a day there; promotions cover exactly 2, 14 and 30 days.
 */
const t = getAdminDictionary("ru");
const p = t.programs;
const f = t.orderForm;

async function signInAs(page: Page, adminURL: (path?: string) => string, session: string) {
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** The card as a person sees it: the router can keep a hidden copy of a page it rendered before. */
const cardOf = (page: Page) => page.locator("[data-length-discounts]").filter({ visible: true });

/** The new-order form's length field and summary. */
async function openNewOrder(page: Page, adminURL: (path?: string) => string) {
  await page.goto(adminURL("/orders/new"));
  const days = page.locator("input[name=days]");
  // While the page streams in, the form can briefly be in the document twice: wait for the one.
  await expect(days).toHaveCount(1);
  return {
    days,
    lengthLine: page.locator("[data-order-length-discount]"),
    sum: (amount: number) => page.getByText(`${formatSum(amount)} ${t.common.currency}`, { exact: true }),
  };
}

test("the owner adds a range, is refused an overlap, edits and deletes ranges, and an order is priced inside the new range", async ({
  page,
  adminURL,
}, info) => {
  await signInAs(page, adminURL, `staff-${info.project.name}-lenrng-owner-${Date.now()}`);
  await page.goto(adminURL("/promotions"));
  const card = cardOf(page);
  const rows = card.locator("[data-length-range]");
  const save = card.getByRole("button", { name: p.saveDurations });
  const problem = card.locator("[data-length-problem]");

  // The production ranges, each row named by its range; the trial keeps its mark.
  await expect(rows).toHaveCount(4);
  for (const name of [`${p.range(2, 6)}${p.trial}`, p.range(7, 13), p.range(14, 29), p.range(30, null)]) {
    await expect(card.getByRole("group", { name, exact: true })).toBeVisible();
  }
  await expect(card.getByLabel(p.rangeToAria(p.rowN(4)))).toHaveValue("");
  await expect(card.getByLabel(p.rangeToAria(p.rowN(4)))).toHaveAttribute("placeholder", p.rangeOpen);
  await expect(card.getByLabel(p.discountAria(p.rowN(2)))).toHaveValue("5");
  await expect(save).toBeDisabled();

  // A new range, 1–3 days at 10 %: it overlaps the trial's 2–6 days, so nothing is sent and the card says which two.
  await card.getByRole("button", { name: p.addRange }).click();
  await expect(rows).toHaveCount(5);
  await card.getByLabel(p.rangeFromAria(p.rowN(5))).fill("1");
  // Days take digits only.
  await card.getByLabel(p.rangeToAria(p.rowN(5))).fill("3x");
  await expect(card.getByLabel(p.rangeToAria(p.rowN(5)))).toHaveValue("3");
  await card.getByLabel(p.discountAria(p.rowN(5))).fill("10");
  await expect(card.getByRole("group", { name: p.range(1, 3), exact: true })).toBeVisible();
  await save.click();
  await expect(problem).toHaveText(p.rangeOverlap(p.range(2, 6), p.range(1, 3)));
  await expect(card.getByText(t.common.saved)).toHaveCount(0);

  // The trial's range now starts on day 4: no overlap, the message goes.
  await card.getByLabel(p.rangeFromAria(p.rowN(1))).fill("4");
  await expect(problem).toHaveCount(0);
  await expect(card.getByRole("group", { name: `${p.range(4, 6)}${p.trial}`, exact: true })).toBeVisible();

  // 14–29 days goes: a gap, full price.
  await card.getByRole("button", { name: p.removeRange(p.range(14, 29)) }).click();
  await expect(rows).toHaveCount(4);

  // A "to" before its "from" is refused too, by row number.
  await card.getByLabel(p.rangeToAria(p.rowN(2))).fill("1");
  await save.click();
  await expect(problem).toHaveText(p.rangeToBad(p.rowN(2), 7));
  await card.getByLabel(p.rangeToAria(p.rowN(2))).fill("13");
  await expect(problem).toHaveCount(0);

  await save.click();
  await expect(card.getByText(t.common.saved)).toBeVisible();
  await expect(save).toBeDisabled();

  // Read back: sorted by the first day, as saved.
  await page.reload();
  await expect(rows).toHaveCount(4);
  const names = [p.range(1, 3), `${p.range(4, 6)}${p.trial}`, p.range(7, 13), p.range(30, null)];
  for (const [i, name] of names.entries()) {
    await expect(rows.nth(i).getByRole("group", { name, exact: true })).toBeVisible();
  }
  await expect(card.getByLabel(p.discountAria(p.rowN(1)))).toHaveValue("10");

  // The new-order form prices a length by the range that holds it.
  const order = await openNewOrder(page, adminURL);
  // 3 days: the new 1–3 range's 10 % (no promotion covers 3 days): 255 000 × 0.90 = 229 500 → 230 000 a day.
  await order.days.fill("3");
  await expect(order.lengthLine).toContainText(f.lengthDiscount(p.range(1, 3)));
  await expect(order.lengthLine).toContainText("−10%");
  await expect(order.sum(pricePerDay(255_000, -10) * 3)).toBeVisible();
  // 20 days: in the gap left by 14–29, the level's price.
  await order.days.fill("20");
  await expect(order.lengthLine).toHaveCount(0);
  await expect(order.sum(255_000 * 20)).toBeVisible();
  // 13 days: still 7–13 at 5 %.
  await order.days.fill("13");
  await expect(order.lengthLine).toContainText(f.lengthDiscount(p.range(7, 13)));
  await expect(order.sum(pricePerDay(255_000, -5) * 13)).toBeVisible();
});

test("a manager edits the length discounts on the Programs page and the new-order form follows", async ({ page, adminURL }, info) => {
  await signInAs(page, adminURL, `staff-manager-${info.project.name}-lenrng-${Date.now()}`);
  const response = await page.goto(adminURL("/programs"));
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(adminURL("/programs"));
  const card = cardOf(page);
  // No prices or program forms: only the discounts (the owner's switch for levels is off for this session).
  await expect(page.getByRole("button", { name: p.saveProgram })).toHaveCount(0);
  await card.getByLabel(p.discountAria(p.rowN(2))).fill("6");
  await card.getByRole("button", { name: p.saveDurations }).click();
  await expect(card.getByText(t.common.saved)).toBeVisible();

  const order = await openNewOrder(page, adminURL);
  await order.days.fill("10");
  await expect(order.lengthLine).toContainText(f.lengthDiscount(p.range(7, 13)));
  await expect(order.lengthLine).toContainText("−6%");
  await expect(order.sum(pricePerDay(255_000, -6) * 10)).toBeVisible();
});

test("kitchen staff have no length discounts: the Programs page sends them to the overview", async ({ page, adminURL }, info) => {
  await signInAs(page, adminURL, `staff-admin-${info.project.name}-lenrng-${Date.now()}`);
  const response = await page.goto(adminURL("/programs"));
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(adminURL("/"));
  await expect(page.locator("[data-length-discounts]")).toHaveCount(0);
});
