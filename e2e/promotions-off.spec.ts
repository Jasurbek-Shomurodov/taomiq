import { formatSum } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { demoDurations, demoPrograms, demoPromotions } from "../src/lib/data/demo";
import { lengthRulesText } from "../src/lib/data/length-words";
import { pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * No promotion (docs/plans/promotions.md): the demo build has none (lib/data/demo.ts). The trial has no badge and no
 * struck-through price and costs its regular price, no summary line names a promotion, and the note under the lengths
 * states the length rule (any length 1..60, the length discounts) and no "same price as a week" (the trial is at the
 * level's price, a week 5 % off since migration 0053). Promotions switched on are checked against the Supabase mock
 * (e2e/promotions-on.spec.ts).
 */

const t = ru.order;
const variant = demoPrograms.find((p) => p.slug === "balance")!.variants[0];
const trialDuration = demoDurations.find((d) => d.is_trial)!;
const regular = pricePerDay(variant.price_per_day, trialDuration.markup_pct);

test("the demo build has no promotion", () => {
  expect(demoPromotions).toEqual([]);
});

test("order form: the trial at its regular price, no promotion", async ({ page }) => {
  await page.goto(`/ru/order?program=balance&kcal=${variant.kcal}`);
  const trial = page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^${t.trial}`) }) });
  await expect(trial).toContainText(`${formatSum(regular)} ${t.perDay}`);
  await expect(page.locator("[data-deal-badge]")).toHaveCount(0);
  await expect(page.locator("[data-regular-price]")).toHaveCount(0);
  await expect(page.locator("#order-days-note")).toContainText(lengthRulesText(demoDurations, ru.durations, "ru"));
  await expect(page.locator("#order-days-note")).not.toContainText(ru.durations.trialSamePrice);

  await trial.click();
  await expect(page.locator("[data-order-per-day]").filter({ visible: true })).toContainText(
    `${formatSum(regular)} ${t.currency}`,
  );
  await expect(page.locator("[data-order-promotion], [data-order-promotion-short]")).toHaveCount(0);
});

for (const path of ["/ru/prices", "/ru/programs/balance"]) {
  test(`${path}: plain prices, no badge or struck-through price`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByText(formatSum(regular), { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.locator("[data-deal-badge]")).toHaveCount(0);
    await expect(page.locator("[data-regular-price]")).toHaveCount(0);
  });
}

test("home: the hero's trial line has no promotion line", async ({ page }) => {
  await page.goto("/ru");
  await expect(page.locator("[data-hero-offer]")).toBeVisible();
  await expect(page.locator("[data-hero-offer-deal]")).toHaveCount(0);
});
