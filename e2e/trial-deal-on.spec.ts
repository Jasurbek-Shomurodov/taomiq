import { formatSum, plural } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * The trial deal switched on (docs/plans/trial-deals.md): runs only in the `account` projects, against the local
 * Supabase mock (scripts/e2e-mock-supabase.mjs), whose settings hold trial_deal = 20 % off without a last day, and whose
 * one level (BALANCE 1800, 255 000) has the production durations (2 days trial +10 %, 7 +10 %, 14 +5 %, 30 0 %). The
 * trial shows a «−20%» badge, the regular price struck through and the price with the deal, as the database charges it
 * (private.order_plan_price, migration 0041); every other length keeps its price. The same pages without a deal are
 * checked on the demo build (e2e/trial-deal-off.spec.ts).
 */

const BASE = 255_000;
const PCT = 20;
const regular = pricePerDay(BASE, 10);
const withDeal = pricePerDay(BASE, 10, PCT);
const t = ru.order;
const dealRule = ru.durations.dealRule.replace("{pct}", String(PCT));

test("the prices with the deal are the database's: 281 000 → 224 000 a day", () => {
  // 255 000 × 1.10 = 280 500 → 281 000; × 0.80 = 224 400 → 224 000 (supabase/local-test/trial_deal.test.sql).
  expect(regular).toBe(281_000);
  expect(withDeal).toBe(224_000);
});

test("order form: the trial with the deal, a week without", async ({ page, isMobile }) => {
  await page.goto("/ru/order?program=balance&kcal=1800");

  const trial = page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^${t.trial}`) }) });
  const week = page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^7 ${plural(7, t.dayForms)}`) }) });
  await expect(trial.locator("[data-trial-deal-badge]")).toHaveText(`−${PCT}%`);
  await expect(trial.locator("[data-regular-price]")).toContainText(formatSum(regular));
  await expect(trial).toContainText(`${formatSum(withDeal)} ${t.perDay}`);
  await expect(week.locator("[data-trial-deal-badge]")).toHaveCount(0);
  await expect(week.locator("[data-regular-price]")).toHaveCount(0);
  await expect(week).toContainText(`${formatSum(regular)} ${t.perDay}`);

  // The note under the lengths states the deal, not "the trial costs the same as a week" (no longer true).
  const note = page.locator("#order-days-note");
  await expect(note).toContainText(dealRule);
  await expect(note).not.toContainText(ru.durations.trialSamePrice);

  // A week is chosen at first: the regular price, no deal line.
  const big = page.locator("[data-order-per-day]").filter({ visible: true });
  const small = page.locator("[data-order-total]").filter({ visible: true });
  await expect(big).toContainText(`${formatSum(regular)} ${t.currency}`);
  await expect(page.locator("[data-order-trial-deal], [data-order-trial-deal-short]")).toHaveCount(0);

  // The trial: the price with the deal, its total, and the deal's line (on phones, its percent in the bar).
  await trial.click();
  await expect(big).toContainText(`${formatSum(withDeal)} ${t.currency}`);
  await expect(small).toContainText(`2 ${plural(2, t.dayForms)} · ${formatSum(withDeal * 2)} ${t.currency}`);
  if (isMobile) {
    await expect(page.locator("[data-order-trial-deal-short]").filter({ visible: true })).toHaveText(` · −${PCT}%`);
  } else {
    await expect(page.locator("aside [data-order-trial-deal]")).toHaveText(
      ru.durations.dealLine.replace("{pct}", String(PCT)),
    );
  }

  // Back to a week: the regular price again.
  await week.click();
  await expect(big).toContainText(`${formatSum(regular)} ${t.currency}`);
  await expect(small).toContainText(`7 ${plural(7, t.dayForms)} · ${formatSum(regular * 7)} ${t.currency}`);
});

for (const path of ["/ru/prices", "/ru/programs/balance"]) {
  test(`${path}: the trial's column has the deal`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    // Phones: the cards; from md: the table. Either way one visible set.
    await expect(page.locator("[data-trial-deal-badge]").filter({ visible: true }).first()).toHaveText(`−${PCT}%`);
    await expect(page.locator("[data-regular-price]").filter({ visible: true }).first()).toContainText(
      formatSum(regular),
    );
    await expect(page.getByText(formatSum(withDeal), { exact: true }).filter({ visible: true }).first()).toBeVisible();
    if (path === "/ru/prices") {
      await expect(page.getByText(dealRule, { exact: true })).toBeVisible();
      await expect(page.getByText(ru.durations.trialSamePrice)).toHaveCount(0);
    }
  });
}

test("home: the hero's trial line has the price with the deal and says so; ?days=2 opens on it", async ({ page }) => {
  await page.goto("/ru");
  const offer = page.locator("[data-hero-offer]");
  const link = offer.getByRole("link");
  // The mock's one level is the cheapest: the link opens the form on it.
  await expect(link).toHaveAttribute("href", "/ru/order?program=balance&kcal=1800&days=2");
  await expect(link).toContainText(formatSum(withDeal));
  await expect(offer.locator("[data-hero-offer-deal]")).toHaveText(ru.hero.trialDeal.replace("{pct}", String(PCT)));
  // One quiet line: never the regular price struck through.
  await expect(offer.locator("s, del, [data-regular-price]")).toHaveCount(0);

  await link.click();
  await expect(page).toHaveURL(/\/ru\/order\?program=balance&kcal=1800&days=2$/);
  await expect(page.getByRole("radio", { name: new RegExp(`^${t.trial}`) })).toBeChecked();
  // Exactly the price the line promised.
  await expect(page.locator("[data-order-per-day]").filter({ visible: true })).toContainText(
    `${formatSum(withDeal)} ${t.currency}`,
  );
});
