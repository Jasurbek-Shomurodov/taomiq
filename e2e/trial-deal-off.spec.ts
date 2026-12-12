import { formatSum } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { demoDurations, demoPrograms } from "../src/lib/data/demo";
import { pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * No trial deal (docs/plans/trial-deals.md): the demo build's settings have none (lib/data/catalog.ts), as production
 * until the owner switches it on. The trial has no badge and no struck-through price, and costs its regular price; the
 * site still says the trial costs the same per day as a week. The deal switched on is checked against the Supabase mock
 * (e2e/trial-deal-on.spec.ts).
 */

const t = ru.order;
const variant = demoPrograms.find((p) => p.slug === "balance")!.variants[0];
const trialDuration = demoDurations.find((d) => d.is_trial)!;
const regular = pricePerDay(variant.price_per_day, trialDuration.markup_pct);

test("order form: the trial at its regular price, no deal", async ({ page }) => {
  await page.goto(`/ru/order?program=balance&kcal=${variant.kcal}`);
  const trial = page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^${t.trial}`) }) });
  await expect(trial).toContainText(`${formatSum(regular)} ${t.perDay}`);
  await expect(page.locator("[data-trial-deal-badge]")).toHaveCount(0);
  await expect(page.locator("[data-regular-price]")).toHaveCount(0);
  await expect(page.locator("#order-days-note")).toContainText(ru.durations.trialSamePrice);

  await trial.click();
  await expect(page.locator("[data-order-per-day]").filter({ visible: true })).toContainText(
    `${formatSum(regular)} ${t.currency}`,
  );
  await expect(page.locator("[data-order-trial-deal], [data-order-trial-deal-short]")).toHaveCount(0);
});

test("prices page: no deal badge or struck-through price", async ({ page }) => {
  await page.goto("/ru/prices");
  await expect(page.getByText(formatSum(regular), { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator("[data-trial-deal-badge]")).toHaveCount(0);
  await expect(page.locator("[data-regular-price]")).toHaveCount(0);
  await expect(page.getByText(ru.durations.dealRule.replace("{pct}", "20"))).toHaveCount(0);
});
